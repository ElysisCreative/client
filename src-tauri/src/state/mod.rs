pub mod instance_manager;

use instance_manager::InstanceManager;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tokio::sync::oneshot;

pub struct AppState {
  pub instances: Mutex<InstanceManager>,
  /// Maps instance_id → kill-signal sender for the running Minecraft process.
  pub running: Arc<Mutex<HashMap<String, oneshot::Sender<()>>>>,
  /// Set to true when the user closes the window while instances are running.
  /// The process will exit once the last instance terminates.
  pub pending_exit: Arc<AtomicBool>,
}

impl AppState {
  pub fn new() -> Self {
    Self {
      instances: Mutex::new(InstanceManager::load_or_default()),
      running: Arc::new(Mutex::new(HashMap::new())),
      pending_exit: Arc::new(AtomicBool::new(false)),
    }
  }
}
