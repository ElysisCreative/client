use std::sync::Mutex;
use tokio::sync::Semaphore;

use crate::core::instance_manager::InstanceManager;

pub struct AppState {
  pub instances: Mutex<InstanceManager>,
  // Semaphore used as a queue to ensure only one install_engine runs at a time.
  pub install_semaphore: Semaphore,
}

impl AppState {
  pub fn new() -> Self {
    Self {
      instances: Mutex::new(InstanceManager::load_or_default()),
      install_semaphore: Semaphore::new(1),
    }
  }
}
