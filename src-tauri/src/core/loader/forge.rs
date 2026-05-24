use serde_json::Value;
use std::{fs, path::PathBuf, process::Command};
use tauri::AppHandle;
use tauri::Emitter;
use crysis_client::{ProgressPayload, ProgressMethod, ProgressData};

use crate::core::utils::{copy_dir_all, download};
use crate::ilog;

pub async fn install_forge(
  mc_version: &str,
  build: Option<&str>,
  base: &PathBuf,
  java: &PathBuf,
  app: &AppHandle,
  log_id: &str,
  instance_id: &str,
) -> Result<(), String> {
  let promos_url = "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";

  let promos: Value = reqwest::get(promos_url)
    .await
    .map_err(|e| e.to_string())?
    .json()
    .await
    .map_err(|e| e.to_string())?;

  let forge_ver = if let Some(b) = build {
    b
  } else {
    promos["promos"]
      .as_object()
      .and_then(|p| {
        p.get(&format!("{}-recommended", mc_version))
          .or_else(|| p.get(&format!("{}-latest", mc_version)))
      })
      .and_then(|v| v.as_str())
      .ok_or_else(|| format!("No hay version de Forge para {}", mc_version))?
  };

  let full_version = format!("{}-{}", mc_version, forge_ver);
  ilog!(app, log_id, "Instalando Forge {}", full_version);

  let forge_work_dir = base.join(format!("forge_installer_{}", mc_version));

  if forge_work_dir.exists() {
    let _ = fs::remove_dir_all(&forge_work_dir);
  }
  fs::create_dir_all(&forge_work_dir)
    .map_err(|e| format!("No se pudo crear forge_installer dir: {}", e))?;

  let installer_path = forge_work_dir.join(format!("forge-{}-installer.jar", full_version));

  if !installer_path.exists() {
    let url = format!(
      "https://maven.minecraftforge.net/net/minecraftforge/forge/{}/forge-{}-installer.jar",
      full_version, full_version
    );
    ilog!(app, log_id, "Descargando Forge installer...");
    
    app.emit("minecraft-progress", ProgressPayload {
      values: [1, 2],
      method: ProgressMethod::Download,
      indeterminate: false,
      data: Some(ProgressData {
        instance_id: Some(instance_id.to_string()),
        mc_version: Some(mc_version.to_string()),
        java_version: None,
      }),
    }).ok();

    download(&url, &installer_path).await?;
  }

  let launcher_profiles = forge_work_dir.join("launcher_profiles.json");
  if !launcher_profiles.exists() {
    fs::write(
      &launcher_profiles,
      r#"{
            "profiles": {},
            "selectedProfile": null,
            "clientToken": "modstack",
            "authenticationDatabase": {}
        }"#,
    )
    .map_err(|e| format!("No se pudo crear launcher_profiles.json: {}", e))?;
  }

  let java_exe = if cfg!(windows) {
    java
      .parent()
      .ok_or("No se pudo obtener bin dir de java")?
      .join("javaw.exe")
  } else {
    java.clone()
  };

  let java_home = java_exe
    .parent()
    .and_then(|p| p.parent())
    .ok_or("No se pudo determinar JAVA_HOME")?;

  let output = {
    let mut c = Command::new(&java_exe);
    c.current_dir(&forge_work_dir)
      .arg(format!("-Djava.home={}", java_home.display()))
      .arg("-Djava.net.preferIPv4Stack=true")
      .arg("-Djava.awt.headless=true")
      .arg("-jar")
      .arg(&installer_path)
      .arg("--installClient")
      .arg(&forge_work_dir)
      .stdin(std::process::Stdio::null())
      .stdout(std::process::Stdio::piped())
      .stderr(std::process::Stdio::piped())
      .env("_JAVA_OPTIONS", "-Djava.awt.headless=true");
    #[cfg(windows)]
    c.creation_flags(0x08000000);
    
    app.emit("minecraft-progress", ProgressPayload {
      values: [1, 2],
      method: ProgressMethod::Download,
      indeterminate: true,
      data: Some(ProgressData {
        instance_id: Some(instance_id.to_string()),
        mc_version: Some(mc_version.to_string()),
        java_version: None,
      }),
    }).ok();

    c.output()
      .map_err(|e| format!("No se pudo ejecutar Forge installer: {}", e))?
  };

  let stdout = String::from_utf8_lossy(&output.stdout);
  let stderr = String::from_utf8_lossy(&output.stderr);

  ilog!(
    app,
    log_id,
    "--- Forge exit: {:?} ---",
    output.status.code()
  );

  if !output.status.success() {
    return Err(format!(
      "Forge {} fallo (exit {:?})\nstdout: {}\nstderr: {}",
      full_version,
      output.status.code(),
      stdout,
      stderr
    ));
  }

  let forge_versions_src = forge_work_dir.join("versions");
  let forge_libs_src = forge_work_dir.join("libraries");
  let engine_libs_temp = base.join("libraries").join("forge_shared");

  if forge_versions_src.exists() {
    copy_dir_all(&forge_versions_src, &base.join("versions"))
      .map_err(|e| format!("Error moviendo versions de Forge: {}", e))?;
  }

  if forge_libs_src.exists() {
    copy_dir_all(&forge_libs_src, &engine_libs_temp)
      .map_err(|e| format!("Error moviendo libraries de Forge: {}", e))?;
  }

  let _ = fs::remove_dir_all(&forge_work_dir);

  app.emit("minecraft-progress", ProgressPayload {
    values: [2, 2],
    method: ProgressMethod::Download,
    indeterminate: false,
    data: Some(ProgressData {
      instance_id: Some(instance_id.to_string()),
      mc_version: Some(mc_version.to_string()),
      java_version: None,
    }),
  }).ok();

  ilog!(
    app,
    log_id,
    "Forge {} instalado correctamente",
    full_version
  );
  Ok(())
}
