//! Tokens de las cuentas de Microsoft en el llavero del SO (keyring).
//!
//! Cada cuenta guarda sus secretos en entradas separadas del servicio
//! `KEYRING_SERVICE`, con la clave `msa:<uuid de Minecraft>:<parte>`
//! (`access`, `refresh`, `client`). Separadas porque Windows Credential
//! Manager limita cada secreto a 2560 bytes y el access token de Minecraft ya
//! ronda los 1100 caracteres. Se guardan como bytes (`set_secret`): con
//! `set_password`, Windows los pasaría a UTF-16 y ocuparían el doble. Si aun
//! así una parte pasa de `CHUNK` bytes, se reparte en `<clave>#0`, `<clave>#1`…
//! y la entrada principal guarda cuántas son. Nunca se trunca.
//!
//! El frontend no recibe los tokens. Solo si el llavero falla (Linux sin
//! secret-service, por ejemplo) la cuenta los conserva en localStorage como
//! antes y los manda como `legacy` en cada comando que los necesita.

use serde::{Deserialize, Serialize};
use tauri::command;

use super::elysis_auth::KEYRING_SERVICE;
use crate::ilog_err;

/// Tamaño máximo de cada entrada, con margen sobre los 2560 bytes de Windows.
const CHUNK: usize = 2000;
/// Prefijo de la entrada principal cuando el valor se repartió en partes.
/// Ningún token empieza con un byte nulo.
const CHUNKED: &str = "\0chunks:";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MsTokens {
  pub access_token: String,
  pub refresh_token: String,
  pub client_token: Option<String>,
}

impl MsTokens {
  fn is_empty(&self) -> bool {
    self.access_token.is_empty() && self.refresh_token.is_empty()
  }
}

fn validate_uuid(uuid: &str) -> Result<(), String> {
  if uuid.is_empty() || !uuid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
    return Err(format!("uuid inválido: '{}'", uuid));
  }
  Ok(())
}

fn user(uuid: &str, part: &str) -> String {
  format!("msa:{}:{}", uuid, part)
}

fn entry(user: &str) -> Result<keyring::Entry, String> {
  keyring::Entry::new(KEYRING_SERVICE, user).map_err(|e| e.to_string())
}

fn delete_entry(user: &str) -> Result<(), String> {
  match entry(user)?.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

/// Valor crudo de una entrada, o `None` si no existe.
fn get_raw(user: &str) -> Result<Option<Vec<u8>>, String> {
  match entry(user)?.get_secret() {
    Ok(bytes) => Ok(Some(bytes)),
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

/// Cuántas partes tiene hoy la entrada (0 si es un valor entero o no existe).
fn chunk_count(raw: Option<&[u8]>) -> usize {
  raw
    .and_then(|bytes| std::str::from_utf8(bytes).ok())
    .and_then(|s| s.strip_prefix(CHUNKED))
    .and_then(|n| n.parse().ok())
    .unwrap_or(0)
}

fn put(user: &str, value: &str) -> Result<(), String> {
  let old_chunks = chunk_count(get_raw(user).ok().flatten().as_deref());
  let bytes = value.as_bytes();
  let new_chunks = if bytes.len() <= CHUNK {
    entry(user)?.set_secret(bytes).map_err(|e| e.to_string())?;
    0
  } else {
    let chunks: Vec<&[u8]> = bytes.chunks(CHUNK).collect();
    for (i, chunk) in chunks.iter().enumerate() {
      entry(&format!("{}#{}", user, i))?
        .set_secret(chunk)
        .map_err(|e| e.to_string())?;
    }
    entry(user)?
      .set_secret(format!("{}{}", CHUNKED, chunks.len()).as_bytes())
      .map_err(|e| e.to_string())?;
    chunks.len()
  };
  // Partes que sobran de un valor anterior más largo.
  for i in new_chunks..old_chunks {
    let _ = delete_entry(&format!("{}#{}", user, i));
  }
  Ok(())
}

fn get(user: &str) -> Result<Option<String>, String> {
  let Some(raw) = get_raw(user)? else {
    return Ok(None);
  };
  let chunks = chunk_count(Some(&raw));
  let bytes = if chunks == 0 {
    raw
  } else {
    let mut joined = Vec::new();
    for i in 0..chunks {
      let part = get_raw(&format!("{}#{}", user, i))?
        .ok_or_else(|| format!("Falta la parte {} de '{}' en el llavero", i, user))?;
      joined.extend(part);
    }
    joined
  };
  String::from_utf8(bytes)
    .map(Some)
    .map_err(|e| e.to_string())
}

fn remove(user: &str) -> Result<(), String> {
  let chunks = chunk_count(get_raw(user).ok().flatten().as_deref());
  for i in 0..chunks {
    delete_entry(&format!("{}#{}", user, i))?;
  }
  delete_entry(user)
}

fn read_blocking(uuid: &str) -> Result<Option<MsTokens>, String> {
  validate_uuid(uuid)?;
  let access = get(&user(uuid, "access"))?;
  let refresh = get(&user(uuid, "refresh"))?;
  match (access, refresh) {
    (None, None) => Ok(None),
    (Some(access_token), Some(refresh_token)) => Ok(Some(MsTokens {
      access_token,
      refresh_token,
      client_token: get(&user(uuid, "client"))?,
    })),
    _ => Err(format!("Tokens incompletos en el llavero para {}", uuid)),
  }
}

/// Guarda y relee: solo da por bueno el llavero si devuelve lo mismo.
fn store_blocking(uuid: &str, tokens: &MsTokens) -> Result<(), String> {
  validate_uuid(uuid)?;
  put(&user(uuid, "access"), &tokens.access_token)?;
  put(&user(uuid, "refresh"), &tokens.refresh_token)?;
  match &tokens.client_token {
    Some(client) => put(&user(uuid, "client"), client)?,
    None => remove(&user(uuid, "client"))?,
  }
  if read_blocking(uuid)?.as_ref() != Some(tokens) {
    return Err("El llavero no devolvió los tokens guardados".into());
  }
  Ok(())
}

fn delete_blocking(uuid: &str) -> Result<(), String> {
  validate_uuid(uuid)?;
  for part in ["access", "refresh", "client"] {
    remove(&user(uuid, part))?;
  }
  Ok(())
}

// El llavero bloquea (D-Bus en Linux, diálogos de desbloqueo): fuera del runtime.
async fn blocking<T: Send + 'static>(
  f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
  tokio::task::spawn_blocking(f)
    .await
    .map_err(|e| e.to_string())?
}

pub async fn store(uuid: &str, tokens: &MsTokens) -> Result<(), String> {
  let (uuid, tokens) = (uuid.to_string(), tokens.clone());
  blocking(move || store_blocking(&uuid, &tokens)).await
}

/// Tokens de la cuenta: los que todavía guarda en localStorage (`legacy`, solo
/// si el llavero falló al guardarlos) o, si no, los del llavero.
pub async fn resolve(uuid: &str, legacy: Option<MsTokens>) -> Result<MsTokens, String> {
  if let Some(tokens) = legacy.filter(|t| !t.is_empty()) {
    return Ok(tokens);
  }
  let id = uuid.to_string();
  match blocking(move || read_blocking(&id)).await {
    Ok(Some(tokens)) => Ok(tokens),
    Ok(None) => Err("No hay una sesión guardada para esta cuenta. Vuelve a iniciar sesión.".into()),
    Err(e) => {
      ilog_err!(
        "[keyring] no se pudieron leer los tokens de {}: {}",
        uuid,
        e
      );
      Err(format!("No se pudo leer el llavero del sistema: {}", e))
    }
  }
}

/// Guarda los tokens en el llavero. Si falla, los devuelve para que la cuenta
/// los conserve en localStorage y siga funcionando.
pub async fn persist(uuid: &str, tokens: MsTokens) -> Option<MsTokens> {
  match store(uuid, &tokens).await {
    Ok(()) => None,
    Err(e) => {
      ilog_err!(
        "[keyring] no se pudieron guardar los tokens de {}: {}",
        uuid,
        e
      );
      Some(tokens)
    }
  }
}

/// Mueve al llavero los tokens que una cuenta tenía en localStorage. Si
/// termina bien, el frontend ya puede borrarlos de ahí; si falla, no.
#[command]
pub async fn migrate_account_tokens(uuid: String, tokens: MsTokens) -> Result<(), String> {
  if tokens.is_empty() {
    return Ok(());
  }
  store(&uuid, &tokens).await.map_err(|e| {
    ilog_err!("[keyring] no se pudo migrar la cuenta {}: {}", uuid, e);
    e
  })
}

/// Borra los tokens de una cuenta del llavero (al quitarla del launcher).
#[command]
pub async fn delete_account_tokens(uuid: String) -> Result<(), String> {
  let id = uuid.clone();
  blocking(move || delete_blocking(&id)).await.map_err(|e| {
    ilog_err!(
      "[keyring] no se pudieron borrar los tokens de {}: {}",
      uuid,
      e
    );
    e
  })
}
