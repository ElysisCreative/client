#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod logger;
mod state;

use commands::auth::*;
use commands::config::*;
use commands::instance::*;
use commands::modrinth::*;
use commands::news::*;
use commands::skin::*;
use commands::*;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager};

fn main() {
  #[cfg(target_os = "linux")]
  {
    // Fixes blank window on certain GPU/driver combos under X11 and Wayland
    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
  }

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
    .on_window_event(|window, event| {
      if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        let app_state = window.app_handle().state::<state::AppState>();
        let has_running = !app_state.running.lock().unwrap().is_empty();
        if has_running {
          api.prevent_close();
          window.hide().ok();
          app_state.pending_exit.store(true, Ordering::Relaxed);
        }
      }
    })
    .manage(state::AppState::new())
    .invoke_handler(tauri::generate_handler![
      create_instance,
      list_instances,
      launch_instance,
      stop_instance,
      get_running_instances,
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
      // logout,
      get_news,
      upload_skin_to_mojang,
      open_instance_folder,
      rebuild_instance_manifests,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri");
}
