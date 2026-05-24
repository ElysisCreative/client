use crate::ilog;
use futures_util::StreamExt;
use std::fs::{self, File};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter};
use crysis_client::{ProgressPayload, ProgressMethod, ProgressData};

use flate2::read::GzDecoder;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

fn get_installed_java_version(runtime_path: &Path) -> u32 {
  let java_exe = runtime_path
    .join("bin")
    .join(if cfg!(windows) { "java.exe" } else { "java" });

  if !java_exe.exists() {
    return 0;
  }

  let mut cmd = Command::new(&java_exe);
  cmd.arg("-version");
  #[cfg(windows)]
  cmd.creation_flags(0x08000000);
  let output = cmd.output();

  let output = match output {
    Ok(o) => o,
    Err(_) => return 0,
  };

  let text =
    String::from_utf8_lossy(&output.stderr).to_string() + &String::from_utf8_lossy(&output.stdout);

  for line in text.lines() {
    if line.contains("version") {
      if let Some(start) = line.find('"') {
        let rest = &line[start + 1..];
        if let Some(end) = rest.find('"') {
          let ver_str = &rest[..end];
          let first = ver_str.split('.').next().unwrap_or("0");
          if first == "1" {
            let second = ver_str.split('.').nth(1).unwrap_or("0");
            return second.parse().unwrap_or(0);
          }
          return first.parse().unwrap_or(0);
        }
      }
    }
  }

  0
}

pub async fn ensure_java(
  runtime_base: &Path,
  java_version: u32,
  app: &AppHandle,
  log_id: &str,
) -> Result<PathBuf, Box<dyn std::error::Error>> {
  let runtime_path = runtime_base.join(format!("java{}", java_version));

  let installed = get_installed_java_version(&runtime_path);

  if installed >= java_version {
    ilog!(
      app,
      log_id,
      "Java {} already installed {:?}",
      java_version,
      runtime_path
    );
    return Ok(runtime_path);
  }

  fs::create_dir_all(&runtime_path)?;

  ilog!(app, log_id, "Downloading Java {}...", java_version);

  let url = if cfg!(windows) {
    format!(
      "https://api.adoptium.net/v3/binary/latest/{}/ga/windows/x64/jre/hotspot/normal/eclipse",
      java_version
    )
  } else if cfg!(target_os = "linux") {
    format!(
      "https://api.adoptium.net/v3/binary/latest/{}/ga/linux/x64/jre/hotspot/normal/eclipse",
      java_version
    )
  } else if cfg!(target_os = "macos") {
    format!(
      "https://api.adoptium.net/v3/binary/latest/{}/ga/mac/x64/jre/hotspot/normal/eclipse",
      java_version
    )
  } else {
    return Err("OS no soportado".into());
  };

  let response = reqwest::get(&url).await?;
  let total_size = response.content_length().unwrap_or(0);
  let mut stream = response.bytes_stream();
  let mut bytes: Vec<u8> = Vec::new();
  let mut downloaded = 0u64;
  let mut last_reported = -1i32;

  while let Some(chunk) = stream.next().await {
    let chunk = chunk?;
    downloaded += chunk.len() as u64;
    bytes.extend_from_slice(&chunk);
    if total_size > 0 {
      let progress = (downloaded as f64 / total_size as f64) * 100.0;
      let step = (progress as i32 / 5) * 5;
      if step > last_reported {
        last_reported = step;
        ilog!(app, log_id, "Downloading Java {}: {}%", java_version, step);
        
        app.emit("java-progress", ProgressPayload {
          values: [step as usize, 100],
          method: ProgressMethod::Download,
          indeterminate: false,
          data: Some(ProgressData {
            instance_id: None,
            mc_version: None,
            java_version: Some(java_version.to_string()),
          }),
        }).ok();
      }
    }
  }

  ilog!(app, log_id, "Extract Java {}...", java_version);
  extract_zip(app, &java_version, &bytes, &runtime_path)?;

  ilog!(app, log_id, "Finishing Java...");
  fix_java_folder(&runtime_path)?;

  ilog!(
    app,
    log_id,
    "Java {} is ready {:?}",
    java_version,
    runtime_path
  );
  app.emit("java-done", ()).ok();

  Ok(runtime_path)
}

fn extract_zip(app: &AppHandle, java_version: &u32, data: &[u8], output: &Path) -> Result<(), Box<dyn std::error::Error>> {
  // Detect archive format by magic bytes: ZIP (PK) or GZIP (0x1f 0x8b)
  if data.len() >= 2 && &data[0..2] == b"PK" {
    let reader = Cursor::new(data);
    let mut archive = zip::ZipArchive::new(reader)?;
    let total_files = archive.len();
    for i in 0..archive.len() {
      let mut file = archive.by_index(i)?;
      let outpath = output.join(file.name());
      if file.name().ends_with('/') {
        fs::create_dir_all(&outpath)?;
      } else {
        if let Some(p) = outpath.parent() {
          fs::create_dir_all(p)?;
        }
        let mut outfile = File::create(&outpath)?;
        std::io::copy(&mut file, &mut outfile)?;
      }
      app.emit("java-progress", ProgressPayload {
        values: [i + 1, total_files],
        method: ProgressMethod::Extract,
        indeterminate: false,
        data: Some(ProgressData {
          instance_id: None,
          mc_version: None,
          java_version: Some(java_version.to_string()),
        }),
      }).ok();
    }
    return Ok(());
  }

  // Check for gzip (tar.gz)
  if data.len() >= 2 && data[0] == 0x1f && data[1] == 0x8b {
    app.emit("java-progress", ProgressPayload {
      values: [0, 0],
      method: ProgressMethod::Extract,
      indeterminate: true,
      data: Some(ProgressData {
        instance_id: None,
        mc_version: None,
        java_version: Some(java_version.to_string()),
      }),
    }).ok();
    let cursor = Cursor::new(data);
    let decoder = GzDecoder::new(cursor);
    let mut archive = tar::Archive::new(decoder);
    archive.unpack(output)?;
    return Ok(());
  }

  Err("Formato de archivo desconocido: no es zip ni tar.gz".into())
}

fn fix_java_folder(runtime_path: &Path) -> Result<(), Box<dyn std::error::Error>> {
  let entries = fs::read_dir(runtime_path)?;
  for entry in entries {
    let entry = entry?;
    let path = entry.path();
    if path.is_dir() {
      let inner_bin = path.join("bin");
      if inner_bin.exists() {
        for inner in fs::read_dir(&path)? {
          let inner = inner?;
          let from = inner.path();
          let to = runtime_path.join(inner.file_name());
          fs::rename(from, to)?;
        }
        fs::remove_dir_all(path)?;
        break;
      }
    }
  }
  Ok(())
}
