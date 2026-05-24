#![allow(dead_code)]

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use tauri::Emitter;
use tauri::{command, AppHandle, State};

use chrono::Utc;
use crysis_client::{get_instances_dir, ProgressData, ProgressMethod::*, ProgressPayload};
use futures::stream::{self, StreamExt};
use hex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::Digest;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::{fs, path::PathBuf, process::Command};
use walkdir::WalkDir;

use crate::commands::config::get_config;
use crate::core::engine::install_engine;
use crate::core::instance_manager::Instance;
use crate::ilog;
use crate::ilog_err;
use crate::state::AppState;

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
  launcher_id: String,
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

  let url = format!("{}/{}/instance?{}", api_url, launcher_id, query);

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

fn offline_uuid(username: &str) -> String {
  let name = format!("OfflinePlayer:{}", username);
  let digest = md5::compute(name.as_bytes());
  let mut bytes = digest.0;
  bytes[6] = (bytes[6] & 0x0f) | 0x30;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3],
        bytes[4], bytes[5],
        bytes[6], bytes[7],
        bytes[8], bytes[9],
        bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    )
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
  token: String,
  instance_code: Option<String>,
  ignored_paths: Option<Vec<String>>,
  state: State<'_, AppState>,
) -> Result<(), String> {
  // Get config values
  let config = get_config();
  let game_config = config
    .get("game")
    .and_then(|v| v.as_object())
    .ok_or("Invalid game config")?;

  let ram_min = game_config
    .get("ram_min")
    .and_then(|v| v.as_str())
    .unwrap_or("512M");
  let ram_max = game_config
    .get("ram_max")
    .and_then(|v| v.as_str())
    .unwrap_or("2048M");
  let width = game_config
    .get("width")
    .and_then(|v| v.as_i64())
    .unwrap_or(1280)
    .to_string();
  let height = game_config
    .get("height")
    .and_then(|v| v.as_i64())
    .unwrap_or(720)
    .to_string();
  let fullscreen = game_config
    .get("fullscreen")
    .and_then(|v| v.as_bool())
    .unwrap_or(false);

  // install remote files
  install_instance_files(
    app.clone(),
    instance_id.clone(),
    instance_code.clone(),
    ignored_paths.clone(),
    state.clone(),
  )
  .await?;

  // install minecraft and loaders
  let (
    instance,
    version,
    loader,
    instance_dir,
    cache_assets,
    java,
    jar,
    natives_dir,
    base,
    engine_libs,
    cache_libs,
    fabric_libs,
    fabric_main_class,
    parsed,
  ) = install_engine(app.clone(), instance_id.clone(), state.clone()).await?;

  // prepare launch
  let log_id = format!("{}-{}", instance.id, &instance.slug);
  ilog!(
    &app,
    &log_id,
    "Lanzando '{}' | version={} | loader={}",
    &instance.title,
    version,
    loader
  );

  let is_offline = token.is_empty();
  let user_type = if is_offline { "Legacy" } else { "msa" };
  let effective_token = if is_offline {
    "0".to_string()
  } else {
    token.clone()
  };
  let effective_uuid = if is_offline {
    offline_uuid(&username)
  } else {
    uuid.clone()
  };

  ilog!(
    &app,
    &log_id,
    "User type: {} | username: {} | uuid: {}",
    user_type,
    username,
    effective_uuid
  );

  let mut cmd = Command::new(&java);
  cmd.current_dir(&instance_dir);
  cmd.arg(format!("-Xms{}", ram_min));
  cmd.arg(format!("-Xmx{}", ram_max));
  cmd.arg(format!(
    "-Djava.library.path={}",
    natives_dir.to_string_lossy()
  ));

  if loader == "forge" {
    // launch forge loader
    let versions_dir = base.join("versions");

    let forge_version_entry = fs::read_dir(&versions_dir)
      .map_err(|e| e.to_string())?
      .filter_map(Result::ok)
      .find(|e| {
        let name = e.file_name().to_string_lossy().to_string();
        name.starts_with(&format!("{}-", version)) && name.contains("forge")
      })
      .ok_or_else(|| {
        format!(
          "No se encontro directorio de version Forge para {}. \
                Asegurate de que Forge esta instalado correctamente.",
          version
        )
      })?;

    let forge_dir = forge_version_entry.path();
    let forge_version_name = forge_dir.file_name().unwrap().to_string_lossy().to_string();
    let forge_json_path = forge_dir.join(format!("{}.json", forge_version_name));

    let forge_json_str = fs::read_to_string(&forge_json_path)
      .map_err(|e| format!("No se pudo leer forge JSON: {}", e))?;

    let forge_json: ForgeVersionJson = serde_json::from_str(&forge_json_str)
      .map_err(|e| format!("No se pudo parsear forge JSON: {}", e))?;

    let sep = if cfg!(windows) { ";" } else { ":" };
    let engine_libs_str = engine_libs.to_string_lossy().to_string();

    let has_module_path = forge_json
      .arguments
      .as_ref()
      .and_then(|a| a.jvm.as_ref())
      .map(|jvm| jvm.iter().any(|a| a.as_str() == Some("-p")))
      .unwrap_or(false);

    if has_module_path {
      let mut module_path_jars: HashSet<String> = HashSet::new();
      if let Some(args) = &forge_json.arguments {
        if let Some(jvm_args) = &args.jvm {
          let mut capture_next = false;
          for arg in jvm_args {
            if let Some(s) = arg.as_str() {
              if capture_next {
                let expanded = s
                  .replace("${library_directory}", &engine_libs_str)
                  .replace("${classpath_separator}", sep);
                for jar_path in expanded.split(sep) {
                  if let Some(fname) = PathBuf::from(jar_path).file_name() {
                    module_path_jars.insert(fname.to_string_lossy().to_string());
                  }
                }
                capture_next = false;
              }
              if s == "-p" {
                capture_next = true;
              }
            }
          }
        }
      }

      if let Some(args) = &forge_json.arguments {
        if let Some(jvm_args) = &args.jvm {
          for arg in jvm_args {
            if let Some(s) = arg.as_str() {
              let expanded = s
                .replace("${library_directory}", &engine_libs_str)
                .replace("${classpath_separator}", sep)
                .replace("${version_name}", &forge_version_name);
              cmd.arg(expanded);
            }
          }
        }
      }

      let mut exclude = module_path_jars;
      exclude.insert(format!("{}.jar", version));
      exclude.insert(format!("{}-client-extra.jar", version));

      for dir in &[&cache_libs, &engine_libs] {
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
            if fname.contains("ForgeAutoRenamingTool") || fname.contains("installertools") {
              exclude.insert(fname.clone());
            }
            if fname.starts_with("client-")
              && (fname.contains("-extra") || fname.contains("-slim") || fname.contains("-srg"))
            {
              exclude.insert(fname);
            }
          }
        }
      }

      for entry in WalkDir::new(&engine_libs)
        .into_iter()
        .filter_map(Result::ok)
      {
        let path = entry.path();
        if path.extension().map(|e| e == "jar").unwrap_or(false) {
          let fname = path
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_default();
          if fname.starts_with("guava-") && (fname.contains("-jre") || fname.contains("-android")) {
            let ver_str = fname
              .replace("guava-", "")
              .replace("-jre.jar", "")
              .replace("-android.jar", "");
            if let Ok(major) = ver_str.split('.').next().unwrap_or("0").parse::<u32>() {
              if major < 30 {
                exclude.insert(fname);
              }
            }
          }
        }
      }

      let classpath = build_classpath_no_jar(&[&cache_libs, &engine_libs], &exclude);
      let argfile_content = format!("-cp\n{}\n{}", classpath, &forge_json.main_class);
      let argfile_path = instance_dir.join(format!("forge_launch_{}.txt", instance_id));
      fs::write(&argfile_path, &argfile_content)
        .map_err(|e| format!("No se pudo escribir argfile: {}", e))?;
      cmd.arg(format!("@{}", argfile_path.display()));
    } else {
      if let Some(args) = &forge_json.arguments {
        if let Some(jvm_args) = &args.jvm {
          for arg in jvm_args {
            if let Some(s) = arg.as_str() {
              if s.starts_with("-D") {
                cmd.arg(s);
              }
            }
          }
        }
      }

      cmd.arg(format!("-DlibraryDirectory={}", engine_libs_str));

      let mut exclude: HashSet<String> = HashSet::new();
      exclude.insert(format!("{}.jar", version));
      exclude.insert(format!("{}-client-extra.jar", version));

      for dir in &[&cache_libs, &engine_libs] {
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
            if fname.contains("ForgeAutoRenamingTool") || fname.contains("installertools") {
              exclude.insert(fname.clone());
            }
            if fname.starts_with("client-")
              && (fname.contains("-extra") || fname.contains("-slim") || fname.contains("-srg"))
            {
              exclude.insert(fname.clone());
            }
            if fname.starts_with("jopt-simple-") {
              exclude.insert(fname);
            }
          }
        }
      }

      let classpath = build_classpath_no_jar(&[&cache_libs, &engine_libs], &exclude);
      let argfile_content = format!("-cp\n{}\n{}", classpath, &forge_json.main_class);
      let argfile_path = instance_dir.join(format!("forge_launch_{}.txt", instance_id));
      fs::write(&argfile_path, &argfile_content)
        .map_err(|e| format!("No se pudo escribir argfile: {}", e))?;
      cmd.arg(format!("@{}", argfile_path.display()));
    }

    cmd.args([
      "--gameDir",
      instance_dir.to_str().unwrap(),
      "--assetsDir",
      cache_assets.to_str().unwrap(),
      "--assetIndex",
      &parsed.asset_index.id,
      "--username",
      &username,
      "--uuid",
      &effective_uuid,
      "--accessToken",
      &effective_token,
      "--userType",
      user_type,
      "--version",
      &forge_version_name,
      "--width",
      &width,
      "--height",
      &height,
    ]);

    if let Some(args) = &forge_json.arguments {
      if let Some(game_args) = &args.game {
        for arg in game_args {
          if let Some(s) = arg.as_str() {
            cmd.arg(s);
          }
        }
      }
    }
  } else if loader == "fabric" {
    // launch fabric loader
    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut cp_parts: Vec<String> = vec![jar.to_string_lossy().to_string()];

    for dir in &[&cache_libs] {
      if !dir.exists() {
        continue;
      }
      for entry in WalkDir::new(dir).into_iter().filter_map(Result::ok) {
        let path = entry.path();
        if path.extension().map(|e| e == "jar").unwrap_or(false) {
          cp_parts.push(path.to_string_lossy().to_string());
        }
      }
    }

    for lib_path in &fabric_libs {
      if lib_path.exists() {
        cp_parts.push(lib_path.to_string_lossy().to_string());
      }
    }

    if engine_libs.exists() {
      for entry in WalkDir::new(&engine_libs)
        .into_iter()
        .filter_map(Result::ok)
      {
        let path = entry.path();
        if path.extension().map(|e| e == "jar").unwrap_or(false) {
          let path_str = path.to_string_lossy().to_string();
          if !cp_parts.contains(&path_str) {
            cp_parts.push(path_str);
          }
        }
      }
    }

    let classpath = cp_parts.join(sep);

    let main_class = if fabric_main_class.is_empty() {
      "net.fabricmc.loader.impl.launch.knot.KnotClient"
    } else {
      &fabric_main_class
    };

    cmd.args([
      "-cp",
      &classpath,
      main_class,
      "--gameDir",
      instance_dir.to_str().unwrap(),
      "--assetsDir",
      cache_assets.to_str().unwrap(),
      "--assetIndex",
      &parsed.asset_index.id,
      "--username",
      &username,
      "--uuid",
      &effective_uuid,
      "--accessToken",
      &effective_token,
      "--userType",
      user_type,
      "--version",
      &version,
      "--width",
      &width,
      "--height",
      &height,
    ]);
  } else {
    // launch vanilla
    let classpath = build_classpath_exclude(&[&cache_libs], &jar, &HashSet::new());
    cmd.args([
      "-cp",
      &classpath,
      "net.minecraft.client.main.Main",
      "--gameDir",
      instance_dir.to_str().unwrap(),
      "--assetsDir",
      cache_assets.to_str().unwrap(),
      "--assetIndex",
      &parsed.asset_index.id,
      "--username",
      &username,
      "--uuid",
      &effective_uuid,
      "--accessToken",
      &effective_token,
      "--userType",
      user_type,
      "--version",
      &version,
      "--width",
      &width,
      "--height",
      &height,
    ]);
  }

  if fullscreen {
    cmd.arg("--fullscreen");
  }

  cmd
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::null())
    .stderr(std::process::Stdio::null());

  ilog!(&app, &log_id, "Lanzando Minecraft...");

  #[cfg(windows)]
  cmd.creation_flags(0x08000000);
  let mut child = cmd
    .spawn()
    .map_err(|e| format!("Error lanzando Minecraft: {}", e))?;

  let app_clone = app.clone();
  std::thread::spawn(move || {
    let _ = child.wait();
    app_clone.emit("minecraft-closed", instance_id.clone()).ok();
  });

  Ok(())
}

#[command]
pub async fn install_instance_files(
  app: AppHandle,
  instance_id: String,
  instance_code: Option<String>,
  ignored_paths: Option<Vec<String>>,
  state: State<'_, AppState>,
) -> Result<(), String> {
  let instance = {
    let mut manager = state.instances.lock().unwrap();
    manager.get_instance(&instance_id).unwrap()
  };

  let log_id = format!("{}-{}", instance.id, &instance.slug);

  let instance_dir = instance.path.clone();
  fs::create_dir_all(&instance_dir).ok();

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

  let files: Vec<Value> = client
    .get(&url)
    .send()
    .await
    .map_err(|e| format!("Error fetching files: {}", e))?
    .json()
    .await
    .map_err(|e| format!("Error parsing files JSON: {}", e))?;

  ilog!(&app, &log_id, "Total archivos remotos: {}", files.len());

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

  // snapshot local manifest for comparison
  let local_snapshot: FilesManifest = {
    let m = local_files_manifest.lock().unwrap();
    m.clone()
  };

  for (path, remote_entry) in &remote_map {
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
    &app,
    &log_id,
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
          ilog!(&app, &log_id, "Deleted obsolete file: {}", path);
          let mut m = local_files_manifest.lock().unwrap();
          m.remove(path);
        }
        Err(e) => {
          ilog_err!(&app, &log_id, "Error deleting {}: {}", path, e);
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
  let log_id_task = log_id.clone();
  let count_arc = Arc::new(count);
  let count_for_tasks = count_arc.clone();
  let instance_id_task = instance_id.clone();

  stream::iter(to_download)
    .for_each_concurrent(256, move |entry| {
      let client = client_task.clone();
      let instance_dir = instance_dir_task.clone();
      let app = app_task.clone();
      let log_id = log_id_task.clone();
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
          ilog_err!(&app, &log_id, "No download URL for {}", path);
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
                          ilog!(&app, &log_id, "Downloaded and verified {}", path);
                        } else {
                          ilog_err!(
                            &app,
                            &log_id,
                            "Verification failed for {} (attempt {})",
                            path,
                            attempts
                          );
                          let _ = fs::remove_file(&local_path);
                        }
                      }
                      Err(e) => {
                        ilog_err!(&app, &log_id, "Hash compute error {}: {}", path, e);
                        let _ = fs::remove_file(&local_path);
                      }
                    }
                  } else {
                    ilog_err!(
                      &app,
                      &log_id,
                      "Error writing file {} (attempt {})",
                      path,
                      attempts
                    );
                  }
                }
                Err(e) => ilog_err!(&app, &log_id, "Error bytes {}: {}", path, e),
              }
            }
            Err(e) => ilog_err!(
              &app,
              &log_id,
              "Error downloading {}: {} (attempt {})",
              path,
              e,
              attempts
            ),
          }
        }

        if !success {
          ilog_err!(
            &app,
            &log_id,
            "Failed to download/verify {} after attempts",
            path
          );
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
                java_version: Some("".to_string()),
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
            Err(e) => ilog_err!(&app, &log_id, "Error bytes overrides.zip: {}", e),
          },
          Err(e) => ilog_err!(&app, &log_id, "Error descargando overrides.zip: {}", e),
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
            java_version: Some("".to_string()),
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
              java_version: Some("".to_string()),
            }),
          },
        )
        .ok();

      ilog!(&app, &log_id, "Extrayendo overrides.zip (diferencial)...");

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
                        java_version: Some("".to_string()),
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
                    ilog_err!(
                      &app,
                      &log_id,
                      "Error leyendo entry {} en overrides.zip",
                      name
                    );
                    continue;
                  }

                  let size = data.len() as u64;
                  let s1 = hex::encode(sha1::Sha1::from(&data).digest().bytes());
                  let s512 = hex::encode(sha2::Sha512::digest(&data));

                  // compare with local overrides manifest
                  let is_same = if let Some(local_entry) = local_overrides_manifest.get(&name) {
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
                    ilog_err!(&app, &log_id, "Error escribiendo override {}", name);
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

              ilog!(&app, &log_id, "overrides.zip procesado diferencialmente");
              fs::remove_file(&local_path).ok();
            }
            Err(e) => ilog_err!(&app, &log_id, "Error abriendo overrides.zip: {}", e),
          }
        }
        Err(e) => ilog_err!(&app, &log_id, "Error leyendo overrides.zip: {}", e),
      }
    }
  }

  // Persist final manifest state
  {
    let m = local_files_manifest.lock().unwrap();
    save_manifest(&instance_dir, "files_manifest.json", &m);
  }

  ilog!(
    &app,
    &log_id,
    "Instalacion completa: {}/{} archivos",
    total,
    total
  );

  app.emit("instance-done", instance_id).ok();

  Ok(())
}

#[command]
pub async fn install_instance_full(
  app: AppHandle,
  instance_id: String,
  instance_code: Option<String>,
  ignored_paths: Option<Vec<String>>,
  state: State<'_, AppState>,
) -> Result<(), String> {
  // install remote files
  install_instance_files(
    app.clone(),
    instance_id.clone(),
    instance_code.clone(),
    ignored_paths.clone(),
    state.clone(),
  )
  .await?;

  // install minecraft and loaders
  install_engine(app.clone(), instance_id.clone(), state.clone()).await?;

  Ok(())
}

#[command]
pub fn create_instance(
  id: String,
  slug: String,
  title: String,
  minecraft_version: String,
  loader_type: Option<String>,
  loader_build: Option<String>,
  icon: Option<String>,
  landscape: Option<String>,
  state: State<'_, AppState>,
) -> Instance {
  let mut manager = state.instances.lock().unwrap();
  let instance = manager.create_instance(
    id,
    slug,
    title,
    minecraft_version,
    loader_type,
    loader_build,
    icon,
    landscape,
  );
  instance
}

#[command]
pub fn list_instances(state: State<'_, AppState>) -> Vec<Instance> {
  let manager = state.instances.lock().unwrap();
  manager.instances.values().cloned().collect()
}

fn instance_dir(id: &str) -> PathBuf {
  get_instances_dir().join(id)
}

#[command]
pub fn uninstall_instance(id: String, state: State<'_, AppState>) -> Result<(), String> {
  let dir = instance_dir(&id);
  if dir.exists() {
    fs::remove_dir_all(&dir).map_err(|e| format!("Error borrando carpeta de instancia: {}", e))?;
  }

  {
    let mut manager = state.instances.lock().unwrap();
    manager.remove_instance(&id);
  }
  Ok(())
}

#[command]
pub fn open_instance_folder(id: String) -> Result<(), String> {
  let dir = instance_dir(&id);
  if !dir.exists() {
    return Err(format!("Carpeta no encontrada: {}", dir.display()));
  }
  open::that(&dir).map_err(|e| e.to_string())
}

#[command]
pub fn rebuild_instance_manifests(
  app: AppHandle,
  instance_id: String,
  state: State<'_, AppState>,
) -> Result<(), String> {
  let instance = {
    let mut manager = state.instances.lock().unwrap();
    manager.get_instance(&instance_id)?
  };

  let log_id = format!("rebuild-{}", instance.id);
  let instance_dir = instance.path.clone();
  if !instance_dir.exists() {
    return Err(format!(
      "Instance dir not found: {}",
      instance_dir.display()
    ));
  }

  ilog!(
    &app,
    &log_id,
    "Rebuilding manifests for instance {}",
    instance_id
  );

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
            ilog_err!(&app, &log_id, "Error hashing {}: {}", path.display(), e);
          }
        }
      }
      Err(_) => continue,
    }
  }

  save_manifest(&instance_dir, "files_manifest.json", &files_manifest);

  // Do not create an empty overrides_manifest.json when no overrides.zip exists.

  ilog!(
    &app,
    &log_id,
    "Rebuild complete: {} entries",
    files_manifest.len()
  );
  Ok(())
}
