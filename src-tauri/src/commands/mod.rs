pub mod account_tokens;
pub mod auth;
pub mod config;
#[cfg(feature = "dev-screenshot")]
pub mod dev;
pub mod elysis_auth;
pub mod graphics;
pub mod instance;
pub mod modrinth;
pub mod skin;

use std::sync::OnceLock;
use sysinfo::System;

/// Total RAM in bytes. Read once: it doesn't change while the app runs.
/// Only memory is refreshed; `System::new_all()` also walks every process,
/// disk and sensor (~200 ms in debug builds) and froze the UI.
pub fn total_memory() -> u64 {
  static TOTAL: OnceLock<u64> = OnceLock::new();
  *TOTAL.get_or_init(|| {
    let mut sys = System::new();
    sys.refresh_memory();
    sys.total_memory()
  })
}

// Commands that touch the disk, spawn programs or talk to the keyring are
// `async`: sync commands run on the main thread and block the webview (the UI
// stops painting and animations freeze while they work).
#[tauri::command]
pub async fn get_system_ram() -> u64 {
  total_memory()
}

#[tauri::command]
pub async fn open_path(path: String) -> Result<(), String> {
  open::that(&path).map_err(|e| format!("No se pudo abrir la ruta: {}", e))
}

/// Opens the folder with the session logs (`session.log` and older ones).
#[tauri::command]
pub async fn open_logs_folder(app: tauri::AppHandle) -> Result<(), String> {
  use tauri::Manager;
  let dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  open::that(&dir).map_err(|e| format!("No se pudo abrir la carpeta: {}", e))
}
