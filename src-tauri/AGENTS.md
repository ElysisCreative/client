# BACKEND (src-tauri/)

Proceso Rust de Tauri 2: comandos IPC, instalación/lanzamiento de Minecraft, OAuth, skins, modrinth, news.

## STRUCTURE

```
src-tauri/
├── src/main.rs           # Wiring: plugins, ventana main, invoke_handler (registro de TODOS los comandos)
├── src/lib.rs            # Rutas base (app_dir, meta_dir, instances_dir) + payloads de events
├── src/commands/         # Un módulo por dominio: auth, elysis_auth, config, instance, modrinth, news, skin, dev
├── src/state/            # AppState (running/pending_exit) + InstanceManager (instances.json)
├── src/linux_appimage.rs # Fix Wayland AppImage (preload libwayland, re-exec)
├── capabilities/         # Permisos Tauri 2 (default.json)
└── tauri.conf.json       # Fuente de verdad de versión de release
```

## WHERE TO LOOK

| Task | Location | Notes |
| ---- | -------- | ----- |
| Comando nuevo | `commands/<dominio>.rs` con `#[tauri::command]` + agregar a `generate_handler!` en `main.rs` | Olvidar el registro = comando invisible desde el frontend |
| Ciclo de vida instancia | `commands/instance.rs` + `state/instance_manager.rs` | Instancias persisten en `<instances_dir>/instances.json`; nuevas en `instances/<id>` (las anteriores siguen en `instances/<launcher>/<id>`: cada una guarda su `path` completo) |
| Lanzar Minecraft | `commands/instance.rs::launch_instance` | Usa `minecraft-java-rs-core` |
| OAuth Microsoft / Elysis | `commands/auth.rs`, `commands/elysis_auth.rs` | Deep link `elysisclient://` + keyring para bearer |
| Archivos de instancia (sync/verify/repair, overrides.zip) | `hostmylauncher-tauri` (plugin) + `state/mod.rs` | El bridge pregunta la carpeta a `AppState::locator`; manifiesto `.hostmylauncher-manifest.json` |
| Exclusión instancia ↔ operaciones | `AppState::reserve` / `is_installing` | Lanzar, instalar Minecraft, mods y desinstalar reservan la instancia y consultan `Bridge::is_busy` |

## CONVENTIONS

- Errores de comandos: `Result<T, String>` (mensaje en español, listo para mostrar al usuario).
- Events al frontend: `app.emit("nombre", payload)`; payloads en `lib.rs` con `#[serde(rename_all = "camelCase")]` donde aplica (ej: `instanceId`).
- Estado compartido: `AppState` via `.manage()`; mutexes `parking`-style `lock().unwrap()` sobre `running` y `pending_exit`.
- Campos nuevos en `InstalledInstance`: siempre `#[serde(default)]` para no romper `instances.json` existentes.
- Campos definidos por provider (`java_version`, `sugested_ram`) se refrescan del remoto; overrides de usuario (`width/height/fullscreen/memory_*`) se preservan en updates.
- Fechas en RFC 3339 (`chrono::Utc::now().to_rfc3339()`).

## ANTI-PATTERNS (CRÍTICO)

- **NO setear `WEBKIT_DISABLE_DMABUF_RENDERER=1`.** Enmascara la ventana en blanco pero SIGSEGV la app en WebKitGTK 2.52 + Wayland al entrar en composición acelerada (segunda webview, toasts). Fue causa raíz de todos los freezes. El fix correcto es `linux_appimage::ensure_system_wayland_preload()`, que ya corre antes de cualquier init GTK.
- NO tocar el flag `VISIBLE` de `tauri_plugin_window_state`: release crea la ventana oculta y la muestra la UI; restaurar "hidden" stale la deja invisible.
- NO compilar código dev en release: screenshots/MCP van tras `#[cfg(feature = ...)]`/`debug_assertions` (features `dev-screenshot`, `dev-mcp`).
- NO crear ventanas fuera del config `main` (`"create": false` + builder en `setup` es el patrón).
- NO escribir `instances.json` fuera de `InstanceManager` (load/save centralizado).
