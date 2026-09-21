use chrono::Utc;
use elysis_client::get_instances_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

#[derive(Clone, Serialize, Deserialize)]
pub struct InstalledInstance {
  pub id: String,
  pub slug: String,
  pub title: String,
  pub minecraft_version: String,
  pub loader_type: Option<String>,
  pub loader_build: Option<String>,
  pub icon: Option<String>,
  pub landscape: Option<String>,
  pub path: PathBuf,
  // Per-instance config. When `Some`, overrides the global `game_default` at launch.
  // `java_version` and `sugested_ram` are provider-defined and refreshed from remote;
  // the rest are user overrides. `#[serde(default)]` keeps old instances.json loadable.
  #[serde(default)]
  pub java_version: Option<String>,
  #[serde(default)]
  pub sugested_ram: Option<u32>, // MB, provider-defined
  #[serde(default)]
  pub width: Option<u32>,
  #[serde(default)]
  pub height: Option<u32>,
  #[serde(default)]
  pub fullscreen: Option<bool>,
  #[serde(default)]
  pub memory_min: Option<String>,
  #[serde(default)]
  pub memory_max: Option<String>,
  // RFC 3339 timestamps. `created_at` is set once at creation; `last_played` is
  // updated each launch. `#[serde(default)]` keeps old instances.json loadable.
  #[serde(default)]
  pub created_at: Option<String>,
  #[serde(default)]
  pub last_played: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct InstanceManager {
  pub instances: HashMap<String, InstalledInstance>,
}

impl InstanceManager {
  fn get_path() -> PathBuf {
    let dir = get_instances_dir();
    fs::create_dir_all(&dir).unwrap();
    dir.join("instances.json")
  }

  pub fn load_or_default() -> Self {
    let path = Self::get_path();
    if let Ok(data) = fs::read_to_string(&path) {
      let instances: HashMap<String, InstalledInstance> =
        serde_json::from_str(&data).unwrap_or_default();
      Self { instances }
    } else {
      Self {
        instances: HashMap::new(),
      }
    }
  }

  pub fn save(&self) {
    let path = Self::get_path();
    let json = serde_json::to_string_pretty(&self.instances).unwrap();
    fs::write(path, json).unwrap();
  }

  pub fn create_instance(
    &mut self,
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
    memory_max: Option<String>,
  ) -> InstalledInstance {
    if let Some(existing) = self.instances.get_mut(&id) {
      existing.minecraft_version = minecraft_version;
      existing.loader_type = loader_type;
      existing.loader_build = loader_build;
      existing.icon = icon;
      existing.landscape = landscape;
      // Provider-defined fields are refreshed from remote; user overrides
      // (width/height/fullscreen/memory_*) are preserved.
      existing.java_version = java_version;
      existing.sugested_ram = sugested_ram;

      let updated = existing.clone();
      self.save();
      return updated;
    }

    let instances_path = get_instances_dir();
    let folder_name = slug.to_string();
    let path = instances_path.join(&folder_name);
    fs::create_dir_all(&path).unwrap();

    let instance = InstalledInstance {
      id,
      slug,
      title,
      minecraft_version,
      loader_type,
      loader_build,
      icon,
      landscape,
      path,
      java_version,
      sugested_ram,
      width: None,
      height: None,
      fullscreen: None,
      memory_min: None,
      memory_max,
      created_at: Some(Utc::now().to_rfc3339()),
      last_played: None,
    };
    self.instances.insert(instance.id.clone(), instance.clone());
    self.save();
    instance
  }

  pub fn get_instance(&mut self, instance_id: &str) -> Result<InstalledInstance, String> {
    self.instances.get(instance_id).cloned().ok_or_else(|| {
      format!(
        "Instancia '{}' no encontrada. Disponibles: [{}]",
        instance_id,
        self
          .instances
          .keys()
          .map(|id| format!("'{}'", id))
          .collect::<Vec<_>>()
          .join(", ")
      )
    })
  }

  pub fn update_instance_settings(
    &mut self,
    instance_id: &str,
    width: u32,
    height: u32,
    fullscreen: bool,
    memory_min_mb: u32,
    memory_max_mb: u32,
  ) -> Result<InstalledInstance, String> {
    let instance = self
      .instances
      .get_mut(instance_id)
      .ok_or_else(|| format!("Instancia '{}' no encontrada", instance_id))?;

    instance.width = Some(width);
    instance.height = Some(height);
    instance.fullscreen = Some(fullscreen);
    instance.memory_min = Some(format!("{}M", memory_min_mb));
    instance.memory_max = Some(format!("{}M", memory_max_mb));

    let updated = instance.clone();
    self.save();
    Ok(updated)
  }

  pub fn remove_instance(&mut self, id: &str) {
    if self.instances.remove(id).is_some() {
      self.save();
    }
  }
}
