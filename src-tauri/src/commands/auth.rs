use minecraft_msa_auth::MinecraftAuthorizationFlow;
use reqwest::Client;
use serde_json::{json, Value};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::command;
use tiny_http::{Header, Response, Server};

const CLIENT_ID: &str = "28345b95-0610-4565-b77d-03a20a541560";
const REDIRECT_URI: &str = "http://localhost:7878/callback";
const REFRESH_BUFFER: i64 = 7200; // 2 hours (seconds) before token expire

#[command]
pub async fn login_microsoft() -> Result<Value, String> {
  let server = Server::http("127.0.0.1:7878").map_err(|e| e.to_string())?;

  let url = format!(
    "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize\
        ?client_id={}\
        &response_type=code\
        &redirect_uri={}\
        &scope=XboxLive.signin%20offline_access\
        &prompt=select_account",
    CLIENT_ID, REDIRECT_URI
  );

  open::that(url).map_err(|e| e.to_string())?;

  let code = loop {
    let request = server.recv().map_err(|e| e.to_string())?;
    let url = request.url().to_string();

    if url.starts_with("/callback") {
      if let Some(code) = url.split("code=").nth(1) {
        let code = code.split('&').next().unwrap_or("").to_string();

        let html = r#"
                <!DOCTYPE html>
                <html lang="es">
                <head>
                <meta charset="UTF-8" />
                <title>Modstack Auth Success</title>
                <style>
                  body {
                    margin: 0;
                    background: #121212;
                    color: white;
                    font-family: Helvetica, Arial, sans-serif;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    height: 100vh;
                  }
                  .card { text-align: center; }
                  .check {
                    width: 72px; height: 72px; border-radius: 50%;
                    background: #1ed760;
                    display: flex; align-items: center; justify-content: center;
                    margin: 0 auto 20px; font-size: 30px; color: black;
                  }
                  h1 { font-size: 24px; margin: 0; }
                  p { color: #aaa; margin-top: 10px; }
                </style>
                </head>
                <body>
                  <div class="card">
                    <div class="check">✔</div>
                    <h1>Autenticación completada</h1>
                    <p>Puedes cerrar esta ventana</p>
                  </div>
                  <script>setTimeout(() => window.close(), 1500);</script>
                </body>
                </html>
                "#;

        let response = Response::from_string(html)
          .with_header(Header::from_bytes(&b"Content-Type"[..], &b"text/html"[..]).unwrap());
        let _ = request.respond(response);
        break code;
      }
    }
  };

  let (ms_access_token, ms_refresh_token) = exchange_code(&code).await?;

  let mc_flow = MinecraftAuthorizationFlow::new(reqwest::Client::new());
  let mc_token = mc_flow
    .exchange_microsoft_token(&ms_access_token)
    .await
    .map_err(|e| e.to_string())?;

  let profile = get_minecraft_profile(mc_token.access_token().as_ref()).await?;

  Ok(json!({
      "type": "microsoft",
      "minecraft": {
          "name": profile["name"],
          "uuid": profile["id"],
          "access_token": mc_token.access_token().as_ref(),
          "refresh_token": ms_refresh_token
      }
  }))
}

#[command]
pub async fn refresh_microsoft_token(
  refresh_token: String,
  force: Option<bool>,
  access_token_expires_at: Option<i64>,
) -> Result<Value, String> {
  let force = force.unwrap_or(false);

  if !force {
    if let Some(exp) = access_token_expires_at {
      let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs() as i64;

      if exp - now > REFRESH_BUFFER {
        return Ok(json!({
            "refreshed": false,
            "reason": "not_expired",
            "expires_at": exp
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

  let mc_flow = MinecraftAuthorizationFlow::new(reqwest::Client::new());
  let mc_token = mc_flow
    .exchange_microsoft_token(&new_ms_access)
    .await
    .map_err(|e| e.to_string())?;

  Ok(json!({
      "refreshed": true,
      "access_token": mc_token.access_token().as_ref(),
      "refresh_token": new_ms_refresh
  }))
}

async fn exchange_code(code: &str) -> Result<(String, String), String> {
  let client = Client::new();

  let params = [
    ("client_id", CLIENT_ID),
    ("code", code),
    ("grant_type", "authorization_code"),
    ("redirect_uri", REDIRECT_URI),
  ];

  let res = client
    .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
    .form(&params)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  let json: Value = res.json().await.map_err(|e| e.to_string())?;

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

async fn get_minecraft_profile(access_token: &str) -> Result<Value, String> {
  let client = reqwest::Client::new();

  let response = client
    .get("https://api.minecraftservices.com/minecraft/profile")
    .bearer_auth(access_token)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  if !response.status().is_success() {
    return Err(format!("Error perfil: {}", response.status()));
  }

  let profile: Value = response.json().await.map_err(|e| e.to_string())?;
  Ok(profile)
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
pub async fn login_offline(username: String) -> Result<Value, String> {
  Ok(json!({
      "type": "offline",
      "minecraft": {
          "name": username,
          "uuid": offline_uuid(&username)
      }
  }))
}

// #[command]
// pub fn logout() {
//   println!("Sesion cerrada");
// }
