#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod core;
mod logger;
mod state;

use commands::auth::*;
use commands::config::*;
use commands::modrinth::*;
use commands::news::*;
use commands::skin::*;
use commands::*;
use core::instance::*;
use tauri::{Emitter, Manager};

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
      if let Some(url) = argv.get(1) {
        app.emit("deep-link", url).ok();
      }
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
        let _ = window.show();
      }
    }))
    .plugin(tauri_plugin_deep_link::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .plugin(tauri_plugin_log::Builder::new().build())
    .plugin(tauri_plugin_shell::init())
    // .setup(|app| {
    //     Ok(())
    // })
    .manage(state::AppState::new())
    .invoke_handler(tauri::generate_handler![
      create_instance,
      list_instances,
      launch_instance,
      install_instance_files,
      install_instance_full,
      uninstall_instance,
      get_instances,
      get_instance,
      download_mod,
      get_installed_mods,
      toggle_mod,
      delete_mod,
      set_config,
      get_config,
      get_system_ram,
      login_microsoft,
      login_offline,
      refresh_microsoft_token,
      logout,
      get_news,
      upload_skin_to_mojang,
      open_instance_folder,
      rebuild_instance_manifests,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri");
}
