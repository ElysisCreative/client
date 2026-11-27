use oauth2::PkceCodeChallenge;
use reqwest::Client;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{command, Emitter, Manager};

use super::account_tokens::{self, MsTokens};

const CLIENT_ID: &str = "09944520-8ecd-45b4-955d-264697e427db";
const REDIRECT_URI_DEEPLINK: &str = "https://elysiscreative.com/client-auth/callback";
const REFRESH_BUFFER: i64 = 7200; // 2 hours (seconds) before token expire

static PKCE_VERIFIER: Mutex<Option<String>> = Mutex::new(None);

// Generation counter for the device-code login. Each new login reserves the next
// id; the polling loop stops as soon as the current generation no longer matches
// its own (i.e. it was cancelled or superseded by a newer attempt).
static DEVICE_SESSION: AtomicU64 = AtomicU64::new(0);

// Un refresco por cuenta a la vez: dos llamadas cruzadas mandarían el mismo
// refresh token a Microsoft. La segunda espera a la primera.
static REFRESH_LOCKS: LazyLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> =
  LazyLock::new(Default::default);

// Vencimiento del último access token emitido en esta ejecución, por uuid. La
// llamada que esperó el lock trae del frontend el vencimiento viejo; con este
// ve que el token ya se renovó y no vuelve a refrescar.
static ISSUED_EXPIRY: LazyLock<Mutex<HashMap<String, i64>>> = LazyLock::new(Default::default);

fn refresh_lock(uuid: &str) -> Arc<tokio::sync::Mutex<()>> {
  REFRESH_LOCKS
    .lock()
    .unwrap()
    .entry(uuid.to_string())
    .or_default()
    .clone()
}

fn emit_login_result(app: &tauri::AppHandle, payload: serde_json::Value) {
  if let Some(w) = app.get_webview_window("main") {
    w.emit("login_result", payload).ok();
  }
}

fn emit_login_progress(app: &tauri::AppHandle, step: &str) {
  if let Some(w) = app.get_webview_window("main") {
    w.emit("login_progress", json!({ "step": step })).ok();
  }
}

pub fn handle_oauth_deeplink(app: &tauri::AppHandle, url: &str) {
  println!("[handle_oauth_deeplink] received url: {}", url);
  if !url.starts_with("elysisclient://auth") {
    return;
  }

  let query = url
    .split_once('?')
    .map(|(_, q)| q)
    .unwrap_or("")
    .to_string();

  let code = query.split('&').find_map(|pair| {
    let (k, v) = pair.split_once('=')?;
    if k == "code" {
      Some(
        urlencoding::decode(v)
          .map(|s| s.into_owned())
          .unwrap_or_else(|_| v.to_string()),
      )
    } else {
      None
    }
  });

  let oauth_error = query.split('&').find_map(|pair| {
    let (k, v) = pair.split_once('=')?;
    if k == "error" {
      Some(
        urlencoding::decode(v)
          .map(|s| s.into_owned())
          .unwrap_or_else(|_| v.to_string()),
      )
    } else {
      None
    }
  });

  let app = app.clone();
  tauri::async_runtime::spawn(async move {
    let result: Result<Value, String> = async {
      let code = code.ok_or_else(|| {
        oauth_error
          .map(|e| format!("OAuth error: {}", e))
          .unwrap_or_else(|| "No code in callback".into())
      })?;

      let verifier = PKCE_VERIFIER.lock().unwrap().take().unwrap_or_default();
      let (ms_access_token, ms_refresh_token) =
        exchange_code(&code, REDIRECT_URI_DEEPLINK, &verifier).await?;
      build_account(&app, &ms_access_token, &ms_refresh_token).await
    }
    .await;

    match result {
      Ok(data) => emit_login_result(&app, json!({ "ok": true, "data": data })),
      Err(e) => emit_login_result(&app, json!({ "ok": false, "error": e })),
    };
  });
}

#[command]
pub async fn login_microsoft() -> Result<(), String> {
  let (pkce_challenge, pkce_verifier) = PkceCodeChallenge::new_random_sha256();
  *PKCE_VERIFIER.lock().unwrap() = Some(pkce_verifier.secret().to_string());

  let url = format!(
    "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize\
        ?client_id={}\
        &response_type=code\
        &redirect_uri={}\
        &scope=XboxLive.signin%20offline_access\
        &prompt=select_account\
        &code_challenge={}\
        &code_challenge_method=S256",
    CLIENT_ID,
    REDIRECT_URI_DEEPLINK,
    pkce_challenge.as_str()
  );

  open::that(&url).map_err(|e| e.to_string())
}

// Starts the Microsoft OAuth Device Code flow.
// Requests a `user_code` + `verification_uri` from Microsoft and returns to frontend.
// The token is polled in the background; the final account is delivered via the
// `login_result` event (same channel as every other login).
#[command]
pub async fn login_microsoft_devicecode(app: tauri::AppHandle) -> Result<Value, String> {
  let client = Client::new();

  let res = client
    .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode")
    .form(&[
      ("client_id", CLIENT_ID),
      ("scope", "XboxLive.signin offline_access"),
    ])
    .send()
    .await
    .map_err(|e| e.to_string())?;

  let json: Value = res.json().await.map_err(|e| e.to_string())?;

  if let Some(err) = json.get("error") {
    let desc = json
      .get("error_description")
      .and_then(|d| d.as_str())
      .unwrap_or("");
    return Err(format!("Error device code: {} {}", err, desc));
  }

  let device_code = json["device_code"]
    .as_str()
    .ok_or("No device_code")?
    .to_string();
  let user_code = json["user_code"]
    .as_str()
    .ok_or("No user_code")?
    .to_string();
  let verification_uri = json["verification_uri"]
    .as_str()
    .ok_or("No verification_uri")?
    .to_string();
  let expires_in = json["expires_in"].as_u64().unwrap_or(900);
  let interval = json["interval"].as_u64().unwrap_or(5);
  let message = json["message"].as_str().unwrap_or("").to_string();

  // Reserve this attempt's generation. Any later login or cancel bumps the counter
  // past `session`, which stops this poll loop.
  let session = DEVICE_SESSION.fetch_add(1, Ordering::SeqCst) + 1;

  let app_handle = app.clone();
  tokio::spawn(async move {
    poll_device_token(app_handle, device_code, interval, expires_in, session).await;
  });

  Ok(json!({
      "user_code": user_code,
      "verification_uri": verification_uri,
      "expires_in": expires_in,
      "interval": interval,
      "message": message,
  }))
}

// Cancels the in-progress device-code login (if any) by invalidating the current
// generation, so its poll loop stops without emitting a result.
#[command]
pub fn cancel_microsoft_devicecode() {
  DEVICE_SESSION.fetch_add(1, Ordering::SeqCst);
}

// Polls the token endpoint until the user completes (or declines) the login, the
// code expires, or this attempt is cancelled/superseded. Emits `login_result`
// except when cancelled.
async fn poll_device_token(
  app: tauri::AppHandle,
  device_code: String,
  interval: u64,
  expires_in: u64,
  session: u64,
) {
  use std::time::{Duration, Instant};

  let client = Client::new();
  let start = Instant::now();
  let mut interval = interval.max(1);

  let outcome: Result<Value, String> = loop {
    tokio::time::sleep(Duration::from_secs(interval)).await;

    // Cancelled or superseded by a newer attempt → stop silently.
    if DEVICE_SESSION.load(Ordering::SeqCst) != session {
      return;
    }

    if start.elapsed() > Duration::from_secs(expires_in) {
      break Err("El código de inicio de sesión expiró".into());
    }

    let res = match client
      .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
      .form(&[
        ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ("client_id", CLIENT_ID),
        ("device_code", device_code.as_str()),
      ])
      .send()
      .await
    {
      Ok(r) => r,
      Err(e) => break Err(e.to_string()),
    };

    // Pending responses come back as HTTP 400 with a JSON body, so parse the body
    // regardless of the status code.
    let json: Value = match res.json().await {
      Ok(j) => j,
      Err(e) => break Err(e.to_string()),
    };

    if let Some(err) = json.get("error").and_then(|e| e.as_str()) {
      match err {
        "authorization_pending" => continue,
        "slow_down" => {
          interval += 5;
          continue;
        }
        other => {
          let desc = json
            .get("error_description")
            .and_then(|d| d.as_str())
            .unwrap_or("");
          break Err(format!("OAuth error: {} {}", other, desc));
        }
      }
    }

    let access = json["access_token"].as_str().map(|s| s.to_string());
    let refresh = json["refresh_token"].as_str().map(|s| s.to_string());
    match (access, refresh) {
      (Some(access), Some(refresh)) => break build_account(&app, &access, &refresh).await,
      _ => break Err("Respuesta de token sin access/refresh".into()),
    }
  };

  // Re-check generation before emitting so a late success after cancel is dropped.
  if DEVICE_SESSION.load(Ordering::SeqCst) != session {
    return;
  }

  match outcome {
    Ok(data) => emit_login_result(&app, json!({ "ok": true, "data": data })),
    Err(e) => emit_login_result(&app, json!({ "ok": false, "error": e })),
  }
}

/// Refresca la sesión de una cuenta de Microsoft. Los tokens salen del
/// llavero por `uuid` (o de `legacy`, si la cuenta aún los tiene en
/// localStorage) y los nuevos vuelven al llavero desde `build_account`.
#[command]
pub async fn refresh_account(
  app: tauri::AppHandle,
  uuid: String,
  legacy: Option<MsTokens>,
  access_token_expires_at: Option<i64>,
  force: Option<bool>,
) -> Result<Value, String> {
  let force = force.unwrap_or(false);
  let lock = refresh_lock(&uuid);
  let _guard = lock.lock().await;
  // Tokens leídos ya con el lock: si otra llamada acaba de refrescar, son los nuevos.
  let MsTokens {
    access_token,
    refresh_token,
    ..
  } = account_tokens::resolve(&uuid, legacy).await?;
  let issued = ISSUED_EXPIRY.lock().unwrap().get(&uuid).copied();
  let expires_at = access_token_expires_at.max(issued);

  if !force {
    if let Some(exp) = expires_at {
      let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs() as i64;

      if exp - now > REFRESH_BUFFER {
        let profile = fetch_minecraft_profile(&access_token).await?;
        return Ok(json!({
            "refreshed": false,
            "profile": {
                "name": profile["name"],
                "uuid": profile["id"],
                "skins": profile["skins"],
                "capes": profile["capes"],
                "avatar": profile["avatar"]
            }
        }));
      }
    }
  }

  let client = Client::new();

  let params = [
    ("client_id", CLIENT_ID),
    ("refresh_token", refresh_token.as_str()),
    ("grant_type", "refresh_token"),
    ("scope", "XboxLive.signin offline_access"),
  ];

  let res = client
    .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
    .form(&params)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  let json: Value = res.json().await.map_err(|e| e.to_string())?;

  if let Some(err) = json.get("error") {
    return Err(format!("Error refresh: {}", err));
  }

  let new_ms_access = json["access_token"]
    .as_str()
    .ok_or("No access_token")?
    .to_string();
  let new_ms_refresh = json["refresh_token"]
    .as_str()
    .ok_or("No refresh_token")?
    .to_string();

  let account = build_account(&app, &new_ms_access, &new_ms_refresh).await?;

  Ok(json!({
      "refreshed": true,
      "account": account
  }))
}

async fn exchange_code(
  code: &str,
  redirect_uri: &str,
  pkce_verifier: &str,
) -> Result<(String, String), String> {
  let client = Client::new();

  let params = [
    ("client_id", CLIENT_ID),
    ("code", code),
    ("grant_type", "authorization_code"),
    ("redirect_uri", redirect_uri),
    ("code_verifier", pkce_verifier),
  ];

  let res = client
    .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
    .form(&params)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  let json: Value = res.json().await.map_err(|e| e.to_string())?;

  if let Some(err) = json.get("error").and_then(|e| e.as_str()) {
    let desc = json
      .get("error_description")
      .and_then(|d| d.as_str())
      .unwrap_or("");
    return Err(format!("OAuth error: {} — {}", err, desc));
  }

  let access_token = json["access_token"]
    .as_str()
    .ok_or("No access_token")?
    .to_string();
  let refresh_token = json["refresh_token"]
    .as_str()
    .ok_or("No refresh_token")?
    .to_string();

  Ok((access_token, refresh_token))
}

async fn build_account(
  app: &tauri::AppHandle,
  ms_access_token: &str,
  ms_refresh_token: &str,
) -> Result<Value, String> {
  let client = Client::new();

  emit_login_progress(app, "xbl");
  // XBL authentication
  let xbl: Value = client
    .post("https://user.auth.xboxlive.com/user/authenticate")
    .json(&json!({
        "Properties": {
            "AuthMethod": "RPS",
            "SiteName": "user.auth.xboxlive.com",
            "RpsTicket": format!("d={}", ms_access_token)
        },
        "RelyingParty": "http://auth.xboxlive.com",
        "TokenType": "JWT"
    }))
    .send()
    .await
    .map_err(|e| e.to_string())?
    .json()
    .await
    .map_err(|e| e.to_string())?;

  let xbl_token = xbl["Token"].as_str().ok_or("No XBL token")?.to_string();
  let uhs = xbl["DisplayClaims"]["xui"][0]["uhs"]
    .as_str()
    .ok_or("No UHS")?
    .to_string();

  emit_login_progress(app, "xsts");
  // XSTS for Minecraft and Xbox account in parallel
  let xsts_mc_body = json!({
      "Properties": { "SandboxId": "RETAIL", "UserTokens": [&xbl_token] },
      "RelyingParty": "rp://api.minecraftservices.com/",
      "TokenType": "JWT"
  });
  let xsts_xbox_body = json!({
      "Properties": { "SandboxId": "RETAIL", "UserTokens": [&xbl_token] },
      "RelyingParty": "http://xboxlive.com",
      "TokenType": "JWT"
  });

  let (xsts_mc_res, xsts_xbox_res) = tokio::try_join!(
    async {
      client
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&xsts_mc_body)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json::<Value>()
        .await
        .map_err(|e| e.to_string())
    },
    async {
      client
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&xsts_xbox_body)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json::<Value>()
        .await
        .map_err(|e| e.to_string())
    }
  )?;

  let xsts_mc_token = xsts_mc_res["Token"].as_str().ok_or("No XSTS MC token")?;
  let xuid = xsts_xbox_res["DisplayClaims"]["xui"][0]["xid"]
    .as_str()
    .ok_or("No XUID")?
    .to_string();
  let gamertag = xsts_xbox_res["DisplayClaims"]["xui"][0]["gtg"]
    .as_str()
    .ok_or("No gamertag")?
    .to_string();
  let age_group = xsts_xbox_res["DisplayClaims"]["xui"][0]["agg"]
    .as_str()
    .ok_or("No ageGroup")?
    .to_string();

  emit_login_progress(app, "mc_login");
  // Minecraft login
  let mc_login: Value = client
    .post("https://api.minecraftservices.com/authentication/login_with_xbox")
    .json(&json!({ "identityToken": format!("XBL3.0 x={};{}", uhs, xsts_mc_token) }))
    .send()
    .await
    .map_err(|e| e.to_string())?
    .json()
    .await
    .map_err(|e| e.to_string())?;

  let mc_access_token = mc_login["access_token"]
    .as_str()
    .ok_or("No MC access token")?
    .to_string();
  let mc_expires_in = mc_login["expires_in"].as_u64().unwrap_or(86400);
  let now = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map_err(|e| e.to_string())?
    .as_secs() as i64;
  let mc_expires_at = now + mc_expires_in as i64;

  emit_login_progress(app, "profile");
  let profile = fetch_minecraft_profile(&mc_access_token).await?;

  // client_token: hash of access token + timestamp → 32 hex chars
  let client_token =
    hex::encode(&Sha256::digest(format!("{}{}", mc_access_token, now).as_bytes())[..16]);

  let uuid = profile["id"].as_str().ok_or("No profile id")?.to_string();
  let tokens = MsTokens {
    access_token: mc_access_token,
    refresh_token: ms_refresh_token.to_string(),
    client_token: Some(client_token),
  };
  // Los tokens van al llavero; solo si falla viajan en la cuenta, para que el
  // frontend los guarde en localStorage como antes.
  let fallback = account_tokens::persist(&uuid, tokens).await;
  ISSUED_EXPIRY
    .lock()
    .unwrap()
    .insert(uuid.clone(), mc_expires_at);

  let mut account = json!({
      "type": "microsoft",
      "minecraft": {
          "name": profile["name"],
          "uuid": uuid,
          "access_token_expires_at": mc_expires_at,
          "user_properties": "{}",
          "xboxAccount": {
              "xuid": xuid,
              "gamertag": gamertag,
              "ageGroup": age_group
          },
          "profile": {
              "skins": profile["skins"],
              "capes": profile["capes"],
              "avatar": profile["avatar"]
          }
      }
  });
  if let Some(tokens) = fallback {
    let minecraft = &mut account["minecraft"];
    minecraft["access_token"] = json!(tokens.access_token);
    minecraft["refresh_token"] = json!(tokens.refresh_token);
    minecraft["client_token"] = json!(tokens.client_token);
  }
  Ok(account)
}

async fn fetch_with_base64(client: &Client, items: &[Value]) -> Vec<Value> {
  use base64::{engine::general_purpose::STANDARD, Engine as _};
  let futs = items.iter().map(|item| {
    let mut item = item.clone();
    let url = item["url"].as_str().unwrap_or("").to_string();
    let client = client.clone();
    async move {
      if !url.is_empty() {
        if let Ok(resp) = client.get(&url).send().await {
          if let Ok(bytes) = resp.bytes().await {
            item["base64"] = json!(STANDARD.encode(&bytes));
          }
        }
      }
      item
    }
  });
  futures::future::join_all(futs).await
}

async fn fetch_minecraft_profile(access_token: &str) -> Result<Value, String> {
  let client = Client::new();

  let res = client
    .get("https://api.minecraftservices.com/minecraft/profile")
    .bearer_auth(access_token)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  if !res.status().is_success() {
    return Err(format!("Error perfil: {}", res.status()));
  }

  let mut profile: Value = res.json().await.map_err(|e| e.to_string())?;

  let empty = vec![];
  let skins = profile["skins"].as_array().unwrap_or(&empty).clone();
  let capes = profile["capes"].as_array().unwrap_or(&empty).clone();

  let (skins_b64, capes_b64) = tokio::join!(
    fetch_with_base64(&client, &skins),
    fetch_with_base64(&client, &capes)
  );

  profile["skins"] = json!(skins_b64);
  profile["capes"] = json!(capes_b64);

  if let Some(active_b64) = profile["skins"]
    .as_array()
    .and_then(|s| s.iter().find(|s| s["state"] == "ACTIVE"))
    .and_then(|s| s["base64"].as_str())
  {
    if let Ok(avatar) = skin_face(active_b64) {
      profile["avatar"] = json!(avatar);
    }
  }

  Ok(profile)
}

#[command]
pub async fn get_skin_face(skin_base64: String) -> Result<String, String> {
  skin_face(&skin_base64)
}

/// The 8×8 face (with the hat layer) scaled to 64×64, as base64 PNG.
fn skin_face(skin_base64: &str) -> Result<String, String> {
  use base64::{engine::general_purpose::STANDARD, Engine as _};
  use image::{imageops, DynamicImage, ImageFormat};

  let bytes = STANDARD.decode(skin_base64).map_err(|e| e.to_string())?;
  let img = image::load_from_memory(&bytes).map_err(|e| e.to_string())?;

  let face = img.crop_imm(8, 8, 8, 8);

  // Composite hat overlay if skin is 64x64
  let composited = if img.height() == 64 {
    let hat = img.crop_imm(40, 8, 8, 8);
    let mut base = face.to_rgba8();
    let hat_rgba = hat.to_rgba8();
    for y in 0..8u32 {
      for x in 0..8u32 {
        let px = hat_rgba.get_pixel(x, y);
        if px[3] > 0 {
          base.put_pixel(x, y, *px);
        }
      }
    }
    DynamicImage::ImageRgba8(base)
  } else {
    face
  };

  let scaled = composited.resize_exact(64, 64, imageops::FilterType::Nearest);

  let mut buf = std::io::Cursor::new(Vec::new());
  scaled
    .write_to(&mut buf, ImageFormat::Png)
    .map_err(|e| e.to_string())?;

  Ok(STANDARD.encode(buf.into_inner()))
}

#[command]
pub async fn get_minecraft_profile(
  uuid: String,
  legacy: Option<MsTokens>,
) -> Result<Value, String> {
  let tokens = account_tokens::resolve(&uuid, legacy).await?;
  let profile = fetch_minecraft_profile(&tokens.access_token).await?;
  Ok(json!({
      "name": profile["name"],
      "uuid": profile["id"],
      "skins": profile["skins"],
      "capes": profile["capes"]
  }))
}

pub fn offline_uuid(username: &str) -> String {
  // Deterministic UUID v3-style from username — enough for offline play.
  let mut a = 0xcbf29ce484222325u64;
  let mut b = 0x14650fb0739d0383u64;
  for byte in username.bytes() {
    a ^= byte as u64;
    a = a.wrapping_mul(0x100000001b3);
    b ^= a;
    b = b.wrapping_mul(0x517cc1b727220a95);
  }
  format!(
    "{:08x}-{:04x}-3{:03x}-{:04x}-{:012x}",
    (b >> 32) as u32,
    (b >> 16) as u16,
    b as u16 & 0x0fff,
    ((a >> 48) as u16 & 0x3fff) | 0x8000,
    a & 0x0000_ffff_ffff_ffff
  )
}

#[command]
pub async fn login_offline(app: tauri::AppHandle, username: String) -> Result<(), String> {
  let data = json!({
      "type": "offline",
      "minecraft": {
          "name": username,
          "uuid": offline_uuid(&username)
      }
  });
  emit_login_result(&app, json!({ "ok": true, "data": data }));
  Ok(())
}
