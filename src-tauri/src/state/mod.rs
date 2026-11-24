pub mod instance_manager;

use hostmylauncher_tauri::{Bridge, InstanceLocation, LocateError};
use instance_manager::InstanceManager;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tokio::sync::oneshot;

/// File name of the provider-file manifest inside each instance folder.
pub const PROVIDER_MANIFEST: &str = ".hostmylauncher-manifest.json";

pub struct AppState {
  pub instances: Arc<Mutex<InstanceManager>>,
  /// Maps instance_id → kill-signal sender for the running Minecraft process.
  pub running: Arc<Mutex<HashMap<String, oneshot::Sender<()>>>>,
  /// Instances the launcher is working on (launching, installing Minecraft,
  /// changing mods, uninstalling). Provider operations are refused meanwhile.
  pub reserved: Arc<Mutex<HashSet<String>>>,
  /// Set to true when the user closes the window while instances are running.
  /// The process will exit once the last instance terminates.
  pub pending_exit: Arc<AtomicBool>,
}

impl AppState {
  pub fn new() -> Self {
    Self {
      instances: Arc::new(Mutex::new(InstanceManager::load_or_default())),
      running: Arc::new(Mutex::new(HashMap::new())),
      reserved: Arc::new(Mutex::new(HashSet::new())),
      pending_exit: Arc::new(AtomicBool::new(false)),
    }
  }

  /// Tells the hostmylauncher bridge where an installation lives. It runs on
  /// every provider operation start, under the bridge's lock, so it only reads
  /// launcher state and never calls the bridge.
  pub fn locator(
    &self,
  ) -> impl Fn(&str, &str) -> Result<InstanceLocation, LocateError> + Send + Sync + 'static {
    let instances = self.instances.clone();
    let running = self.running.clone();
    let reserved = self.reserved.clone();
    move |launcher_id: &str, instance_id: &str| {
      let path = {
        let manager = instances.lock().unwrap();
        match manager.instances.get(instance_id) {
          Some(instance) if instance.launcher_id.as_deref() == Some(launcher_id) => {
            instance.path.clone()
          }
          _ => return Err(LocateError::NotInstalled),
        }
      };
      if running.lock().unwrap().contains_key(instance_id)
        || reserved.lock().unwrap().contains(instance_id)
      {
        return Err(LocateError::Busy);
      }
      Ok(InstanceLocation {
        manifest_path: path.join(PROVIDER_MANIFEST),
        destination: path,
      })
    }
  }

  /// Reserves an instance for launcher work. The reservation is recorded first
  /// (the locator then answers `Busy`) and the bridge is checked after, without
  /// holding any lock: either side always sees the other. Released on drop.
  pub fn reserve(&self, bridge: &Bridge, instance_id: &str) -> Result<Reservation, String> {
    let launcher_id = {
      let manager = self.instances.lock().unwrap();
      manager.get_instance(instance_id)?.launcher_id
    };
    if !self
      .reserved
      .lock()
      .unwrap()
      .insert(instance_id.to_string())
    {
      return Err("La instancia ya está en uso. Esperá a que termine.".into());
    }
    let reservation = Reservation {
      reserved: self.reserved.clone(),
      instance_id: instance_id.to_string(),
    };
    if launcher_id.is_some_and(|launcher| bridge.is_busy(&launcher, instance_id)) {
      return Err("La instancia se está descargando. Esperá a que termine.".into());
    }
    Ok(reservation)
  }

  /// Whether closing now would interrupt an installation.
  pub fn is_installing(&self, bridge: &Bridge) -> bool {
    bridge.has_active_operations() || !self.reserved.lock().unwrap().is_empty()
  }

  /// The main window must not be destroyed: files are being written
  /// (close is refused) or a game is running (the window only hides).
  pub fn keeps_window_open(&self, bridge: &Bridge) -> bool {
    self.is_installing(bridge) || !self.running.lock().unwrap().is_empty()
  }
}

pub struct Reservation {
  reserved: Arc<Mutex<HashSet<String>>>,
  instance_id: String,
}

impl Drop for Reservation {
  fn drop(&mut self) {
    self.reserved.lock().unwrap().remove(&self.instance_id);
  }
}
