#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
#[cfg(target_os = "linux")]
mod linux_appimage;
mod logger;
mod state;

use commands::account_tokens::*;
use commands::auth::*;
use commands::config::*;
use commands::elysis_auth::*;
use commands::graphics::*;
use commands::instance::*;
use commands::modrinth::*;
use commands::skin::*;
use commands::*;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager};

fn main() {
  // Fixes the AppImage blank window on Wayland by preloading the system
  // libwayland-client.so (re-execs once). Must run before any GTK/WebKit init.
  //
  // NOTE: Do NOT set WEBKIT_DISABLE_DMABUF_RENDERER=1. It "fixes" the blank window
  // too, but on WebKitGTK 2.52 + Wayland it forces a broken AcceleratedBackingStore
  // path that SIGSEGVs the whole app whenever WebKit enters accelerated compositing
  // mode (opening a second webview, showing a toast/modal, etc.). It was the root
  // cause of every "freeze"/crash here.
  #[cfg(target_os = "linux")]
  linux_appimage::ensure_system_wayland_preload();

  let app_state = state::AppState::new();
  let bridge = hostmylauncher_bridge(&app_state);

  let mut builder = tauri::Builder::default();

  // MCP Bridge — solo en dev (debug_assertions + feature dev-mcp). No existe
  // en builds release, así que no hay overhead ni riesgo de exponer IPC.
  #[cfg(all(debug_assertions, feature = "dev-mcp"))]
  {
    builder = builder.plugin(tauri_plugin_mcp_bridge::init());
  }

  builder
    .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
      if let Some(url) = argv.get(1) {
        println!(
          "[deep-link] calling handle_oauth_deeplink with url: {}",
          url
        );
        commands::auth::handle_oauth_deeplink(app, url);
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
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .plugin(
      tauri_plugin_window_state::Builder::default()
        // Don't restore/track VISIBLE: release builds create the window
        // hidden (`visible(false)`) and show it once the UI is ready, so
        // restoring a stale "hidden" flag would make the app invisible.
        .with_state_flags(
          tauri_plugin_window_state::StateFlags::all()
            - tauri_plugin_window_state::StateFlags::VISIBLE,
        )
        .build(),
    )
    .plugin(
      // Session log: `<app log dir>/session.log`, plus the terminal. Info and
      // up, with our own code and the provider bridge at Debug. Before this
      // the default (Trace, one 40 KB file) filled with websocket chatter and
      // rotated every few seconds, so nothing useful survived.
      tauri_plugin_log::Builder::new()
        .clear_targets()
        .targets([
          tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
          tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
            file_name: Some("session".into()),
          }),
        ])
        .level(log::LevelFilter::Info)
        .level_for("elysis_client", log::LevelFilter::Debug)
        .level_for("hostmylauncher_tauri", log::LevelFilter::Debug)
        .level_for("hostmylauncher", log::LevelFilter::Debug)
        .filter(|metadata| {
          !matches!(
            metadata.target(),
            "tao::platform_impl::platform::event_loop::runner"
              | "reqwest::retry"
              | "reqwest::connect"
          )
        })
        .max_file_size(4 * 1024 * 1024)
        .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(5))
        .timezone_strategy(tauri_plugin_log::TimezoneStrategy::UseLocal)
        .build(),
    )
    .plugin(tauri_plugin_shell::init())
    .plugin(hostmylauncher_tauri::plugin::init(bridge))
    .on_window_event(|window, event| {
      if window.label() != "main" {
        return;
      }
      if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        let app_state = window.app_handle().state::<state::AppState>();
        let bridge = window.app_handle().state::<hostmylauncher_tauri::Bridge>();
        // Closing mid-install would leave the instance half written.
        if app_state.is_installing(&bridge) {
          api.prevent_close();
          window.emit("close-blocked", ()).ok();
          return;
        }
        let has_running = !app_state.running.lock().unwrap().is_empty();
        if has_running {
          api.prevent_close();
          window.hide().ok();
          app_state.pending_exit.store(true, Ordering::Relaxed);
        }
      }
    })
    .setup(|app| {
      // El permiso del MCP bridge solo existe si el plugin está compilado,
      // así que no puede ir en capabilities/default.json.
      #[cfg(all(debug_assertions, feature = "dev-mcp"))]
      app.add_capability(
        r#"{"identifier":"dev-mcp","windows":["main"],"permissions":["mcp-bridge:default"]}"#,
      )?;

      // Build the `main` window in code (it's marked `"create": false` in
      // tauri.conf.json so it isn't auto-created) only to attach an
      // on_navigation handler: external http/https links are opened in the
      // system browser instead of hijacking the app's own webview. The config
      // entry stays the single source of truth for size/title/theme/etc.
      let win_config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
        .expect("missing `main` window config");

      let builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &win_config)?;
      #[cfg(not(debug_assertions))]
      let builder = builder.visible(false);
      builder
        .on_navigation(|url| {
          let host = url.host_str().unwrap_or("");
          // Internal navigations (tauri://, dev server, asset:// …) load in-app;
          // anything else over http/https opens externally and is blocked here.
          let is_external = matches!(url.scheme(), "http" | "https")
            && !matches!(host, "localhost" | "127.0.0.1" | "tauri.localhost");
          if is_external {
            let _ = open::that(url.as_str());
            return false;
          }
          true
        })
        .build()?;

      Ok(())
    })
    .manage(app_state)
    .invoke_handler(tauri::generate_handler![
      create_instance,
      list_instances,
      update_instance_settings,
      open_path,
      commands::open_logs_folder,
      launch_instance,
      stop_instance,
      get_running_instances,
      keeps_window_open,
      install_minecraft,
      uninstall_instance,
      download_mod,
      get_installed_mods,
      toggle_mod,
      delete_mod,
      set_config,
      get_config,
      get_system_ram,
      has_hardware_acceleration,
      login_microsoft,
      login_microsoft_devicecode,
      cancel_microsoft_devicecode,
      login_offline,
      login_elysis,
      get_elysis_session,
      logout_elysis,
      set_elysis_minecraft_name,
      refresh_account,
      migrate_account_tokens,
      delete_account_tokens,
      get_minecraft_profile,
      get_skin_face,
      // logout,
      upload_skin_to_mojang,
      load_skin_index,
      load_skin_data_url,
      load_all_skins,
      add_skin,
      update_skin,
      delete_skin,
      open_instance_folder,
      list_instance_logs,
      read_instance_log,
      #[cfg(feature = "dev-screenshot")]
      commands::dev::dev_screenshot,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri");
}

/// HostMyLauncher providers this launcher shows. Keep in sync with
/// `app/data/providers.data.ts`.
const PROVIDERS: [&str; 2] = ["elysis-creative", "ban-game-launcher"];

/// Provider API + file operations for the frontend (`@hostmylauncher/tauri`).
/// The bridge keeps no list of installations: it asks `AppState::locator`.
fn hostmylauncher_bridge(app_state: &state::AppState) -> hostmylauncher_tauri::Bridge {
  // Same "Conexión" setting the Minecraft download uses; read once at startup.
  let concurrency = read_config()
    .get("app")
    .and_then(|app| app.get("download_concurrency"))
    .and_then(|value| value.as_u64())
    .map_or(64, |value| value.clamp(1, 64) as usize); // config.rs default
  hostmylauncher_tauri::Bridge::new(
    hostmylauncher::Client::new().with_download_concurrency(concurrency),
    PROVIDERS.iter().map(|id| id.to_string()).collect(),
    app_state.locator(),
    std::sync::Arc::new(|_| {}),
  )
  .expect("static provider IDs are valid")
}
