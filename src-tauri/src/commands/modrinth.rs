use tauri::{command, State};

use crate::state::AppState;
use hostmylauncher_tauri::Bridge;

#[command]
pub async fn download_mod(url: String, path: String) -> Result<String, String> {
  let response = reqwest::get(&url).await.map_err(|e| e.to_string())?;

  let bytes = response.bytes().await.map_err(|e| e.to_string())?;

  std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;

  Ok("Downloaded".into())
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct InstalledMod {
  pub id: String,
  pub name: String,
  pub author: String,
  pub version: String,
  pub filename: String,
  pub icon_url: Option<String>,
  pub enabled: bool,
}

/// Async so the directory read runs off the main thread: a sync command blocks
/// the webview (the "Contenido" tab stuttered while it loaded).
#[command]
pub async fn get_installed_mods(
  state: State<'_, AppState>,
  instance_id: String,
  project_type: String,
) -> Result<Vec<InstalledMod>, String> {
  let folder = match project_type.as_str() {
    "mod" => "mods",
    "resourcepack" => "resourcepacks",
    "shader" => "shaderpacks",
    "datapack" => "datapacks",
    _ => "mods",
  };

  // Resolver el path desde el manager.
  let dir = {
    let manager = state.instances.lock().unwrap();
    manager
      .get_instance(&instance_id)?
      .path
      .clone()
      .join(folder)
  };

  if !dir.exists() {
    return Ok(vec![]);
  }

  let mods = std::fs::read_dir(&dir)
    .map_err(|e| e.to_string())?
    .filter_map(|e| e.ok())
    .filter(|e| {
      let name = e.file_name().to_string_lossy().to_string();
      name.ends_with(".jar") || name.ends_with(".jar.disabled")
    })
    .map(|e| {
      let filename = e.file_name().to_string_lossy().to_string();
      let enabled = !filename.ends_with(".disabled");
      let clean_name = filename.replace(".jar.disabled", "").replace(".jar", "");

      InstalledMod {
        id: clean_name.clone(),
        name: clean_name.clone(),
        author: String::new(),
        version: String::new(),
        filename: filename.clone(),
        icon_url: None,
        enabled,
      }
    })
    .collect();

  Ok(mods)
}

#[command]
pub async fn toggle_mod(
  state: State<'_, AppState>,
  bridge: State<'_, Bridge>,
  instance_id: String,
  filename: String,
  enabled: bool,
) -> Result<(), String> {
  let _reservation = state.reserve(&bridge, &instance_id)?;
  let dir = {
    let manager = state.instances.lock().unwrap();
    manager
      .get_instance(&instance_id)?
      .path
      .clone()
      .join("mods")
  };

  let current = dir.join(&filename);

  let (from, to) = if enabled {
    let new_name = filename.replace(".jar.disabled", ".jar");
    (current, dir.join(new_name))
  } else {
    let new_name = if filename.ends_with(".disabled") {
      filename.clone()
    } else {
      format!("{}.disabled", filename)
    };
    (current, dir.join(new_name))
  };

  std::fs::rename(&from, &to).map_err(|e| format!("Error renombrando: {}", e))?;

  Ok(())
}

#[command]
pub async fn delete_mod(
  state: State<'_, AppState>,
  bridge: State<'_, Bridge>,
  instance_id: String,
  filename: String,
) -> Result<(), String> {
  let _reservation = state.reserve(&bridge, &instance_id)?;
  let dir = {
    let manager = state.instances.lock().unwrap();
    manager
      .get_instance(&instance_id)?
      .path
      .clone()
      .join("mods")
  };

  let path = dir.join(&filename);
  if path.exists() {
    std::fs::remove_file(&path).map_err(|e| e.to_string())?;
  }

  Ok(())
}
