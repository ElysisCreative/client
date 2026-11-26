use chrono::Utc;
use elysis_client::get_instances_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

#[derive(Clone, Serialize, Deserialize)]
pub struct InstalledInstance {
  pub id: String,
  /// HostMyLauncher launcher (provider) the instance belongs to. `None` for
  /// entries saved before the provider bridge; the next install fills it in.
  #[serde(default)]
  pub launcher_id: Option<String>,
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
  /// Seconds with the game open, summed over every session since this field
  /// exists (older sessions weren't measured). Added when the game closes.
  #[serde(default)]
  pub play_time_secs: u64,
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
    memory_max: Option<String>,
  ) -> Result<InstalledInstance, String> {
    // The ID becomes the folder name (and both go into provider API paths):
    // refuse anything that could leave instances/.
    if !safe_folder_name(&launcher_id) || !safe_folder_name(&id) {
      return Err("Identificador de instancia inválido".into());
    }
    if let Some(existing) = self.instances.get_mut(&id) {
      existing.launcher_id = Some(launcher_id);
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
      return Ok(updated);
    }

    // One folder per instance, by ID: slugs can collide, HostMyLauncher IDs
    // can't (not even across providers). Installs made before this keep their
    // `<launcher>/<id>` folder: the path is stored whole in instances.json.
    let path = get_instances_dir().join(&id);
    fs::create_dir_all(&path).map_err(|e| format!("No se pudo crear la carpeta: {}", e))?;

    let instance = InstalledInstance {
      launcher_id: Some(launcher_id),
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
      play_time_secs: 0,
    };
    self.instances.insert(instance.id.clone(), instance.clone());
    self.save();
    Ok(instance)
  }

  pub fn get_instance(&self, instance_id: &str) -> Result<InstalledInstance, String> {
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

  /// Adds a finished session to the instance's play time and saves it.
  pub fn add_play_time(&mut self, id: &str, secs: u64) -> Option<InstalledInstance> {
    let instance = self.instances.get_mut(id)?;
    instance.play_time_secs = instance.play_time_secs.saturating_add(secs);
    let updated = instance.clone();
    self.save();
    Some(updated)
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

/// ASCII letters, digits, `-`, `_` and `.`, excluding `.` and `..`.
fn safe_folder_name(value: &str) -> bool {
  !value.is_empty()
    && value != "."
    && value != ".."
    && value
      .chars()
      .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}
