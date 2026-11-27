//! Handoff de identidad de cuenta Elysis (jugadores sin premium).
//!
//! A diferencia del login de Microsoft (cuentas de Minecraft, varias), aquí
//! identificamos al usuario por su cuenta **Elysis** y mantenemos UNA sola
//! sesión. El flujo es un handoff con one-time-token (OTT) servido por
//! elysis-web (`/client-auth`):
//!
//!  1. Abrimos un listener en 127.0.0.1:<puerto efímero> (fail-closed).
//!  2. Abrimos el navegador a `<web>/client-auth?state=&redirect=loopback/cb`.
//!  3. Recibimos `token` + `state` en el loopback y verificamos el `state`.
//!  4. Canjeamos el OTT en `POST /api/auth/one-time-token/verify`; el bearer de
//!     sesión viene en el header `set-auth-token` (plugin bearer de Better Auth).
//!  5. Guardamos el bearer en el keychain del SO (keyring) — el frontend nunca
//!     lo ve.
//!  6. Leemos la identidad en `GET /api/client/me` (alcance reducido).
//!  7. Emitimos `elysis_login_result` con la identidad y, además, un
//!     `login_result` con una cuenta `offline` (nombre = minecraft vinculado o
//!     username) que entra al listado de cuentas como cualquier otro login.
//!
//! No usa OAuth2/OIDC ni custom-scheme: el `elysisclient://` del flujo
//! Microsoft/premium queda intacto.

use rand::RngCore;
use reqwest::Client;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{command, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::auth::offline_uuid;

// Base de elysis-web: dev → Next local; release → producción.
// Producción con `www`: el apex redirige (308) a www, y reqwest borra el
// `Authorization` al seguir una redirección a otro host, así que el bearer de
// /api/client/me no llegaría.
#[cfg(debug_assertions)]
const BASE_URL: &str = "http://localhost:3000";
#[cfg(not(debug_assertions))]
const BASE_URL: &str = "https://www.elysiscreative.com";

pub(crate) const KEYRING_SERVICE: &str = "ElysisClient";
const KEYRING_USER: &str = "elysis-session";
// Margen para que el usuario complete el login en el navegador.
const CALLBACK_TIMEOUT_SECS: u64 = 300;

fn random_state() -> String {
  let mut buf = [0u8; 16];
  rand::thread_rng().fill_bytes(&mut buf);
  hex::encode(buf)
}

// ---- keychain --------------------------------------------------------------

fn store_bearer(token: &str) -> Result<(), String> {
  keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
    .map_err(|e| e.to_string())?
    .set_password(token)
    .map_err(|e| e.to_string())
}

fn read_bearer() -> Option<String> {
  keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
    .ok()?
    .get_password()
    .ok()
}

fn clear_bearer() -> Result<(), String> {
  let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| e.to_string())?;
  match entry.delete_credential() {
    Ok(()) => Ok(()),
    Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

// ---- loopback http ---------------------------------------------------------

fn html_response(message: &str) -> String {
  let body = format!(
    "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\">\
     <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\
     <title>Elysis Client</title>\
     <style>body{{font-family:system-ui,-apple-system,sans-serif;background:#0b0b0d;color:#fff;\
     display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}}\
     .card{{text-align:center;padding:2rem;max-width:28rem}}h1{{color:#ff2c2c;font-size:1.25rem;margin:0 0 .5rem}}\
     p{{opacity:.7;font-size:.95rem;line-height:1.5}}</style></head>\
      <body><div class=\"card\"><h1>Elysis Client</h1><p>{message}</p></div></body></html>"
  );
  format!(
    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
    body.len(),
    body
  )
}

/// Acepta UNA conexión en el loopback, valida `state` y devuelve el `token`.
async fn await_callback(listener: TcpListener, expected_state: String) -> Result<String, String> {
  loop {
    let (mut stream, _) = listener.accept().await.map_err(|e| e.to_string())?;

    let mut buf = vec![0u8; 4096];
    let n = stream.read(&mut buf).await.map_err(|e| e.to_string())?;
    let req = String::from_utf8_lossy(&buf[..n]);

    // "GET /cb?token=...&state=... HTTP/1.1"
    let path = req
      .lines()
      .next()
      .and_then(|l| l.split_whitespace().nth(1))
      .unwrap_or("");

    if !path.starts_with("/cb") {
      // p.ej. /favicon.ico: respondemos y seguimos esperando el /cb real.
      let _ = stream.write_all(html_response("…").as_bytes()).await;
      let _ = stream.flush().await;
      continue;
    }

    let query = path.split_once('?').map(|(_, q)| q).unwrap_or("");
    let (mut token, mut got_state) = (None, None);
    for pair in query.split('&') {
      if let Some((k, v)) = pair.split_once('=') {
        let val = urlencoding::decode(v)
          .map(|s| s.into_owned())
          .unwrap_or_else(|_| v.to_string());
        match k {
          "token" => token = Some(val),
          "state" => got_state = Some(val),
          _ => {}
        }
      }
    }

    if got_state.as_deref() != Some(expected_state.as_str()) {
      let _ = stream
        .write_all(
          html_response("Parámetro de seguridad inválido. Vuelve a intentarlo.").as_bytes(),
        )
        .await;
      let _ = stream.flush().await;
      return Err("El parámetro de seguridad (state) no coincide".into());
    }

    match token {
      Some(t) if !t.is_empty() => {
        let _ = stream
          .write_all(html_response("¡Listo! Ya puedes volver a Elysis Client.").as_bytes())
          .await;
        let _ = stream.flush().await;
        return Ok(t);
      }
      _ => {
        let _ = stream
          .write_all(html_response("No se recibió el token. Vuelve a intentarlo.").as_bytes())
          .await;
        let _ = stream.flush().await;
        return Err("No se recibió el token del handoff".into());
      }
    }
  }
}

// ---- intercambio OTT → bearer + identidad ----------------------------------

/// Canjea el OTT por un bearer de sesión (header `set-auth-token`) y lee la
/// identidad de alcance reducido en `/api/client/me`.
async fn exchange_and_fetch(token: String) -> Result<(String, Value), String> {
  let client = Client::new();

  let verify = client
    .post(format!("{BASE_URL}/api/auth/one-time-token/verify"))
    .json(&json!({ "token": token }))
    .send()
    .await
    .map_err(|e| e.to_string())?;
  if !verify.status().is_success() {
    return Err(format!("No se pudo canjear el token ({})", verify.status()));
  }

  let bearer = verify
    .headers()
    .get("set-auth-token")
    .and_then(|v| v.to_str().ok())
    .map(|s| s.to_string())
    .filter(|s| !s.is_empty())
    .ok_or("El servidor no devolvió el token de sesión")?;

  let identity = fetch_identity(&client, &bearer).await?;
  Ok((bearer, identity))
}

async fn fetch_identity(client: &Client, bearer: &str) -> Result<Value, String> {
  let res = client
    .get(format!("{BASE_URL}/api/client/me"))
    .bearer_auth(bearer)
    .send()
    .await
    .map_err(|e| e.to_string())?;
  if !res.status().is_success() {
    return Err(format!(
      "No se pudo obtener la identidad ({})",
      res.status()
    ));
  }
  res.json().await.map_err(|e| e.to_string())
}

// ---- emisión de eventos ----------------------------------------------------

fn emit(app: &tauri::AppHandle, event: &str, payload: Value) {
  if let Some(w) = app.get_webview_window("main") {
    w.emit(event, payload).ok();
  }
}

/// Nombre de la cuenta offline derivada: el Minecraft vinculado si existe, si no
/// el username de Elysis.
fn account_name(identity: &Value) -> String {
  identity
    .get("minecraft")
    .and_then(|m| m.get("name"))
    .and_then(|n| n.as_str())
    .filter(|s| !s.is_empty())
    .or_else(|| identity.get("username").and_then(|u| u.as_str()))
    .unwrap_or("Player")
    .to_string()
}

/// Uuid de la cuenta offline, derivado del nombre (igual que el resto de cuentas
/// offline). OJO: cambia si se edita el nombre.
fn account_uuid(identity: &Value) -> String {
  offline_uuid(&account_name(identity))
}

/// Agrega `accountUuid` a la identidad para que el frontend reconozca cuál cuenta
/// del listado gestiona Elysis (no editable/eliminable a mano).
fn augment_identity(mut identity: Value) -> Value {
  let uuid = account_uuid(&identity);
  if let Some(obj) = identity.as_object_mut() {
    obj.insert("accountUuid".into(), Value::String(uuid));
  }
  identity
}

// ---- comandos --------------------------------------------------------------

#[command]
pub async fn login_elysis(app: tauri::AppHandle) -> Result<(), String> {
  // Fail-closed: si no podemos reservar el puerto loopback, abortamos.
  let listener = TcpListener::bind("127.0.0.1:0")
    .await
    .map_err(|e| format!("No se pudo abrir el puerto local: {e}"))?;
  let port = listener.local_addr().map_err(|e| e.to_string())?.port();

  let state = random_state();
  let redirect = format!("http://127.0.0.1:{port}/cb");
  let url = format!(
    "{BASE_URL}/client-auth?state={}&redirect={}",
    urlencoding::encode(&state),
    urlencoding::encode(&redirect),
  );
  open::that(&url).map_err(|e| format!("No se pudo abrir el navegador: {e}"))?;

  // Esperamos el callback en segundo plano y emitimos el resultado.
  tauri::async_runtime::spawn(async move {
    let outcome: Result<Value, String> = async {
      let token = tokio::time::timeout(
        Duration::from_secs(CALLBACK_TIMEOUT_SECS),
        await_callback(listener, state),
      )
      .await
      .map_err(|_| "Tiempo de espera agotado para el inicio de sesión".to_string())??;

      let (bearer, identity) = exchange_and_fetch(token).await?;
      store_bearer(&bearer)?;

      // Cuenta offline derivada → entra al listado por el canal `login_result`.
      // uuid estable desde el id Elysis (no cambia al editar el nombre).
      emit(
        &app,
        "login_result",
        json!({
          "ok": true,
          "data": {
            "type": "offline",
            "minecraft": { "name": account_name(&identity), "uuid": account_uuid(&identity) }
          }
        }),
      );

      Ok(augment_identity(identity))
    }
    .await;

    match outcome {
      Ok(identity) => emit(
        &app,
        "elysis_login_result",
        json!({ "ok": true, "data": identity }),
      ),
      Err(e) => emit(
        &app,
        "elysis_login_result",
        json!({ "ok": false, "error": e }),
      ),
    }
  });

  Ok(())
}

/// Restaura la sesión Elysis al arrancar: valida el bearer guardado contra
/// `/api/client/me`. Si el servidor lo rechaza (401), limpia el keychain.
#[command]
pub async fn get_elysis_session() -> Result<Option<Value>, String> {
  let bearer = match read_bearer() {
    Some(b) => b,
    None => return Ok(None),
  };

  let client = Client::new();
  let res = client
    .get(format!("{BASE_URL}/api/client/me"))
    .bearer_auth(&bearer)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  if res.status() == reqwest::StatusCode::UNAUTHORIZED {
    let _ = clear_bearer();
    return Ok(None);
  }
  if !res.status().is_success() {
    return Err(format!("No se pudo validar la sesión ({})", res.status()));
  }

  let identity: Value = res.json().await.map_err(|e| e.to_string())?;
  Ok(Some(augment_identity(identity)))
}

#[command]
pub async fn logout_elysis() -> Result<(), String> {
  clear_bearer()
}

/// Edita el nombre de la cuenta Minecraft offline ligada a la sesión Elysis.
/// La web solo lo permite si la cuenta no es premium. Devuelve la identidad
/// actualizada (con `accountUuid`).
#[command]
pub async fn set_elysis_minecraft_name(name: String) -> Result<Value, String> {
  let bearer = read_bearer().ok_or("No hay una sesión Elysis activa")?;

  let client = Client::new();
  let res = client
    .patch(format!("{BASE_URL}/api/client/me"))
    .bearer_auth(&bearer)
    .json(&json!({ "minecraftName": name }))
    .send()
    .await
    .map_err(|e| e.to_string())?;

  if !res.status().is_success() {
    // El cuerpo trae { message } en 400/403.
    let status = res.status();
    let msg = res
      .json::<Value>()
      .await
      .ok()
      .and_then(|b| {
        b.get("message")
          .and_then(|m| m.as_str())
          .map(|s| s.to_string())
      })
      .unwrap_or_else(|| format!("No se pudo actualizar el nombre ({status})"));
    return Err(msg);
  }

  let identity: Value = res.json().await.map_err(|e| e.to_string())?;
  Ok(augment_identity(identity))
}
