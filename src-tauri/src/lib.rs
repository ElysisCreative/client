use serde::Serialize;
use std::path::PathBuf;

/// Directorio fijo del launcher: aloja `config.json`, skins, y cualquier dato
/// interno. NO se lee de `config.json` porque su valor se usa justamente para
/// localizar el config — sería circular.
pub fn get_app_dir() -> PathBuf {
  dirs::data_dir().unwrap().join("ElysisClient")
}

/// Lee un valor de la sección `app` de `config.json` desde disco. Se usa un
/// helper aparte (en lugar del `get_config` de `commands/config.rs`) para
/// evitar dependencias circulares y para poder llamarlo en momentos en los
/// que el config aún no está cargado en memoria.
fn read_app_config_value(key: &str) -> Option<String> {
  let config_path = get_app_dir().join("config.json");
  std::fs::read_to_string(&config_path)
    .ok()
    .and_then(|data| serde_json::from_str::<serde_json::Value>(&data).ok())
    .and_then(|cfg| {
      cfg
        .get("app")
        .and_then(|a| a.get(key))
        .and_then(|v| v.as_str().map(String::from))
    })
    .filter(|s| !s.trim().is_empty())
}

/// Directorio base donde se instala Minecraft y se guardan las instancias.
/// Configurable desde Ajustes mediante `app.installation_directory`. Si el
/// config no existe o el valor está vacío, cae a `<get_app_dir>/meta`.
pub fn get_meta_dir() -> PathBuf {
  read_app_config_value("installation_directory")
    .map(PathBuf::from)
    .unwrap_or_else(|| get_app_dir().join("meta"))
}

pub fn get_instances_dir() -> PathBuf {
  get_meta_dir().join("instances")
}

#[derive(Serialize, Clone)]
pub struct ProgressPayload {
  pub values: [usize; 2],
  pub method: ProgressMethod,
  pub indeterminate: bool,
  pub data: Option<ProgressData>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "lowercase")]
pub enum ProgressMethod {
  Download,
  Extract,
  Check,
  Patch,
}

#[derive(Serialize, Clone)]
pub struct DownloadSpeedPayload {
  pub bps: f64,
  #[serde(rename = "instanceId")]
  pub instance_id: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct InstanceLogPayload {
  #[serde(rename = "instanceId")]
  pub instance_id: String,
  #[serde(rename = "type")]
  pub log_type: String,
  pub content: String,
}

#[derive(Serialize, Clone)]
pub struct ProgressData {
  #[serde(rename = "instanceId")]
  pub instance_id: Option<String>,
  #[serde(rename = "mcVersion")]
  pub mc_version: Option<String>,
  pub kind: Option<String>,
}
