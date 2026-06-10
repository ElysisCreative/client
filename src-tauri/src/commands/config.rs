#![allow(dead_code)]

use crysis_client::get_app_dir;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::{
  fs,
  path::PathBuf,
  sync::{Arc, Mutex},
};
use tauri::command;

type ConfigListener = Box<dyn Fn(Value) + Send + Sync>;

lazy_static::lazy_static! {
    static ref LISTENERS: Arc<Mutex<HashMap<String, Vec<ConfigListener>>>> = Arc::new(Mutex::new(HashMap::new()));
}

fn config_path() -> PathBuf {
  let dir = get_app_dir();
  fs::create_dir_all(&dir).ok();
  dir.join("config.json")
}

fn default_config() -> Value {
  json!({
      "game_default": {
          "width": 1280,
          "height": 720,
          "fullscreen": false,
          "memory_min": "512M",
          "memory_max": "2048M"
      },
      "app": {
          "hide_on_launch": false
      }
  })
}

#[command]
pub fn set_config(key: String, value: Value) {
  let path = config_path();

  let mut config: Value = if path.exists() {
    let data = fs::read_to_string(&path).unwrap_or("{}".into());
    serde_json::from_str(&data).unwrap_or(default_config())
  } else {
    default_config()
  };

  let parts: Vec<&str> = key.split('.').collect();
  let mut current = &mut config;

  for i in 0..parts.len() {
    let k = parts[i];

    if i == parts.len() - 1 {
      current[k] = value.clone();
    } else {
      if current.get(k).is_none() {
        current[k] = json!({});
      }
      current = current.get_mut(k).unwrap();
    }
  }

  fs::write(path, serde_json::to_string_pretty(&config).unwrap()).expect("Error guardando config");

  if let Some(listeners) = LISTENERS.lock().unwrap().get(&key) {
    for listener in listeners {
      listener(value.clone());
    }
  }

  println!("OK: {} = {}", key, value);
}

#[command]
pub fn get_config() -> Value {
  let path = config_path();

  if path.exists() {
    let data = fs::read_to_string(path).unwrap_or("{}".into());
    serde_json::from_str(&data).unwrap_or(default_config())
  } else {
    default_config()
  }
}

#[command]
pub fn add_config_listener<F>(key: String, callback: F)
where
  F: Fn(Value) + Send + Sync + 'static,
{
  let mut listeners = LISTENERS.lock().unwrap();
  listeners
    .entry(key)
    .or_insert_with(Vec::new)
    .push(Box::new(callback));
}
