use serde::Serialize;
use std::path::PathBuf;

pub fn get_app_dir() -> PathBuf {
  dirs::data_dir().unwrap().join("CrysisClient")
}

pub fn get_meta_dir() -> PathBuf {
  get_app_dir().join("meta")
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
