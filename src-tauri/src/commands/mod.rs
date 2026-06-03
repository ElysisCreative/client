pub mod auth;
pub mod config;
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
