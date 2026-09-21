#![allow(dead_code)]

use tauri::Emitter;
use tauri::{command, AppHandle, State};

use chrono::Utc;
use elysis_client::{
  get_meta_dir, DownloadSpeedPayload, ProgressData, ProgressMethod::*, ProgressPayload,
};
use futures::stream::{self, StreamExt};
use hex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::Digest;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::{fs, path::PathBuf};
use walkdir::WalkDir;

use minecraft_java_rs_core::{
  launcher::{events::LaunchEvent, options::LaunchOptions, Launcher},
  models::minecraft::Authenticator,
  models::minecraft::XboxAccount,
};
use tokio::sync::mpsc;

use crate::commands::auth::offline_uuid;
use crate::commands::config::get_config;
use crate::ilog;
use crate::ilog_err;
use crate::state::instance_manager::InstalledInstance;
use crate::state::AppState;

use lazy_static::lazy_static;
use regex::Regex;

lazy_static! {
  static ref MC_LOG_LEVEL_RE: Regex = Regex::new(r"\[([^\]/]+)/([A-Z]+)\]").unwrap();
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

#[command]
pub async fn get_instances(launcher_id: String) -> Result<Vec<Value>, String> {
  let api_url = "https://fitzxel-cl-api.vercel.app/v2";
  let url = format!("{}/{}/instances", api_url, launcher_id);

  let client = reqwest::Client::new();
  let resp = client
    .get(&url)
    .send()
    .await
    .map_err(|e| e.to_string())?
    .json::<Vec<Value>>()
    .await
    .map_err(|e| e.to_string())?;

  Ok(resp)
}

#[command]
pub async fn get_instance(
  id: Option<String>,
  slug: Option<String>,
  code: Option<String>,
) -> Result<Value, String> {
  let api_url = "https://fitzxel-cl-api.vercel.app/v2";

  let query = if let Some(i) = id {
    format!("id={}", i)
  } else if let Some(s) = slug {
    format!("slug={}", s)
  } else if let Some(c) = code {
    format!("code={}", urlencoding::encode(&c))
  } else {
    return Err("No se especifico ninguna instancia".into());
  };

  let url = format!("{}/instance?{}", api_url, query);

  let client = reqwest::Client::new();
  let response = client.get(&url).send().await.map_err(|e| e.to_string())?;

  if response.status() == 404 {
    return Err("404: Instancia no encontrada".into());
  }

  if !response.status().is_success() {
    return Err(format!(
      "Error {}: fallo al obtener instancia",
      response.status()
    ));
  }

  let data = response.json::<Value>().await.map_err(|e| e.to_string())?;

  Ok(data)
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

#[derive(Debug, Serialize, Deserialize, Clone)]
struct ManifestEntry {
  path: String,
  size: Option<u64>,
  sha1: Option<String>,
  sha512: Option<String>,
  updated_at: Option<String>,
}

type FilesManifest = std::collections::HashMap<String, ManifestEntry>;

fn manifest_path(instance_dir: &PathBuf, filename: &str) -> PathBuf {
  instance_dir.join(filename)
}

fn load_manifest(instance_dir: &PathBuf, filename: &str) -> FilesManifest {
  let path = manifest_path(instance_dir, filename);
  if path.exists() {
    match fs::read_to_string(&path) {
      Ok(s) => serde_json::from_str::<FilesManifest>(&s).unwrap_or_default(),
      Err(_) => HashMap::new(),
    }
  } else {
    HashMap::new()
  }
}

fn save_manifest(instance_dir: &PathBuf, filename: &str, manifest: &FilesManifest) {
  let path = manifest_path(instance_dir, filename);
  if let Ok(s) = serde_json::to_string_pretty(manifest) {
    let _ = fs::write(path, s);
  }
}

fn compute_file_hashes(path: &PathBuf) -> Result<(u64, String, String), String> {
  // Read full file into memory and compute hashes (simpler API for sha crates)
  let data = fs::read(path).map_err(|e| e.to_string())?;
  let total = data.len() as u64;
  let s1 = hex::encode(sha1::Sha1::from(&data).digest().bytes());
  let s512 = hex::encode(sha2::Sha512::digest(&data));
  Ok((total, s1, s512))
}

#[command]
pub async fn launch_instance(
  app: AppHandle,
  instance_id: String,
  username: String,
  uuid: String,
  access_token: String,
  xbox_account: Option<XboxAccount>,
  user_properties: Option<String>,
  state: State<'_, AppState>,
) -> Result<(), String> {
  let config = get_config();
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

  let is_offline = access_token.is_empty();
  let effective_token = if is_offline {
    "0".to_string()
  } else {
    access_token
  };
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
  tokio::spawn(async move {
    let mut log_buf: Vec<String> = Vec::new();
    let mut exit_code: i32 = -1;

    while let Some(event) = rx.recv().await {
      match event {
        LaunchEvent::Data(line) => {
          log_buf.push(line.clone());
          let log_type = MC_LOG_LEVEL_RE
            .captures_iter(&line)
            .find_map(|caps| {
              let level = caps.get(2)?.as_str();
              match level {
                "DEBUG" => Some("debug"),
                "WARN" => Some("warn"),
                "ERROR" => Some("error"),
                "FATAL" => Some("fatal"),
                "INFO" => Some("info"),
                _ => None,
              }
            })
            .unwrap_or("info")
            .to_string();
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
pub async fn install_instance_files(
  app: AppHandle,
  instance_id: String,
  instance_code: Option<String>,
  ignored_paths: Option<Vec<String>>,
  force: bool,
  state: State<'_, AppState>,
) -> Result<InstalledInstance, String> {
  let instance = {
    let mut manager = state.instances.lock().unwrap();
    manager.get_instance(&instance_id).unwrap()
  };

  let instance_dir = instance.path.clone();
  fs::create_dir_all(&instance_dir).ok();

  // Descargas simultáneas de archivos de la instancia, configurable desde la
  // pestaña "Conexión" (`app.download_concurrency`, limitado a 1–64). Aquí los
  // archivos son muchos y pequeños, así que usamos 4× ese valor (máx. 256).
  let download_concurrency = get_config()
    .get("app")
    .and_then(|a| a.get("download_concurrency"))
    .and_then(|v| v.as_u64())
    .map(|v| v.clamp(1, 64) as usize)
    .unwrap_or(64)
    * 4;

  // Load existing manifests (if any)
  let local_files_manifest_map = load_manifest(&instance_dir, "files_manifest.json");
  let local_overrides_manifest = load_manifest(&instance_dir, "overrides_manifest.json");
  // Wrap manifest in Arc<Mutex> so concurrent tasks can update it
  let local_files_manifest: Arc<Mutex<FilesManifest>> =
    Arc::new(Mutex::new(local_files_manifest_map));

  // Build ignored set
  let ignored_set: HashSet<String> = match &ignored_paths {
    Some(v) => v.iter().cloned().collect(),
    None => HashSet::new(),
  };

  let api_url = "https://fitzxel-cl-api.vercel.app/v2".to_string();

  let url = if let Some(code) = &instance_code {
    format!("{}/instance/{}/files?code={}", api_url, instance_id, code)
  } else {
    format!("{}/instance/{}/files", api_url, instance_id)
  };

  let client = reqwest::Client::builder()
    .timeout(std::time::Duration::from_secs(300))
    .build()
    .unwrap_or_default();

  let response = client
    .get(&url)
    .send()
    .await
    .map_err(|e| format!("Error fetching files: {}", e))?;

  if response.status() == reqwest::StatusCode::UNAUTHORIZED {
    return Err("401: No autorizado para acceder a los archivos de esta instancia".into());
  }

  let files: Vec<Value> = response
    .json()
    .await
    .map_err(|e| format!("Error parsing files JSON: {}", e))?;

  ilog!("Total archivos remotos: {}", files.len());

  let sorted_files = files.clone();
  let overrides = sorted_files
    .iter()
    .find(|f| f["path"].as_str() == Some("overrides.zip"))
    .cloned();
  let regular_files: Vec<Value> = sorted_files
    .iter()
    .filter(|f| f["path"].as_str() != Some("overrides.zip"))
    .cloned()
    .collect();

  // Build remote manifest map from API list (excluding overrides.zip)
  let mut remote_map: HashMap<String, ManifestEntry> = HashMap::new();
  let mut remote_value_map: HashMap<String, Value> = HashMap::new();
  for f in &regular_files {
    if let Some(p) = f["path"].as_str() {
      if ignored_set.contains(p) {
        continue;
      }
      let size = f.get("size").and_then(|v| v.as_u64());
      let sha1 = f
        .get("hashes")
        .and_then(|h| h.get("sha1"))
        .and_then(|s| s.as_str())
        .map(|s| s.to_string());
      let sha512 = f
        .get("hashes")
        .and_then(|h| h.get("sha512"))
        .and_then(|s| s.as_str())
        .map(|s| s.to_string());
      remote_map.insert(
        p.to_string(),
        ManifestEntry {
          path: p.to_string(),
          size,
          sha1,
          sha512,
          updated_at: None,
        },
      );
      remote_value_map.insert(p.to_string(), f.clone());
    }
  }

  // Compute diffs: new, modified, deleted
  let mut new_files: Vec<ManifestEntry> = Vec::new();
  let mut modified_files: Vec<ManifestEntry> = Vec::new();
  let mut deleted_files: Vec<String> = Vec::new();

  // When force=true, build snapshot from actual disk hashes instead of the cached manifest.
  let local_snapshot: FilesManifest = if force {
    let mut disk_snapshot = FilesManifest::new();
    for path in remote_map.keys() {
      let full_path = instance_dir.join(path);
      if full_path.exists() {
        if let Ok((size, sha1, sha512)) = compute_file_hashes(&full_path) {
          disk_snapshot.insert(
            path.clone(),
            ManifestEntry {
              path: path.clone(),
              size: Some(size),
              sha1: Some(sha1),
              sha512: Some(sha512),
              updated_at: None,
            },
          );
        }
      }
    }
    disk_snapshot
  } else {
    let m = local_files_manifest.lock().unwrap();
    m.clone()
  };

  let check_total = remote_map.len();
  for (check_idx, (path, remote_entry)) in remote_map.iter().enumerate() {
    match local_snapshot.get(path) {
      None => new_files.push(remote_entry.clone()),
      Some(local_entry) => {
        let mut is_modified = false;
        if let (Some(rsize), Some(lsize)) = (remote_entry.size, local_entry.size) {
          if rsize != lsize {
            is_modified = true;
          }
        } else if remote_entry.size.is_some() && local_entry.size.is_none() {
          is_modified = true;
        }

        if !is_modified {
          if let (Some(rsha1), Some(lsha1)) =
            (remote_entry.sha1.as_ref(), local_entry.sha1.as_ref())
          {
            if rsha1 != lsha1 {
              is_modified = true;
            }
          }
          if !is_modified {
            if let (Some(rsha512), Some(lsha512)) =
              (remote_entry.sha512.as_ref(), local_entry.sha512.as_ref())
            {
              if rsha512 != lsha512 {
                is_modified = true;
              }
            }
          }
        }

        if is_modified {
          modified_files.push(remote_entry.clone());
        }
      }
    }

    app
      .emit(
        "instance-progress",
        ProgressPayload {
          values: [check_idx + 1, check_total.max(1)],
          method: Check,
          indeterminate: false,
          data: Some(ProgressData {
            instance_id: Some(instance_id.clone()),
            mc_version: None,
            kind: None,
          }),
        },
      )
      .ok();
  }

  for (path, _local_entry) in &local_snapshot {
    if ignored_set.contains(path) {
      continue;
    }
    if !remote_map.contains_key(path) {
      deleted_files.push(path.clone());
    }
  }

  ilog!(
    "Diffs — new: {} | modified: {} | deleted: {}",
    new_files.len(),
    modified_files.len(),
    deleted_files.len()
  );

  // Delete obsolete files from disk (deleted_files)
  for path in &deleted_files {
    let full_path = instance_dir.join(path);
    if full_path.exists() {
      match fs::remove_file(&full_path) {
        Ok(_) => {
          ilog!("Deleted obsolete file: {}", path);
          let mut m = local_files_manifest.lock().unwrap();
          m.remove(path);
        }
        Err(e) => {
          ilog_err!("Error deleting {}: {}", path, e);
        }
      }
    } else {
      // If file doesn't exist on disk, ensure it's removed from manifest
      let mut m = local_files_manifest.lock().unwrap();
      m.remove(path);
    }

    // Try to remove empty parent directories up to instance_dir
    if let Some(mut parent) = instance_dir.join(path).parent().map(|p| p.to_path_buf()) {
      while parent.starts_with(&instance_dir) {
        match fs::read_dir(&parent) {
          Ok(mut rd) => {
            if rd.next().is_none() {
              let _ = fs::remove_dir(&parent);
            } else {
              break;
            }
          }
          Err(_) => break,
        }
        if let Some(p) = parent.parent() {
          parent = p.to_path_buf();
        } else {
          break;
        }
      }
    }
  }

  // Persist manifest after deletions
  {
    let m = local_files_manifest.lock().unwrap();
    save_manifest(&instance_dir, "files_manifest.json", &m);
  }

  // Download new and modified files with verification and retries
  let mut to_download: Vec<ManifestEntry> = Vec::new();
  to_download.extend(new_files.into_iter());
  to_download.extend(modified_files.into_iter());

  let total = to_download.len() + if overrides.is_some() { 1 } else { 0 };
  let count = AtomicUsize::new(0);

  let remote_values = Arc::new(remote_value_map);
  let manifest_arc = local_files_manifest.clone();

  // Prepare clones for tasks so originals can be used later
  let client_task = client.clone();
  let instance_dir_task = instance_dir.clone();
  let app_task = app.clone();
  let count_arc = Arc::new(count);
  let count_for_tasks = count_arc.clone();
  let instance_id_task = instance_id.clone();

  stream::iter(to_download)
    .for_each_concurrent(download_concurrency, move |entry| {
      let client = client_task.clone();
      let instance_dir = instance_dir_task.clone();
      let app = app_task.clone();
      let remote_values = remote_values.clone();
      let manifest_arc = manifest_arc.clone();
      let count_ref = count_for_tasks.clone();
      let instance_id = instance_id_task.clone();

      async move {
        let path = entry.path.clone();
        let local_path = instance_dir.join(&path);
        if let Some(parent) = local_path.parent() {
          fs::create_dir_all(parent).ok();
        }

        // get download url
        let dl_url_opt = remote_values
          .get(&path)
          .and_then(|v| v["downloads"].as_array())
          .and_then(|arr| arr.first())
          .and_then(|val| val.as_str())
          .map(|s| s.to_string());

        if dl_url_opt.is_none() {
          ilog_err!("No download URL for {}", path);
          count_ref.fetch_add(1, Ordering::Relaxed);
          return;
        }

        let dl_url = dl_url_opt.unwrap();
        let mut attempts = 0usize;
        let mut success = false;

        while attempts < 3 && !success {
          attempts += 1;
          match client.get(&dl_url).send().await {
            Ok(resp) => {
              match resp.bytes().await {
                Ok(bytes) => {
                  if fs::write(&local_path, &bytes).is_ok() {
                    match compute_file_hashes(&local_path) {
                      Ok((size, sha1, sha512)) => {
                        // verify with entry metadata (prefer sha512)
                        let mut ok = true;
                        if let Some(rsha512) = entry.sha512.as_ref() {
                          if &sha512 != rsha512 {
                            ok = false;
                          }
                        } else if let Some(rsha1) = entry.sha1.as_ref() {
                          if &sha1 != rsha1 {
                            ok = false;
                          }
                        }
                        if let Some(rsize) = entry.size {
                          if size != rsize {
                            ok = false;
                          }
                        }

                        if ok {
                          // update manifest
                          let mut m = manifest_arc.lock().unwrap();
                          m.insert(
                            path.clone(),
                            ManifestEntry {
                              path: path.clone(),
                              size: Some(size),
                              sha1: Some(sha1.clone()),
                              sha512: Some(sha512.clone()),
                              updated_at: Some(Utc::now().to_rfc3339()),
                            },
                          );
                          success = true;
                          ilog!("Downloaded and verified {}", path);
                        } else {
                          ilog_err!("Verification failed for {} (attempt {})", path, attempts);
                          let _ = fs::remove_file(&local_path);
                        }
                      }
                      Err(e) => {
                        ilog_err!("Hash compute error {}: {}", path, e);
                        let _ = fs::remove_file(&local_path);
                      }
                    }
                  } else {
                    ilog_err!("Error writing file {} (attempt {})", path, attempts);
                  }
                }
                Err(e) => ilog_err!("Error bytes {}: {}", path, e),
              }
            }
            Err(e) => ilog_err!("Error downloading {}: {} (attempt {})", path, e, attempts),
          }
        }

        if !success {
          ilog_err!("Failed to download/verify {} after attempts", path);
        }

        let c = count_ref.fetch_add(1, Ordering::Relaxed) + 1;
        app
          .emit(
            "instance-progress",
            ProgressPayload {
              values: [c, total],
              method: Download,
              indeterminate: false,
              data: Some(ProgressData {
                instance_id: Some(instance_id.clone()),
                mc_version: Some("".to_string()),
                kind: None,
              }),
            },
          )
          .ok();
      }
    })
    .await;

  if let Some(file) = overrides {
    let file_path = "overrides.zip";
    let local_path = instance_dir.join(file_path);
    let downloads = file["downloads"].as_array();

    if let Some(dl_list) = downloads {
      if let Some(dl_url) = dl_list.first().and_then(|u| u.as_str()) {
        match client.get(dl_url).send().await {
          Ok(resp) => match resp.bytes().await {
            Ok(bytes) => {
              fs::write(&local_path, &bytes).ok();
            }
            Err(e) => ilog_err!("Error bytes overrides.zip: {}", e),
          },
          Err(e) => ilog_err!("Error descargando overrides.zip: {}", e),
        }
      }
    }

    let c = count_arc.fetch_add(1, Ordering::Relaxed) + 1;
    app
      .emit(
        "instance-progress",
        ProgressPayload {
          values: [c, total],
          method: Download,
          indeterminate: false,
          data: Some(ProgressData {
            instance_id: Some(instance_id.clone()),
            mc_version: Some("".to_string()),
            kind: None,
          }),
        },
      )
      .ok();

    if local_path.exists() {
      let c = count_arc.fetch_add(1, Ordering::Relaxed) + 1;
      app
        .emit(
          "instance-progress",
          ProgressPayload {
            values: [c, total],
            method: Extract,
            indeterminate: false,
            data: Some(ProgressData {
              instance_id: Some(instance_id.clone()),
              mc_version: Some("".to_string()),
              kind: None,
            }),
          },
        )
        .ok();

      ilog!("Extrayendo overrides.zip (diferencial)...");

      match fs::read(&local_path) {
        Ok(zip_bytes) => {
          let cursor = std::io::Cursor::new(zip_bytes);
          match zip::ZipArchive::new(cursor) {
            Ok(mut archive) => {
              let mut new_manifest: FilesManifest = HashMap::new();
              let mut seen: HashSet<String> = HashSet::new();

              let archive_len = archive.len();
              for i in 0..archive_len {
                app
                  .emit(
                    "instance-progress",
                    ProgressPayload {
                      values: [i + 1, archive_len],
                      method: Extract,
                      indeterminate: false,
                      data: Some(ProgressData {
                        instance_id: Some(instance_id.clone()),
                        mc_version: Some("".to_string()),
                        kind: None,
                      }),
                    },
                  )
                  .ok();

                if let Ok(mut zip_file) = archive.by_index(i) {
                  let name = zip_file.name().to_string();
                  let out_path = instance_dir.join(&name);

                  if name.ends_with('/') {
                    fs::create_dir_all(&out_path).ok();
                    continue;
                  }

                  // read file bytes from zip
                  let mut data: Vec<u8> = Vec::new();
                  if std::io::copy(&mut zip_file, &mut data).is_err() {
                    ilog_err!("Error leyendo entry {} en overrides.zip", name);
                    continue;
                  }

                  let size = data.len() as u64;
                  let s1 = hex::encode(sha1::Sha1::from(&data).digest().bytes());
                  let s512 = hex::encode(sha2::Sha512::digest(&data));

                  // compare with local overrides manifest (skipped when force=true)
                  let is_same = !force
                    && if let Some(local_entry) = local_overrides_manifest.get(&name) {
                      if let Some(rsha512) = local_entry.sha512.as_ref() {
                        &s512 == rsha512
                      } else if let Some(rsha1) = local_entry.sha1.as_ref() {
                        &s1 == rsha1
                      } else if let Some(rsize) = local_entry.size {
                        rsize == size
                      } else {
                        false
                      }
                    } else {
                      false
                    };

                  if is_same {
                    // keep existing file, record entry
                    new_manifest.insert(
                      name.clone(),
                      local_overrides_manifest.get(&name).unwrap().clone(),
                    );
                    seen.insert(name.clone());
                    continue;
                  }

                  // write file
                  if let Some(parent) = out_path.parent() {
                    fs::create_dir_all(parent).ok();
                  }
                  if fs::write(&out_path, &data).is_ok() {
                    new_manifest.insert(
                      name.clone(),
                      ManifestEntry {
                        path: name.clone(),
                        size: Some(size),
                        sha1: Some(s1),
                        sha512: Some(s512),
                        updated_at: Some(Utc::now().to_rfc3339()),
                      },
                    );
                    seen.insert(name.clone());
                  } else {
                    ilog_err!("Error escribiendo override {}", name);
                  }
                }
              }

              // remove files present in local manifest but missing in zip
              for (local_name, _local_entry) in &local_overrides_manifest {
                if !seen.contains(local_name) {
                  let p = instance_dir.join(local_name);
                  if p.exists() {
                    let _ = fs::remove_file(&p);
                  }
                }
              }

              // save new overrides manifest
              save_manifest(&instance_dir, "overrides_manifest.json", &new_manifest);

              ilog!("overrides.zip procesado diferencialmente");
              fs::remove_file(&local_path).ok();
            }
            Err(e) => ilog_err!("Error abriendo overrides.zip: {}", e),
          }
        }
        Err(e) => ilog_err!("Error leyendo overrides.zip: {}", e),
      }
    }
  }

  // Persist final manifest state
  {
    let m = local_files_manifest.lock().unwrap();
    save_manifest(&instance_dir, "files_manifest.json", &m);
  }

  ilog!("Instalacion completa: {}/{} archivos", total, total);

  app.emit("instance-done", instance_id).ok();

  Ok(instance)
}

#[command]
pub async fn install_instance_full(
  app: AppHandle,
  instance_id: String,
  instance_code: Option<String>,
  ignored_paths: Option<Vec<String>>,
  force: bool,
  state: State<'_, AppState>,
) -> Result<(), String> {
  install_instance_files(
    app.clone(),
    instance_id.clone(),
    instance_code,
    ignored_paths,
    force,
    state.clone(),
  )
  .await?;

  install_minecraft(app, instance_id, force, state).await?;

  Ok(())
}

#[command]
pub async fn install_minecraft(
  app: AppHandle,
  instance_id: String,
  force: bool,
  state: State<'_, AppState>,
) -> Result<(), String> {
  let instance = {
    let mut manager = state.instances.lock().unwrap();
    manager.get_instance(&instance_id).unwrap()
  };

  // Ajustes de red/descarga configurables desde la pestaña "Conexión".
  let config = get_config();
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
  tokio::spawn(async move {
    while let Some(event) = rx.recv().await {
      match event {
        LaunchEvent::Progress {
          downloaded,
          total,
          kind,
        } => {
          app_ev
            .emit(
              "minecraft-progress",
              ProgressPayload {
                values: [downloaded as usize, total.max(1) as usize],
                method: Download,
                indeterminate: false,
                data: Some(ProgressData {
                  instance_id: Some(id_ev.clone()),
                  mc_version: Some(mc_version_ev.clone()),
                  kind: Some(kind),
                }),
              },
            )
            .ok();
        }
        LaunchEvent::Extract(name) => {
          app_ev
            .emit(
              "minecraft-progress",
              ProgressPayload {
                values: [0, 0],
                method: Extract,
                indeterminate: true,
                data: Some(ProgressData {
                  instance_id: Some(id_ev.clone()),
                  mc_version: Some(mc_version_ev.clone()),
                  kind: Some(name),
                }),
              },
            )
            .ok();
        }
        LaunchEvent::Check {
          current,
          total,
          kind,
        } => {
          app_ev
            .emit(
              "minecraft-progress",
              ProgressPayload {
                values: [current as usize, total.max(1) as usize],
                method: Check,
                indeterminate: false,
                data: Some(ProgressData {
                  instance_id: Some(id_ev.clone()),
                  mc_version: Some(mc_version_ev.clone()),
                  kind: Some(kind),
                }),
              },
            )
            .ok();
        }
        LaunchEvent::Patch(msg) => {
          app_ev
            .emit(
              "minecraft-progress",
              ProgressPayload {
                values: [0, 0],
                method: Patch,
                indeterminate: true,
                data: Some(ProgressData {
                  instance_id: Some(id_ev.clone()),
                  mc_version: Some(mc_version_ev.clone()),
                  kind: Some(msg),
                }),
              },
            )
            .ok();
        }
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
          ilog_err!("GameDownloadFinished {}", id_ev.clone());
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
pub fn create_instance(
  app: AppHandle,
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
) -> InstalledInstance {
  let total_ram = crate::commands::get_system_ram(); // bytes (sysinfo 0.30)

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

  let instance = manager.create_instance(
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
  );
  instance
}

#[command]
pub fn list_instances(state: State<'_, AppState>) -> Vec<InstalledInstance> {
  let manager = state.instances.lock().unwrap();
  manager.instances.values().cloned().collect()
}

#[command]
pub fn update_instance_settings(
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
pub fn uninstall_instance(
  id: String,
  state: State<'_, AppState>,
) -> Result<UninstallInstanceResult, String> {
  // Resolver el path desde el manager.
  let path = {
    let mut manager = state.instances.lock().unwrap();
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
pub fn open_instance_folder(id: String, state: State<'_, AppState>) -> Result<(), String> {
  // Resolver el path desde el manager.
  let path = {
    let mut manager = state.instances.lock().unwrap();
    manager.get_instance(&id)?.path.clone()
  };
  if !path.exists() {
    return Err(format!("Carpeta no encontrada: {}", path.display()));
  }
  open::that(&path).map_err(|e| e.to_string())
}

#[command]
pub fn rebuild_instance_manifests(
  instance_id: String,
  state: State<'_, AppState>,
) -> Result<(), String> {
  let instance = {
    let mut manager = state.instances.lock().unwrap();
    manager.get_instance(&instance_id)?
  };

  let instance_dir = instance.path.clone();
  if !instance_dir.exists() {
    return Err(format!(
      "Instance dir not found: {}",
      instance_dir.display()
    ));
  }

  ilog!("Rebuilding manifests for instance {}", instance_id);

  let mut files_manifest: FilesManifest = HashMap::new();

  for entry in WalkDir::new(&instance_dir)
    .into_iter()
    .filter_map(Result::ok)
  {
    let path = entry.path();
    if path.is_dir() {
      continue;
    }
    if let Some(fname) = path.file_name().and_then(|f| f.to_str()) {
      if fname == "files_manifest.json" || fname == "overrides_manifest.json" {
        continue;
      }
    }

    match path.strip_prefix(&instance_dir) {
      Ok(rel) => {
        let rel_str = rel.to_string_lossy().to_string();
        match compute_file_hashes(&path.to_path_buf()) {
          Ok((size, sha1, sha512)) => {
            files_manifest.insert(
              rel_str.clone(),
              ManifestEntry {
                path: rel_str,
                size: Some(size),
                sha1: Some(sha1),
                sha512: Some(sha512),
                updated_at: Some(Utc::now().to_rfc3339()),
              },
            );
          }
          Err(e) => {
            ilog_err!("Error hashing {}: {}", path.display(), e);
          }
        }
      }
      Err(_) => continue,
    }
  }

  save_manifest(&instance_dir, "files_manifest.json", &files_manifest);

  // Do not create an empty overrides_manifest.json when no overrides.zip exists.

  ilog!("Rebuild complete: {} entries", files_manifest.len());
  Ok(())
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

#[command]
pub fn get_running_instances(state: State<'_, AppState>) -> Vec<String> {
  state.running.lock().unwrap().keys().cloned().collect()
}
