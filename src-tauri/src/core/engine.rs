#![allow(dead_code)]

use crysis_client::{get_meta_dir, ProgressPayload, ProgressMethod, ProgressData};
use futures::stream::{self, StreamExt};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::{fs, path::PathBuf};
use tauri::Emitter;
use tauri::{command, AppHandle, State};

use crate::core::instance_manager::Instance;
use crate::core::java_runtime::ensure_java;
use crate::core::loader::{fabric::*, forge::*};
use crate::core::utils::{copy_dir_all, download};
use crate::ilog;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct VersionJson {
  pub downloads: Downloads,
  pub libraries: Vec<Library>,
  #[serde(rename = "assetIndex")]
  pub asset_index: AssetIndex,
  #[serde(rename = "javaVersion")]
  pub java_version: Option<JavaVersion>,
}
#[derive(Debug, Deserialize)]
pub struct JavaVersion {
  #[serde(rename = "majorVersion")]
  pub major_version: u32,
}
#[derive(Debug, Deserialize)]
pub struct AssetIndex {
  pub id: String,
  pub url: String,
}
#[derive(Debug, Deserialize)]
pub struct Downloads {
  pub client: DownloadFile,
}
#[derive(Debug, Deserialize)]
pub struct DownloadFile {
  pub url: String,
}
#[derive(Debug, Deserialize)]
pub struct Library {
  pub downloads: Option<LibDownloads>,
  pub rules: Option<Vec<Rule>>,
}
#[derive(Debug, Deserialize)]
pub struct Rule {
  pub action: String,
  pub os: Option<OsRule>,
}
#[derive(Debug, Deserialize)]
pub struct OsRule {
  pub name: Option<String>,
}
#[derive(Debug, Deserialize)]
pub struct LibDownloads {
  pub artifact: Option<Artifact>,
  pub classifiers: Option<HashMap<String, Artifact>>,
}
#[derive(Debug, Deserialize)]
pub struct Artifact {
  pub url: String,
  pub path: String,
}

#[command]
pub async fn install_engine(
  app: AppHandle,
  instance_id: String,
  state: State<'_, AppState>,
) -> Result<
  (
    Instance,
    String,
    String,
    PathBuf,
    PathBuf,
    PathBuf,
    PathBuf,
    PathBuf,
    PathBuf,
    PathBuf,
    PathBuf,
    Vec<PathBuf>,
    String,
    VersionJson,
  ),
  String,
> {
  let instance = {
    let mut manager = state.instances.lock().unwrap();
    manager.get_instance(&instance_id).unwrap()
  };

  let mc_version = instance.minecraft_version.clone();
  let loader_type = instance.loader_type.as_deref().unwrap_or("").to_lowercase();
  let loader_build = instance.loader_build.as_deref();

  let log_id = format!("{}-{}", mc_version, loader_type);

  // Acquire a permit from the semaphore, treating it as a queue so installs execute serially.
  if state.install_semaphore.available_permits() == 0 {
    ilog!(
      &app,
      &log_id,
      "Pending Minecraft version={} and loader={}",
      mc_version,
      loader_type
    );
    // Emit this minecraft-progress as pending/indeterminate
    app.emit("minecraft-progress", ProgressPayload {
      values: [0, 0],
      method: ProgressMethod::Download,
      indeterminate: true,
      data: Some(ProgressData {
        instance_id: Some(instance_id.clone()),
        mc_version: Some(mc_version.clone()),
        java_version: None,
      }),
    }).ok();
  }
  let _install_permit = state
    .install_semaphore
    .acquire()
    .await
    .map_err(|e| e.to_string())?;
  
  // continue after semaphore
  ilog!(
    &app,
    &log_id,
    "Installing Minecraft version={} and loader={}",
    mc_version,
    loader_type
  );

  let base = get_meta_dir();

  let instance_dir = instance.path.clone();
  fs::create_dir_all(&instance_dir).ok();

  let natives_dir = base.join("natives").join(&mc_version);
  fs::create_dir_all(&natives_dir).ok();

  let cache_dir = base.join("cache").join(&instance_id).join(&mc_version);
  let cache_libs = cache_dir.join("libraries");
  let cache_assets = cache_dir.join("assets");

  fs::create_dir_all(&cache_libs).ok();
  fs::create_dir_all(&cache_assets).ok();

  let version_dir = base.join("versions").join(&mc_version);
  let jar = version_dir.join(format!("{}.jar", mc_version));
  let json = version_dir.join(format!("{}.json", mc_version));

  fs::create_dir_all(&version_dir).ok();

  let parsed: VersionJson;

  // check minecraft
  if !jar.exists() || !json.exists() {
    ilog!(&app, &log_id, "Downloading Minecraft {}", mc_version);

    let manifest_url = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

    let manifest: Value = reqwest::get(manifest_url)
      .await
      .map_err(|e| e.to_string())?
      .json()
      .await
      .map_err(|e| e.to_string())?;

    let version_entry = manifest["versions"]
      .as_array()
      .unwrap()
      .iter()
      .find(|v| v["id"] == mc_version)
      .ok_or_else(|| format!("Version '{}' no encontrada en manifest", mc_version))?;

    let url = version_entry["url"].as_str().ok_or("URL invalida")?;

    let version_json: String = reqwest::get(url)
      .await
      .map_err(|e| e.to_string())?
      .text()
      .await
      .map_err(|e| e.to_string())?;

    fs::write(&json, &version_json).map_err(|e| e.to_string())?;
    parsed = serde_json::from_str(&version_json).map_err(|e| e.to_string())?;

    // download version jar
    download(&parsed.downloads.client.url, &jar).await?;
    ilog!(&app, &log_id, "Minecraft version {} downloaded", mc_version);


    // download libraries
    let libs_total = parsed.libraries.len();
    let libs_count = AtomicUsize::new(0);

    for lib in &parsed.libraries {
      if let Some(rules) = &lib.rules {
        let mut allow = false;
        for r in rules {
          if r.action == "allow" {
            allow = true;
          }
        }
        if !allow {
          continue;
        }
      }
      if let Some(d) = &lib.downloads {
        if let Some(a) = &d.artifact {
          let lib_path = cache_libs.join(&a.path);
          download(&a.url, &lib_path).await?;
        }
      }
      let c = libs_count.fetch_add(1, Ordering::Relaxed) + 1;
      app.emit("minecraft-progress", ProgressPayload {
        values: [c, libs_total],
        method: ProgressMethod::Download,
        indeterminate: false,
        data: Some(ProgressData {
          instance_id: Some(instance_id.clone()),
          mc_version: Some(mc_version.clone()),
          java_version: None,
        }),
      }).ok();
    }
  } else {
    ilog!(&app, &log_id, "Minecraft {} already downloaded", mc_version);
    let data = fs::read_to_string(&json).map_err(|e| e.to_string())?;
    parsed = serde_json::from_str(&data).map_err(|e| e.to_string())?;
  }

  // download assets
  let indexes_dir = cache_assets.join("indexes");
  let objects_dir = cache_assets.join("objects");
  let virtual_dir = cache_assets.join("virtual").join(&parsed.asset_index.id);

  fs::create_dir_all(&indexes_dir).ok();
  fs::create_dir_all(&objects_dir).ok();
  fs::create_dir_all(&virtual_dir).ok();

  let index_path = indexes_dir.join(format!("{}.json", parsed.asset_index.id));

  let index_data = if !index_path.exists() {
    let data = reqwest::get(&parsed.asset_index.url)
      .await
      .map_err(|e| e.to_string())?
      .text()
      .await
      .map_err(|e| e.to_string())?;
    fs::write(&index_path, &data).map_err(|e| e.to_string())?;
    data
  } else {
    fs::read_to_string(&index_path).map_err(|e| e.to_string())?
  };

  let json_assets: Value = serde_json::from_str(&index_data).map_err(|e| e.to_string())?;
  let objects = json_assets["objects"]
    .as_object()
    .ok_or("Invalid asset index")?;
  let total = objects.len();
  let count = AtomicUsize::new(0);
  let client = reqwest::Client::new();

  stream::iter(objects)
    .for_each_concurrent(256, |(_, obj)| {
      let client = client.clone();
      let objects_dir = objects_dir.clone();
      let app = app.clone();
      let count = &count;
      let instance_id = instance_id.clone();
      let mc_version = mc_version.clone();

      async move {
        let hash = obj["hash"].as_str().unwrap();
        let subdir = &hash[0..2];
        let asset_path = objects_dir.join(subdir).join(hash);

        if !asset_path.exists() {
          let url = format!(
            "https://resources.download.minecraft.net/{}/{}",
            subdir, hash
          );
          if let Ok(resp) = client.get(&url).send().await {
            if let Ok(bytes) = resp.bytes().await {
              if let Some(parent) = asset_path.parent() {
                fs::create_dir_all(parent).ok();
              }
              fs::write(&asset_path, &bytes).ok();
            }
          }
        }

        let c = count.fetch_add(1, Ordering::Relaxed) + 1;
        app.emit("minecraft-progress", ProgressPayload {
          values: [c, total],
          method: ProgressMethod::Download,
          indeterminate: false,
          data: Some(ProgressData {
            instance_id: Some(instance_id.clone()),
            mc_version: Some(mc_version.clone()),
            java_version: None,
          }),
        }).ok();
        app.emit("asset-progress", format!("{}/{}", c, total)).ok();
      }
    })
    .await;
  ilog!(&app, &log_id, "Assets downloaded.");

  // check java
  let required_java = parsed
    .java_version
    .as_ref()
    .map(|j| j.major_version)
    .unwrap_or(17);

  ilog!(&app, &log_id, "Required Java version: {}", required_java);

  let runtime_base = base.join("runtime");
  let runtime_path = ensure_java(&runtime_base, required_java, &app, &log_id)
    .await
    .map_err(|e| e.to_string())?;
  let java = runtime_path
    .join("bin")
    .join(if cfg!(windows) { "javaw.exe" } else { "java" });

  let engine_libs = base.join("libraries").join(&instance_id).join(&mc_version);
  fs::create_dir_all(&engine_libs).ok();

  // check forge
  if loader_type == "forge" {
    let forge_already_installed = fs::read_dir(base.join("versions"))
      .map(|d| {
        d.flatten().any(|e| {
          let name = e.file_name().to_string_lossy().to_string();
          name.starts_with(&format!("{}-", mc_version)) && name.contains("forge")
        })
      })
      .unwrap_or(false);

    let forge_shared = base.join("libraries").join("forge_shared");

    if !forge_already_installed {
      ilog!(&app, &log_id, "Installing forge for {}...", mc_version);
      install_forge(&mc_version, loader_build, &base, &java, &app, &log_id, &instance_id).await?;
    } else {
      ilog!(&app, &log_id, "Forge already installed for {}", mc_version);
    }

    if forge_shared.exists() {
      copy_dir_all(&forge_shared, &engine_libs)
        .map_err(|e| format!("Error copying forge_shared to instance: {}", e))?;
    }
  }

  // check fabric
  let (fabric_main_class, fabric_libs) = if loader_type == "fabric" {
    ilog!(&app, &log_id, "Installing fabric and libraries...");
    install_fabric(&mc_version, loader_build, &engine_libs, &app, &log_id, &instance_id).await?
  } else {
    ilog!(&app, &log_id, "Fabric already installed.");
    (String::new(), vec![])
  };

  ilog!(&app, &log_id, "Minecraft ready!");
  app.emit("minecraft-done", ()).ok();

  Ok((
    instance,
    mc_version,
    loader_type,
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
  ))
}
