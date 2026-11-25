pub mod auth;
pub mod config;
#[cfg(feature = "dev-screenshot")]
pub mod dev;
pub mod elysis_auth;
pub mod graphics;
pub mod instance;
pub mod modrinth;
pub mod news;
pub mod skin;

use sysinfo::System;

#[tauri::command]
pub fn get_system_ram() -> u64 {
  let sys = System::new_all();
  sys.total_memory()
}

#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
  open::that(&path).map_err(|e| format!("No se pudo abrir la ruta: {}", e))
}
