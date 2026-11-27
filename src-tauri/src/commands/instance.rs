#![allow(dead_code)]

use tauri::Emitter;
use tauri::{command, AppHandle, State};

use chrono::Utc;
use elysis_client::{
  get_meta_dir, DownloadSpeedPayload, ProgressData, ProgressMethod::*, ProgressPayload,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::{fs, path::PathBuf};
use walkdir::WalkDir;

use minecraft_java_rs_core::{
  launcher::{events::LaunchEvent, options::LaunchOptions, Launcher},
  models::minecraft::Authenticator,
  models::minecraft::XboxAccount,
};
use tokio::sync::mpsc;

use crate::commands::account_tokens::{self, MsTokens};
use crate::commands::auth::offline_uuid;
use crate::commands::config::read_config;
use crate::ilog;
use crate::ilog_err;
use crate::state::instance_manager::InstalledInstance;
use crate::state::AppState;
use hostmylauncher_tauri::Bridge;

use lazy_static::lazy_static;
use regex::Regex;

lazy_static! {
  static ref MC_LOG_LEVEL_RE: Regex = Regex::new(r"\[([^\]/]+)/([A-Z]+)\]").unwrap();
}

/// Nivel de una línea de log de Minecraft (`[Render thread/WARN]`), si lo trae.
fn log_level(line: &str) -> Option<&'static str> {
  MC_LOG_LEVEL_RE
    .captures_iter(line)
    .find_map(|caps| match caps.get(2)?.as_str() {
      "DEBUG" => Some("debug"),
      "WARN" => Some("warn"),
      "ERROR" => Some("error"),
      "FATAL" => Some("fatal"),
      "INFO" => Some("info"),
      _ => None,
    })
}

#[derive(Debug, Deserialize)]
struct ForgeVersionJson {
  #[serde(rename = "mainClass")]
  main_class: String,
  arguments: Option<ForgeArguments>,
}
#[derive(Debug, Deserialize)]
struct ForgeArguments {
  game: Option<Vec<Value>>,
  jvm: Option<Vec<Value>>,
}

fn build_classpath_exclude(
  lib_dirs: &[&PathBuf],
  jar: &PathBuf,
  exclude: &HashSet<String>,
) -> String {
  let mut paths = vec![jar.to_string_lossy().to_string()];

  for dir in lib_dirs {
    if !dir.exists() {
      continue;
    }
    for entry in WalkDir::new(dir).into_iter().filter_map(Result::ok) {
      let path = entry.path();
      if path.extension().map(|e| e == "jar").unwrap_or(false) {
        let fname = path
          .file_name()
          .map(|f| f.to_string_lossy().to_string())
          .unwrap_or_default();
        if !exclude.contains(&fname) {
          paths.push(path.to_string_lossy().to_string());
        }
      }
    }
  }

  paths.join(if cfg!(windows) { ";" } else { ":" })
}

fn build_classpath_no_jar(lib_dirs: &[&PathBuf], exclude: &HashSet<String>) -> String {
  let mut paths: Vec<String> = vec![];

  for dir in lib_dirs {
    if !dir.exists() {
      continue;
    }
    for entry in WalkDir::new(dir).into_iter().filter_map(Result::ok) {
      let path = entry.path();
      if path.extension().map(|e| e == "jar").unwrap_or(false) {
        let fname = path
          .file_name()
          .map(|f| f.to_string_lossy().to_string())
          .unwrap_or_default();
        if !exclude.contains(&fname) {
          paths.push(path.to_string_lossy().to_string());
        }
      }
    }
  }

  paths.join(if cfg!(windows) { ";" } else { ":" })
}

#[command]
pub async fn launch_instance(
  app: AppHandle,
  instance_id: String,
  username: String,
  uuid: String,
  offline: bool,
  legacy: Option<MsTokens>,
  xbox_account: Option<XboxAccount>,
  user_properties: Option<String>,
  state: State<'_, AppState>,
  bridge: State<'_, Bridge>,
) -> Result<(), String> {
  // El token de Minecraft sale del llavero por uuid: el frontend no lo tiene.
  let access_token = if offline {
    None
  } else {
    Some(account_tokens::resolve(&uuid, legacy).await?.access_token)
  };
  // Held until the process is registered in `running`, which then keeps
  // provider operations off the instance while the game is open.
  let reservation = state.reserve(&bridge, &instance_id)?;
  if state.running.lock().unwrap().contains_key(&instance_id) {
    return Err("La instancia ya está en ejecución.".into());
  }
  let config = read_config();
  let game_default = config.get("game_default");
  let global_str = |key: &str| {
    game_default
      .and_then(|g| g.get(key))
      .and_then(|v| v.as_str())
      .map(|s| s.to_string())
  };
  let global_u32 = |key: &str| {
    game_default
      .and_then(|g| g.get(key))
      .and_then(|v| v.as_i64())
      .map(|v| v as u32)
  };
  let global_bool = |key: &str| {
    game_default
      .and_then(|g| g.get(key))
      .and_then(|v| v.as_bool())
  };

  let running = state.running.clone();
  let pending_exit = state.pending_exit.clone();

  let instance = {
    let mut manager = state.instances.lock().unwrap();
    let mut instance = manager.get_instance(&instance_id)?;
    // Record this launch as the last time the instance was played.
    instance.last_played = Some(Utc::now().to_rfc3339());
    if let Some(stored) = manager.instances.get_mut(&instance_id) {
      stored.last_played = instance.last_played.clone();
    }
    manager.save();
    instance
  };

  // Per-instance config overrides the global `game_default` when present.
  let ram_min = instance
    .memory_min
    .clone()
    .or_else(|| global_str("memory_min"))
    .unwrap_or_else(|| "512M".to_string());
  let ram_max = instance
    .memory_max
    .clone()
    .or_else(|| global_str("memory_max"))
    .unwrap_or_else(|| "2048M".to_string());
  let width = instance.width.or_else(|| global_u32("width"));
  let height = instance.height.or_else(|| global_u32("height"));
  let fullscreen = instance
    .fullscreen
    .or_else(|| global_bool("fullscreen"))
    .unwrap_or(false);

  ilog!(
    "Lanzando '{}' | version={} | loader={:?}",
    instance.title,
    instance.minecraft_version,
    instance.loader_type
  );

  let is_offline = access_token.is_none();
  let effective_token = access_token.unwrap_or_else(|| "0".to_string());
  let effective_uuid = if is_offline {
    offline_uuid(&username)
  } else {
    uuid
  };

  let auth = Authenticator {
    access_token: effective_token,
    name: username,
    uuid: effective_uuid,
    xbox_account: Some(xbox_account).unwrap(),
    user_properties: Some(user_properties).unwrap(),
    client_id: None,
    client_token: None,
  };

  let loader_type =
    instance
      .loader_type
      .as_deref()
      .and_then(|lt: &str| match lt.to_lowercase().as_str() {
        "fabric" => Some(minecraft_java_rs_core::models::loader::LoaderType::Fabric),
        "forge" => Some(minecraft_java_rs_core::models::loader::LoaderType::Forge),
        "neoforge" => Some(minecraft_java_rs_core::models::loader::LoaderType::NeoForge),
        "quilt" => Some(minecraft_java_rs_core::models::loader::LoaderType::Quilt),
        "legacyfabric" | "legacy_fabric" => {
          Some(minecraft_java_rs_core::models::loader::LoaderType::LegacyFabric)
        }
        _ => None,
      });

  let loader = minecraft_java_rs_core::launcher::options::LoaderConfig {
    enable: loader_type.is_some(),
    loader_type,
    build: instance
      .loader_build
      .clone()
      .unwrap_or_else(|| "latest".into()),
    ..Default::default()
  };

  use minecraft_java_rs_core::launcher::options::{JavaOptions, MemoryConfig, ScreenConfig};
  let options = LaunchOptions {
    path: get_meta_dir(),
    instance: Some(instance.path.to_string_lossy().into_owned()),
    version: instance.minecraft_version.clone(),
    authenticator: auth,
    loader,
    bypass_offline: is_offline,
    memory: MemoryConfig {
      min: ram_min,
      max: ram_max,
    },
    screen: ScreenConfig {
      width,
      height,
      fullscreen,
    },
    java: JavaOptions {
      version: instance.java_version.clone(),
      ..Default::default()
    },
    timeout_secs: 30,
    download_concurrency: 400,
    verify: false,
    verify_concurrency: 4,
    game_args: vec![],
    jvm_args: vec![],
    url: None,
    mcp: None,
    intel_enabled_mac: false,
    skip_bundle_check: true,
    force_ipv4: false,
    // Resolución DNS por defecto: el lanzamiento no descarga (skip_bundle_check),
    // así que el remedio DNS-over-HTTPS solo aplica a la descarga de la instancia.
    dns: None,
  };

  let (tx, mut rx) = mpsc::channel::<LaunchEvent>(512);

  let app_ev = app.clone();
  let app_ev2 = app.clone();
  let running_ev = running.clone();
  let pending_exit_ev = pending_exit.clone();
  let id_ev = instance_id.clone();
  let id_ev2 = instance_id.clone();
  let instances_ev = state.instances.clone();
  // Play time counts from here to the moment the process exits (JVM start-up
  // included: it's time the game is open for the player).
  let session_start = std::time::Instant::now();
  tokio::spawn(async move {
    let mut log_buf: Vec<String> = Vec::new();
    let mut exit_code: i32 = -1;

    while let Some(event) = rx.recv().await {
      match event {
        LaunchEvent::Data(line) => {
          log_buf.push(line.clone());
          let log_type = log_level(&line).unwrap_or("info").to_string();
          app_ev
            .emit(
              "instance-log",
              elysis_client::InstanceLogPayload {
                instance_id: id_ev.clone(),
                log_type,
                content: line,
              },
            )
            .ok();
        }
        LaunchEvent::Close(code) => {
          exit_code = code;
        }
        LaunchEvent::Error(msg) => {
          ilog_err!("[mc-core] {}", msg);
        }
        _ => {}
      }
    }

    // Sum this session to the instance's play time; the UI updates from the
    // event (it carries the whole instance, like `list_instances`).
    let session_secs = session_start.elapsed().as_secs();
    let updated = instances_ev
      .lock()
      .unwrap()
      .add_play_time(&id_ev2, session_secs);
    if let Some(updated) = updated {
      app_ev2.emit("instance-updated", updated).ok();
    }

    // All events drained — safe to inspect the full log.
    let is_last = {
      let mut map = running_ev.lock().unwrap();
      map.remove(&id_ev2);
      map.is_empty()
    };

    if Launcher::is_corrupt_crash(exit_code, &log_buf) {
      app_ev2.emit("minecraft-corrupt", id_ev2.clone()).ok();
    } else {
      app_ev2.emit("minecraft-closed", id_ev2.clone()).ok();
    }

    if is_last && pending_exit_ev.load(std::sync::atomic::Ordering::Relaxed) {
      app_ev2.exit(0);
    }
  });

  ilog!("Lanzando Minecraft...");

  let mut child = Launcher::new(options)
    .launch(tx.clone())
    .await
    .map_err(|e| e.to_string())?;

  let (kill_tx, kill_rx) = tokio::sync::oneshot::channel::<()>();
  running.lock().unwrap().insert(instance_id, kill_tx);
  drop(reservation);

  tokio::spawn(async move {
    tokio::select! {
      status = child.wait() => {
        let code = status.ok().and_then(|s| s.code()).unwrap_or(-1);
        let _ = tx.send(LaunchEvent::Close(code)).await;
      }
      _ = kill_rx => {
        let _ = child.kill().await;
        let _ = child.wait().await;
        let _ = tx.send(LaunchEvent::Close(-1)).await;
      }
    }
  });

  Ok(())
}

#[command]
pub async fn install_minecraft(
  app: AppHandle,
  instance_id: String,
  force: bool,
  state: State<'_, AppState>,
  bridge: State<'_, Bridge>,
) -> Result<(), String> {
  // Minecraft/loader files go into the instance folder too: keep provider
  // operations off it until this finishes.
  let _reservation = state.reserve(&bridge, &instance_id)?;
  let instance = {
    let manager = state.instances.lock().unwrap();
    manager.get_instance(&instance_id)?
  };

  // Ajustes de red/descarga configurables desde la pestaña "Conexión".
  let config = read_config();
  let app_cfg = config.get("app");
  let app_bool = |key: &str| {
    app_cfg
      .and_then(|a| a.get(key))
      .and_then(|v| v.as_bool())
      .unwrap_or(false)
  };

  // Remedio opcional para redes con DNS roto/secuestrado: resolver todos los
  // hosts vía DNS-over-HTTPS contra Cloudflare (1.1.1.1) en vez del resolutor
  // del sistema.
  let dns = if app_bool("cloudflare_dns") {
    Some(std::net::IpAddr::V4(std::net::Ipv4Addr::new(1, 1, 1, 1)))
  } else {
    None
  };
  // Fuerza IPv4 cuando la ruta IPv6 está rota (fallos que desaparecen con VPN).
  let force_ipv4 = app_bool("force_ipv4");
  // Workers concurrentes de descarga (el crate lo limita a 1–64).
  let download_concurrency = app_cfg
    .and_then(|a| a.get("download_concurrency"))
    .and_then(|v| v.as_u64())
    .map(|v| v as u32)
    .unwrap_or(64);

  let loader_type =
    instance
      .loader_type
      .as_deref()
      .and_then(|lt| match lt.to_lowercase().as_str() {
        "fabric" => Some(minecraft_java_rs_core::models::loader::LoaderType::Fabric),
        "forge" => Some(minecraft_java_rs_core::models::loader::LoaderType::Forge),
        "neoforge" => Some(minecraft_java_rs_core::models::loader::LoaderType::NeoForge),
        "quilt" => Some(minecraft_java_rs_core::models::loader::LoaderType::Quilt),
        "legacyfabric" | "legacy_fabric" => {
          Some(minecraft_java_rs_core::models::loader::LoaderType::LegacyFabric)
        }
        _ => None,
      });

  let loader = minecraft_java_rs_core::launcher::options::LoaderConfig {
    enable: loader_type.is_some(),
    loader_type,
    build: instance
      .loader_build
      .clone()
      .unwrap_or_else(|| "latest".into()),
    ..Default::default()
  };

  let auth = Authenticator {
    access_token: "offline".into(),
    name: "install".into(),
    uuid: "00000000-0000-0000-0000-000000000001".into(),
    xbox_account: None,
    user_properties: None,
    client_id: None,
    client_token: None,
  };

  use minecraft_java_rs_core::launcher::options::{JavaOptions, MemoryConfig, ScreenConfig};
  let options = LaunchOptions {
    path: get_meta_dir(),
    instance: Some(instance.path.to_string_lossy().into_owned()),
    version: instance.minecraft_version.clone(),
    authenticator: auth,
    loader,
    bypass_offline: true,
    memory: MemoryConfig::default(),
    screen: ScreenConfig::default(),
    java: JavaOptions::default(),
    timeout_secs: 30,
    download_concurrency,
    verify: false,
    verify_concurrency: 4,
    game_args: vec![],
    jvm_args: vec![],
    url: None,
    mcp: None,
    intel_enabled_mac: false,
    skip_bundle_check: !force,
    force_ipv4,
    dns,
  };

  let (tx, mut rx) = mpsc::channel::<LaunchEvent>(512);

  let app_ev = app.clone();
  let id_ev = instance_id.clone();
  let mc_version_ev = instance.minecraft_version.clone();
  // mc-core (0.4.2+) already coalesces progress: at most every 100 ms per
  // kind, newest value, finished stages and other events right away. Each
  // event here becomes one webview event.
  tokio::spawn(async move {
    let emit = |payload: ProgressPayload| {
      app_ev.emit("minecraft-progress", payload).ok();
    };
    let data = |kind: String| {
      Some(ProgressData {
        instance_id: Some(id_ev.clone()),
        mc_version: Some(mc_version_ev.clone()),
        kind: Some(kind),
      })
    };

    while let Some(event) = rx.recv().await {
      match event {
        LaunchEvent::Progress {
          downloaded,
          total,
          kind,
        } => emit(ProgressPayload {
          values: [downloaded as usize, total.max(1) as usize],
          method: Download,
          indeterminate: false,
          data: data(kind),
        }),
        LaunchEvent::Check {
          current,
          total,
          kind,
        } => emit(ProgressPayload {
          values: [current, total.max(1)],
          method: Check,
          indeterminate: false,
          data: data(kind),
        }),
        LaunchEvent::Extract(name) => emit(ProgressPayload {
          values: [0, 0],
          method: Extract,
          indeterminate: true,
          data: data(name),
        }),
        LaunchEvent::Patch(msg) => emit(ProgressPayload {
          values: [0, 0],
          method: Patch,
          indeterminate: true,
          data: data(msg),
        }),
        LaunchEvent::Speed(bps) => {
          app_ev
            .emit(
              "download-speed",
              DownloadSpeedPayload {
                bps,
                instance_id: Some(id_ev.clone()),
              },
            )
            .ok();
        }
        LaunchEvent::GameDownloadFinished => {
          ilog!("Minecraft descargado para la instancia {}", id_ev);
          app_ev.emit("minecraft-done", id_ev.clone()).ok();
        }
        LaunchEvent::Error(msg) => {
          ilog_err!("[mc-core] {}", msg);
        }
        _ => {}
      }
    }
  });

  Launcher::new(options)
    .download_game(tx)
    .await
    .map_err(|e| e.to_string())?;

  Ok(())
}

#[derive(Serialize, Clone)]
struct SkipSugestedRamPayload {
  instance_id: String,
  sugested_ram_mb: u32,
  total_ram_mb: u64,
}

#[command]
pub async fn create_instance(
  app: AppHandle,
  launcher_id: String,
  id: String,
  slug: String,
  title: String,
  minecraft_version: String,
  loader_type: Option<String>,
  loader_build: Option<String>,
  icon: Option<String>,
  landscape: Option<String>,
  java_version: Option<String>,
  sugested_ram: Option<u32>,
  state: State<'_, AppState>,
) -> Result<InstalledInstance, String> {
  let total_ram = crate::commands::total_memory(); // bytes

  let mut manager = state.instances.lock().unwrap();
  let is_new = !manager.instances.contains_key(&id);

  // Only on initial creation: derive memory_max from the suggested RAM when the
  // machine has at least that much total RAM, otherwise notify the frontend so it
  // can fall back to the global config.
  let memory_max = if is_new {
    match sugested_ram {
      Some(mb) if (mb as u64) * 1024 * 1024 <= total_ram => Some(format!("{}M", mb)),
      Some(mb) => {
        app
          .emit(
            "skip-sugested-ram",
            SkipSugestedRamPayload {
              instance_id: id.clone(),
              sugested_ram_mb: mb,
              total_ram_mb: total_ram / 1024 / 1024,
            },
          )
          .ok();
        None
      }
      None => None,
    }
  } else {
    None
  };

  manager.create_instance(
    launcher_id,
    id,
    slug,
    title,
    minecraft_version,
    loader_type,
    loader_build,
    icon,
    landscape,
    java_version,
    sugested_ram,
    memory_max,
  )
}

#[command]
pub fn list_instances(state: State<'_, AppState>) -> Vec<InstalledInstance> {
  let manager = state.instances.lock().unwrap();
  manager.instances.values().cloned().collect()
}

#[command]
pub async fn update_instance_settings(
  instance_id: String,
  width: u32,
  height: u32,
  fullscreen: bool,
  memory_min_mb: u32,
  memory_max_mb: u32,
  state: State<'_, AppState>,
) -> Result<InstalledInstance, String> {
  if width < 640 || height < 480 {
    return Err("La resolución mínima es 640 × 480".into());
  }
  if memory_min_mb < 512 || memory_min_mb > memory_max_mb {
    return Err("El rango de memoria no es válido".into());
  }

  state.instances.lock().unwrap().update_instance_settings(
    &instance_id,
    width,
    height,
    fullscreen,
    memory_min_mb,
    memory_max_mb,
  )
}

#[derive(Serialize, Clone)]
pub struct UninstallInstanceResult {
  pub deleted: bool,
  pub path: String,
}

#[command]
pub async fn uninstall_instance(
  id: String,
  state: State<'_, AppState>,
  bridge: State<'_, Bridge>,
) -> Result<UninstallInstanceResult, String> {
  let _reservation = state.reserve(&bridge, &id)?;
  if state.running.lock().unwrap().contains_key(&id) {
    return Err("Cerrá Minecraft antes de eliminar la instancia.".into());
  }
  // Resolver el path desde el manager.
  let path = {
    let manager = state.instances.lock().unwrap();
    manager.get_instance(&id)?.path.clone()
  };

  let deleted = if path.exists() {
    fs::remove_dir_all(&path).map_err(|e| format!("Error borrando carpeta de instancia: {}", e))?;
    true
  } else {
    false
  };

  {
    let mut manager = state.instances.lock().unwrap();
    manager.remove_instance(&id);
  }
  Ok(UninstallInstanceResult {
    deleted,
    path: path.to_string_lossy().into_owned(),
  })
}

#[command]
pub async fn open_instance_folder(id: String, state: State<'_, AppState>) -> Result<(), String> {
  // Resolver el path desde el manager.
  let path = {
    let manager = state.instances.lock().unwrap();
    manager.get_instance(&id)?.path.clone()
  };
  if !path.exists() {
    return Err(format!("Carpeta no encontrada: {}", path.display()));
  }
  open::that(&path).map_err(|e| e.to_string())
}

#[command]
pub async fn stop_instance(instance_id: String, state: State<'_, AppState>) -> Result<(), String> {
  let kill_tx = state
    .running
    .lock()
    .unwrap()
    .remove(&instance_id)
    .ok_or_else(|| format!("La instancia '{}' no está en ejecución", instance_id))?;
  let _ = kill_tx.send(());
  Ok(())
}

/// Asked by the frontend's close handler, which otherwise destroys the
/// window even when the Rust `CloseRequested` handler prevented the close.
#[command]
pub fn keeps_window_open(state: State<'_, AppState>, bridge: State<'_, Bridge>) -> bool {
  state.keeps_window_open(&bridge)
}

#[command]
pub fn get_running_instances(state: State<'_, AppState>) -> Vec<String> {
  state.running.lock().unwrap().keys().cloned().collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceLogFile {
  pub name: String,
  pub size: u64,
  /// Última modificación, en milisegundos desde epoch.
  pub modified: i64,
}

fn instance_logs_dir(id: &str, state: &State<'_, AppState>) -> Result<PathBuf, String> {
  let manager = state.instances.lock().unwrap();
  Ok(manager.get_instance(id)?.path.join("logs"))
}

/// Archivos de `<instancia>/logs/` (`.log` y `.log.gz`), el más nuevo primero.
#[command]
pub async fn list_instance_logs(
  id: String,
  state: State<'_, AppState>,
) -> Result<Vec<InstanceLogFile>, String> {
  let dir = instance_logs_dir(&id, &state)?;
  let Ok(entries) = fs::read_dir(&dir) else {
    return Ok(vec![]);
  };
  let mut files: Vec<InstanceLogFile> = entries
    .flatten()
    .filter_map(|entry| {
      let name = entry.file_name().to_string_lossy().into_owned();
      if !(name.ends_with(".log") || name.ends_with(".log.gz")) {
        return None;
      }
      let meta = entry.metadata().ok().filter(|m| m.is_file())?;
      let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
      Some(InstanceLogFile {
        name,
        size: meta.len(),
        modified,
      })
    })
    .collect();
  files.sort_by(|a, b| b.modified.cmp(&a.modified));
  Ok(files)
}

/// Lee un archivo de `<instancia>/logs/` (descomprime los `.gz`) y lo devuelve
/// por líneas con su nivel. Las líneas sin nivel (trazas de error) heredan el
/// de la anterior.
#[command]
pub async fn read_instance_log(
  id: String,
  name: String,
  state: State<'_, AppState>,
) -> Result<Vec<elysis_client::InstanceLogPayload>, String> {
  if name.contains(['/', '\\']) || name.contains("..") {
    return Err(format!("Nombre de archivo inválido: '{}'", name));
  }
  let path = instance_logs_dir(&id, &state)?.join(&name);

  tokio::task::spawn_blocking(move || {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let bytes = if name.ends_with(".gz") {
      use std::io::Read;
      let mut out = Vec::new();
      flate2::read::GzDecoder::new(&bytes[..])
        .read_to_end(&mut out)
        .map_err(|e| e.to_string())?;
      out
    } else {
      bytes
    };

    let text = String::from_utf8_lossy(&bytes);
    let mut level = "info";
    Ok(
      text
        .lines()
        .map(|line| {
          if let Some(found) = log_level(line) {
            level = found;
          }
          elysis_client::InstanceLogPayload {
            instance_id: id.clone(),
            log_type: level.to_string(),
            content: line.to_string(),
          }
        })
        .collect(),
    )
  })
  .await
  .map_err(|e| e.to_string())?
}
