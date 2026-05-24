use serde_json::Value;
use std::{fs, path::PathBuf};
use tauri::AppHandle;
use tauri::Emitter;
use crysis_client::{ProgressPayload, ProgressMethod, ProgressData};

use crate::ilog;

pub async fn install_fabric(
  mc_version: &str,
  build: Option<&str>,
  engine_libs: &PathBuf,
  app: &AppHandle,
  log_id: &str,
  instance_id: &str,
) -> Result<(String, Vec<PathBuf>), String> {
  let loaders_url = format!(
    "https://meta.fabricmc.net/v2/versions/loader/{}",
    mc_version
  );

  ilog!(
    app,
    log_id,
    "Obteniendo versiones de Fabric loader para {}...",
    mc_version
  );

  let loaders_text = reqwest::get(&loaders_url)
    .await
    .map_err(|e| e.to_string())?
    .text()
    .await
    .map_err(|e| e.to_string())?;

  let loaders: Value = serde_json::from_str(&loaders_text)
    .map_err(|e| format!("Error parseando lista de loaders de Fabric: {}", e))?;

  let loader_version = if let Some(b) = build {
    b.to_string()
  } else {
    loaders
      .as_array()
      .and_then(|arr| arr.first())
      .and_then(|l| l["loader"]["version"].as_str())
      .ok_or_else(|| {
        format!(
          "No se encontró versión de Fabric loader para MC {}",
          mc_version
        )
      })?
      .to_string()
  };

  let url = format!(
    "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
    mc_version, loader_version
  );

  ilog!(app, log_id, "Descargando Fabric profile: {}", url);

  let profile_text = reqwest::get(&url)
    .await
    .map_err(|e| e.to_string())?
    .text()
    .await
    .map_err(|e| e.to_string())?;

  let profile: Value = serde_json::from_str(&profile_text)
    .map_err(|e| format!("Error parseando Fabric profile: {}", e))?;

  let main_class = if let Some(mc) = profile["mainClass"].as_str() {
    mc.to_string()
  } else if let Some(mc) = profile["launcherMeta"]["mainClass"]["client"].as_str() {
    mc.to_string()
  } else {
    "net.fabricmc.loader.impl.launch.knot.KnotClient".to_string()
  };

  let empty_vec = vec![];
  let libs_json: Vec<Value> = if profile["libraries"].is_array() {
    profile["libraries"]
      .as_array()
      .unwrap_or(&empty_vec)
      .clone()
  } else {
    let common_libs = profile["launcherMeta"]["libraries"]["common"]
      .as_array()
      .unwrap_or(&empty_vec);
    let client_libs = profile["launcherMeta"]["libraries"]["client"]
      .as_array()
      .unwrap_or(&empty_vec);
    let mut all = vec![];
    all.extend_from_slice(common_libs);
    all.extend_from_slice(client_libs);
    all
  };

  ilog!(
    app,
    log_id,
    "Fabric libraries a descargar: {}",
    libs_json.len()
  );

  fs::create_dir_all(engine_libs)
    .map_err(|e| format!("No se pudo crear fabric libs dir: {}", e))?;

  let client = reqwest::Client::new();
  let mut downloaded_paths: Vec<PathBuf> = vec![];
  let total_libs = libs_json.len();
  let mut current_lib = 0;

  for lib in &libs_json {
    let name = match lib["name"].as_str() {
      Some(n) => n,
      None => {
        current_lib += 1;
        continue;
      }
    };

    let parts: Vec<&str> = name.splitn(3, ':').collect();
    if parts.len() != 3 {
      continue;
    }
    let (group, artifact, ver) = (parts[0], parts[1], parts[2]);
    let group_path = group.replace('.', "/");
    let jar_name = format!("{}-{}.jar", artifact, ver);
    let maven_path = format!("{}/{}/{}/{}", group_path, artifact, ver, jar_name);

    let local_path = engine_libs.join(&maven_path);

    if local_path.exists() {
      downloaded_paths.push(local_path);
      continue;
    }

    if let Some(parent) = local_path.parent() {
      fs::create_dir_all(parent).ok();
    }

    let base_url = lib["url"].as_str().unwrap_or("https://maven.fabricmc.net/");
    let base_url = if base_url.ends_with('/') {
      base_url.to_string()
    } else {
      format!("{}/", base_url)
    };

    let dl_url = format!("{}{}", base_url, maven_path);

    match client.get(&dl_url).send().await {
      Ok(resp) if resp.status().is_success() => match resp.bytes().await {
        Ok(bytes) => {
          fs::write(&local_path, &bytes).ok();
          downloaded_paths.push(local_path);
          ilog!(app, log_id, "Fabric lib descargada: {}", jar_name);
        }
        Err(e) => ilog!(app, log_id, "Error bytes Fabric lib {}: {}", jar_name, e),
      },
      Ok(resp) => ilog!(
        app,
        log_id,
        "HTTP {} descargando Fabric lib: {}",
        resp.status(),
        jar_name
      ),
      Err(e) => ilog!(
        app,
        log_id,
        "Error descargando Fabric lib {}: {}",
        jar_name,
        e
      ),
    }
    current_lib += 1;
    app.emit("minecraft-progress", ProgressPayload {
      values: [current_lib, total_libs],
      method: ProgressMethod::Download,
      indeterminate: false,
      data: Some(ProgressData {
        instance_id: Some(instance_id.to_string()),
        mc_version: Some(mc_version.to_string()),
        java_version: None,
      }),
    }).ok();
  }

  ilog!(
    app,
    log_id,
    "Fabric listo: {} libraries descargadas",
    downloaded_paths.len()
  );
  Ok((main_class, downloaded_paths))
}
