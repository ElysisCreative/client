#![allow(dead_code)]

use elysis_client::get_app_dir;
use regex::Regex;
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
    // JVM heap string: dígitos con sufijo opcional K/M/G (p.ej. "512M", "2G", "1024").
    static ref MEMORY_RE: Regex = Regex::new(r"^\d+[KkMmGg]?$").unwrap();
}

fn config_path() -> PathBuf {
  let dir = get_app_dir();
  fs::create_dir_all(&dir).ok();
  dir.join("config.json")
}

fn default_config() -> Value {
  json!({
      "game_default": {
          "width": 854,
          "height": 480,
          "fullscreen": false,
          "memory_min": "512M",
          "memory_max": "2048M"
      },
      "app": {
          "hide_on_launch": false,
          // Directorio donde se instalan Minecraft y las instancias (el
          // `meta` de `minecraft_java_rs_core`). Configurable desde Ajustes;
          // `get_meta_dir()` lo lee desde aquí con fallback a
          // `<get_app_dir>/meta`. No confundir con `get_app_dir()`, que es
          // el directorio fijo donde vive este mismo `config.json` y las
          // skins del launcher.
          "installation_directory": get_app_dir().join("meta").to_string_lossy(),
          "cloudflare_dns": false,
          "force_ipv4": false,
          "download_concurrency": 64
      }
  })
}

/// Valida `incoming` contra el tipo (y rango) que define `default_val` para la
/// clave `section.key`. Devuelve el valor normalizado a guardar, o `None` si el
/// valor es de un tipo incorrecto o no se puede sanear.
fn valid_override(
  section: &str,
  key: &str,
  default_val: &Value,
  incoming: &Value,
) -> Option<Value> {
  match default_val {
    Value::Bool(_) => incoming.as_bool().map(Value::from),
    Value::Number(_) => {
      // Acepta enteros (o floats que se truncan) y aplica rangos por clave.
      let n = incoming
        .as_i64()
        .or_else(|| incoming.as_f64().map(|f| f as i64))?;
      let clamped = match (section, key) {
        ("game_default", "width") => n.max(640),
        ("game_default", "height") => n.max(480),
        ("app", "download_concurrency") => n.clamp(1, 64),
        _ => n.max(0),
      };
      Some(json!(clamped))
    }
    Value::String(_) => {
      let s = incoming.as_str()?;
      match (section, key) {
        ("game_default", "memory_min" | "memory_max") => {
          if MEMORY_RE.is_match(s) {
            Some(json!(s))
          } else {
            None
          }
        }
        _ => Some(json!(s)),
      }
    }
    _ => None,
  }
}

/// Lee el config del disco y lo fusiona sobre `default_config`: rellena claves
/// faltantes con su valor por defecto y descarta valores de tipo/rango inválido.
/// Siempre devuelve un config completo y válido.
fn sanitized_config() -> Value {
  let path = config_path();
  let loaded: Value = if path.exists() {
    fs::read_to_string(&path)
      .ok()
      .and_then(|d| serde_json::from_str::<Value>(&d).ok())
      .unwrap_or_else(default_config)
  } else {
    default_config()
  };

  let mut cfg = default_config();
  if let (Some(cfg_obj), Some(loaded_obj)) = (cfg.as_object_mut(), loaded.as_object()) {
    for (section, default_section) in cfg_obj.iter_mut() {
      let Some(loaded_section) = loaded_obj.get(section).and_then(|v| v.as_object()) else {
        continue;
      };
      let Some(default_section_obj) = default_section.as_object_mut() else {
        continue;
      };
      for (key, default_val) in default_section_obj.iter_mut() {
        if let Some(incoming) = loaded_section.get(key) {
          if let Some(valid) = valid_override(section, key, default_val, incoming) {
            *default_val = valid;
          }
        }
      }
    }
  }
  cfg
}

#[command]
pub async fn set_config(key: String, value: Value) -> Result<(), String> {
  // La config tiene dos niveles fijos: "<section>.<key>".
  let parts: Vec<&str> = key.split('.').collect();
  if parts.len() != 2 {
    return Err(format!("Clave de config inválida: '{}'", key));
  }
  let (section, leaf) = (parts[0], parts[1]);

  // Solo se permiten claves conocidas (las que define `default_config`).
  let defaults = default_config();
  let default_val = defaults
    .get(section)
    .and_then(|s| s.get(leaf))
    .ok_or_else(|| format!("Clave de config desconocida: '{}'", key))?;

  // Valida tipo y rango antes de persistir.
  let valid = valid_override(section, leaf, default_val, &value)
    .ok_or_else(|| format!("Valor inválido para '{}': {}", key, value))?;

  let mut config = sanitized_config();
  config[section][leaf] = valid.clone();

  let serialized = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
  fs::write(config_path(), serialized).map_err(|e| format!("Error guardando config: {}", e))?;

  if let Some(listeners) = LISTENERS.lock().unwrap().get(&key) {
    for listener in listeners {
      listener(valid.clone());
    }
  }

  println!("OK: {} = {}", key, valid);
  Ok(())
}

#[command]
pub async fn get_config() -> Value {
  read_config()
}

/// The validated config, for Rust callers (the command is async).
pub fn read_config() -> Value {
  sanitized_config()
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
