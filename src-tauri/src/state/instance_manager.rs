use crysis_client::get_instances_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

#[derive(Clone, Serialize, Deserialize)]
pub struct Instance {
  pub id: String,
  pub slug: String,
  pub title: String,
  pub minecraft_version: String,
  pub loader_type: Option<String>,
  pub loader_build: Option<String>,
  pub icon: Option<String>,
  pub landscape: Option<String>,
  pub path: PathBuf,
}

#[derive(Serialize, Deserialize)]
pub struct InstanceManager {
  pub instances: HashMap<String, Instance>,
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
      let instances: HashMap<String, Instance> = serde_json::from_str(&data).unwrap_or_default();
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
  ) -> Instance {
    if let Some(existing) = self.instances.get_mut(&id) {
      existing.minecraft_version = minecraft_version;
      existing.loader_type = loader_type;
      existing.loader_build = loader_build;
      existing.icon = icon;
      existing.landscape = landscape;

      let updated = existing.clone();
      self.save();
      return updated;
    }

    let instances_path = get_instances_dir();
    let folder_name = slug.to_string();
    let path = instances_path.join(&folder_name);
    fs::create_dir_all(&path).unwrap();

    let instance = Instance {
      id,
      slug,
      title,
      minecraft_version,
      loader_type,
      loader_build,
      icon,
      landscape,
      path,
    };
    self.instances.insert(instance.id.clone(), instance.clone());
    self.save();
    instance
  }

  pub fn get_instance(&mut self, instance_id: &str) -> Result<Instance, String> {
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

  pub fn remove_instance(&mut self, id: &str) {
    if self.instances.remove(id).is_some() {
      self.save();
    }
  }
}
