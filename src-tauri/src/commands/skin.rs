use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
use elysis_client::get_app_dir;
use rand::{distributions::Alphanumeric, Rng};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::command;

use super::account_tokens::{self, MsTokens};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkinMeta {
  pub id: String,
  pub name: String,
  pub arm_style: String,
  pub created_at: i64,
  #[serde(default)]
  pub preview_url: Option<String>,
  /// URL de textura en Mojang (textures.minecraft.net) de esta skin, si se
  /// importó del perfil o se subió desde el launcher. Sirve para saber cuál
  /// está en uso y no importar dos veces la misma.
  #[serde(default)]
  pub texture_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSkin {
  pub id: String,
  pub name: String,
  pub arm_style: String,
  pub created_at: i64,
  pub data_url: String,
  #[serde(default)]
  pub preview_url: Option<String>,
  /// URL de textura en Mojang (textures.minecraft.net) de esta skin, si se
  /// importó del perfil o se subió desde el launcher. Sirve para saber cuál
  /// está en uso y no importar dos veces la misma.
  #[serde(default)]
  pub texture_url: Option<String>,
}

/// Carpeta de skins de una cuenta concreta: `<app>/skins/<uuid>/`.
/// Valida el `uuid` para que no pueda escapar del directorio de skins.
fn skins_dir(uuid: &str) -> Result<PathBuf, String> {
  if uuid.is_empty() || uuid.contains(['/', '\\']) || uuid.contains("..") {
    return Err(format!("uuid inválido: '{}'", uuid));
  }
  Ok(get_app_dir().join("skins").join(uuid))
}

fn ensure_skins_dir(uuid: &str) -> Result<PathBuf, String> {
  let dir = skins_dir(uuid)?;
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

fn skin_png_path(uuid: &str, id: &str) -> Result<PathBuf, String> {
  Ok(skins_dir(uuid)?.join(format!("{}.png", id)))
}

fn index_path(uuid: &str) -> Result<PathBuf, String> {
  Ok(skins_dir(uuid)?.join("index.json"))
}

/// Lee el índice de skins de la cuenta; devuelve vacío si falta o está corrupto.
fn read_index(uuid: &str) -> Vec<SkinMeta> {
  index_path(uuid)
    .ok()
    .and_then(|p| fs::read_to_string(p).ok())
    .and_then(|s| serde_json::from_str::<Vec<SkinMeta>>(&s).ok())
    .unwrap_or_default()
}

fn write_index(uuid: &str, metas: &[SkinMeta]) -> Result<(), String> {
  ensure_skins_dir(uuid)?;
  let json = serde_json::to_string_pretty(metas).map_err(|e| e.to_string())?;
  fs::write(index_path(uuid)?, json).map_err(|e| e.to_string())
}

fn data_url_to_bytes(data_url: &str) -> Result<Vec<u8>, String> {
  let base64_data = data_url.split(',').nth(1).ok_or("dataUrl inválido")?;
  STANDARD.decode(base64_data).map_err(|e| e.to_string())
}

fn bytes_to_data_url(bytes: &[u8]) -> String {
  format!("data:image/png;base64,{}", STANDARD.encode(bytes))
}

#[command]
pub async fn load_skin_index(uuid: String) -> Vec<SkinMeta> {
  read_index(&uuid)
}

#[command]
pub async fn load_skin_data_url(uuid: String, id: String) -> Option<String> {
  let path = skin_png_path(&uuid, &id).ok()?;
  fs::read(path).ok().map(|bytes| bytes_to_data_url(&bytes))
}

#[command]
pub async fn load_all_skins(uuid: String) -> Vec<SavedSkin> {
  read_index(&uuid)
    .into_iter()
    .filter_map(|meta| {
      let path = skin_png_path(&uuid, &meta.id).ok()?;
      let bytes = fs::read(path).ok()?;
      Some(SavedSkin {
        id: meta.id,
        name: meta.name,
        arm_style: meta.arm_style,
        created_at: meta.created_at,
        data_url: bytes_to_data_url(&bytes),
        preview_url: meta.preview_url,
        texture_url: meta.texture_url,
      })
    })
    .collect()
}

#[command]
pub async fn add_skin(
  uuid: String,
  name: String,
  arm_style: String,
  data_url: String,
  preview_url: Option<String>,
  texture_url: Option<String>,
) -> Result<SavedSkin, String> {
  let created_at = Utc::now().timestamp_millis();
  let suffix: String = rand::thread_rng()
    .sample_iter(&Alphanumeric)
    .take(9)
    .map(char::from)
    .collect::<String>()
    .to_lowercase();
  let id = format!("skin_{}_{}", created_at, suffix);

  let bytes = data_url_to_bytes(&data_url)?;
  ensure_skins_dir(&uuid)?;
  fs::write(skin_png_path(&uuid, &id)?, &bytes).map_err(|e| e.to_string())?;

  let mut metas = read_index(&uuid);
  metas.push(SkinMeta {
    id: id.clone(),
    name: name.clone(),
    arm_style: arm_style.clone(),
    created_at,
    preview_url: preview_url.clone(),
    texture_url: texture_url.clone(),
  });
  write_index(&uuid, &metas)?;

  Ok(SavedSkin {
    id,
    name,
    arm_style,
    created_at,
    data_url,
    preview_url,
    texture_url,
  })
}

#[command]
pub async fn update_skin(
  uuid: String,
  id: String,
  name: Option<String>,
  arm_style: Option<String>,
  data_url: Option<String>,
  preview_url: Option<String>,
  texture_url: Option<String>,
) -> Result<(), String> {
  let mut metas = read_index(&uuid);
  for meta in metas.iter_mut() {
    if meta.id == id {
      if let Some(name) = &name {
        meta.name = name.clone();
      }
      if let Some(arm_style) = &arm_style {
        meta.arm_style = arm_style.clone();
      }
      if let Some(preview_url) = &preview_url {
        meta.preview_url = Some(preview_url.clone());
      }
      if let Some(texture_url) = &texture_url {
        meta.texture_url = Some(texture_url.clone());
      }
    }
  }
  write_index(&uuid, &metas)?;

  if let Some(data_url) = data_url {
    let bytes = data_url_to_bytes(&data_url)?;
    ensure_skins_dir(&uuid)?;
    fs::write(skin_png_path(&uuid, &id)?, &bytes).map_err(|e| e.to_string())?;
  }

  Ok(())
}

#[command]
pub async fn delete_skin(uuid: String, id: String) -> Result<(), String> {
  let png = skin_png_path(&uuid, &id)?;
  if png.exists() {
    fs::remove_file(&png).map_err(|e| e.to_string())?;
  }

  let metas: Vec<SkinMeta> = read_index(&uuid)
    .into_iter()
    .filter(|m| m.id != id)
    .collect();
  write_index(&uuid, &metas)
}

/// Sube la skin y devuelve la skin que queda activa en el perfil
/// (`{ id, state, url, variant }`), tal como responde Mojang.
#[command]
pub async fn upload_skin_to_mojang(
  data_url: String,
  arm_style: String,
  uuid: String,
  legacy: Option<MsTokens>,
) -> Result<Option<serde_json::Value>, String> {
  let access_token = account_tokens::resolve(&uuid, legacy).await?.access_token;
  let base64_data = data_url.split(",").nth(1).ok_or("dataUrl inválido")?;

  let bytes = STANDARD.decode(base64_data).map_err(|e| e.to_string())?;

  let variant = if arm_style == "slim" {
    "slim"
  } else {
    "classic"
  };

  let part = reqwest::multipart::Part::bytes(bytes)
    .file_name("skin.png")
    .mime_str("image/png")
    .map_err(|e| e.to_string())?;

  let form = reqwest::multipart::Form::new()
    .text("variant", variant.to_string())
    .part("file", part);

  let client = reqwest::Client::new();
  let res = client
    .post("https://api.minecraftservices.com/minecraft/profile/skins")
    .bearer_auth(&access_token)
    .multipart(form)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  if res.status().is_success() {
    // La respuesta es el perfil actualizado; si no se puede leer, la subida
    // igual funcionó.
    let profile: serde_json::Value = res.json().await.unwrap_or_default();
    Ok(
      profile["skins"]
        .as_array()
        .and_then(|skins| skins.iter().find(|s| s["state"] == "ACTIVE"))
        .cloned(),
    )
  } else {
    let status = res.status().to_string();
    let body = res.text().await.unwrap_or_default();
    Err(format!("{}: {}", status, body))
  }
}
