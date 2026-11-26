# PROJECT KNOWLEDGE BASE

**Generated:** 2026-09-18
**Commit:** 02a5cf9
**Branch:** main

## OVERVIEW

Elysis Client — launcher de Minecraft como app de escritorio Tauri 2. Frontend: React Router 8 (framework mode, SPA `ssr: false`), React 19, Tailwind 4, HeroUI v3, Zustand, three.js. Backend: Rust en `src-tauri/` (comandos Tauri, instalación/lanzamiento de instancias, OAuth Microsoft, skins).

## STRUCTURE

```
./
├── app/                  # Frontend SPA (ver app/AGENTS.md)
├── src-tauri/            # Backend Rust (ver src-tauri/AGENTS.md)
├── scripts/              # tauri-dev-start/stop.sh (dev con MCP bridge), sign-update.js
├── .github/workflows/    # release.yml — SOLO se dispara si cambia `version` en tauri.conf.json
├── public/               # Assets estáticos copiados a build/client (imágenes, fuentes, modelos .gltf)
├── build/                # GENERADO — salida de react-router build (frontendDist de Tauri). No editar.
└── .react-router/        # GENERADO — typegen de rutas (+types). No editar.
```

## WHERE TO LOOK

| Task | Location | Notes |
| ---- | -------- | ----- |
| Agregar pantalla/ruta | `app/routes.ts` + `app/routes/` | Registro central, todo dentro de `layout.tsx` |
| Comando backend nuevo | `src-tauri/src/commands/` + registro en `main.rs` | Sin registro no existe desde el frontend. `async fn` si toca disco, red, procesos o el llavero: los sincrónicos corren en el hilo principal y congelan la ventana |
| Lanzar/instalar MC | `src-tauri/src/commands/instance.rs` + `state/instance_manager.rs` | Hotspot, archivo grande |
| Estado global frontend | `app/stores/` (zustand) | Events de backend → stores vía `listen()` |
| Proveedores de instancias | `app/data/providers.data.ts` + `PROVIDERS` en `src-tauri/src/main.rs` | Mantener ambas listas iguales; el store filtra por `PROVIDERS` |
| API y archivos de instancias | `app/utils/hostmylauncher.ts` + `app/stores/instanceStore.ts` | `@hostmylauncher/tauri` (bridge de `hostmylauncher-rs`): catálogo, códigos, sync/verify/repair |
| Visor 3D de skins | `app/utils/SkinViewerGLTF.ts`, `app/components/SkinViewer.tsx` | three.js custom GLTF loader |
| Versiones de release | `src-tauri/tauri.conf.json` (`version`) | Único disparador del workflow Release |
| Firmar updates | `scripts/sign-update.js` | Updater con pubkey minisign |

## CODE MAP

Proyecto <100 archivos de código: ver STRUCTURE + WHERE TO LOOK. Hotspots por tamaño:
`src-tauri/src/commands/instance.rs` (~740), `app/routes/instance.tsx` (~870), `src-tauri/src/commands/auth.rs` (652), `app/utils/SkinViewerGLTF.ts` (562), `app/routes/home.tsx` (~375).

## CONVENTIONS

- Indentación 2 espacios en TS y Rust (`rustfmt.toml`). Rust: `cargo fmt` antes de commitear.
- UI copy y toasts en español con tú ("vuelve", "cierra"), siempre con `t()` y su traducción en `app/i18n.en.ts`. Comentarios de código: mixto EN/ES.
- Path alias `~/` → `app/` (tsconfig paths + `resolve.tsconfigPaths` en vite).
- Tipos de ruta generados: `import type { Route } from "./+types/<route>"` (requiere `react-router typegen`, incluido en `pnpm typecheck`).
- pnpm como package manager (workspace config presente). Nada de npm/yarn.
- Estado no-persistente en localStorage: `selectedProvider`, códigos de instancia (`instance-code:<launcher>:<id>`, vía `instanceCodes`).
- `@hostmylauncher/tauri` se instala desde git (rev fija en `package.json`) y compila con `prepare`: debe seguir en `allowBuilds` de `pnpm-workspace.yaml`. Las revisiones de `hostmylauncher` y `hostmylauncher-tauri` en `src-tauri/Cargo.toml` deben corresponder al mismo commit del bridge. Al cambiar la `rev`, revisar que en `pnpm-lock.yaml` la `resolution` del paquete conserve `path: /packages/tauri`: pnpm 11 a veces la pierde, y sin ella el CI (`--frozen-lockfile`) instala la raíz del repo, sin `dist`, y el build falla con "failed to resolve import @hostmylauncher/tauri". En local no se nota si la instalación no es congelada.

## ANTI-PATTERNS (THIS PROJECT)

- NO editar `build/` ni `.react-router/` — ambos generados.
- NO agregar rutas creando archivos sueltos: deben registrarse en `app/routes.ts`.
- NO añadir dependencias usadas solo por rutas/componentes sin sumarlas a `optimizeDeps.include` en `vite.config.ts` — Tauri carga el WebView antes y HMR pierde el full-reload (ver comentario ahí).
- NO bump de versión esperando release en archivos distintos a `src-tauri/tauri.conf.json` — el workflow compara solo ese archivo.
- NO commitear credenciales/secretos; el updater usa pubkey pública, la signing key es externa.
- NO crear AGENTS.md en subdirectorios sin necesidad (ver app/ y src-tauri/, ya cubiertos).

## UNIQUE STYLES

- Ventana `main` con `"create": false` en tauri.conf.json: se construye por código en `main.rs` para colgar `on_navigation` (links externos → navegador del sistema). El config sigue siendo fuente de verdad de tamaño/título/tema.
- Builds release crean la ventana oculta (`visible(false)`) y la muestran cuando la UI está lista.
- Providers múltiples (Microsoft, offline, cuenta Elysis): el store filtra instancias por provider activo.
- Feature flags de Cargo solo-dev: `dev-screenshot` y `dev-mcp` (incluidos en `pnpm dev`, nunca en `tauri build`).

## COMMANDS

```bash
pnpm dev            # tauri dev con --features dev-screenshot,dev-mcp (frontend+backend)
pnpm dev:start      # igual, en background + MCP bridge (usa scripts/tauri-dev-start.sh)
pnpm dev:stop       # detener lo anterior
pnpm dev:frontend   # solo Vite (sin Tauri)
pnpm typecheck      # react-router typegen && tsc  ← validación principal del frontend
pnpm build          # react-router build
pnpm tauri build    # bundle completo (nsis, deb, rpm, appimage, dmg)
cd src-tauri && cargo fmt && cargo check   # validación backend
```

## NOTES

- Sin tests automatizados en el repo; `pnpm typecheck` + `cargo check` son la red de seguridad.
- Release: push a `main` con `version` cambiada en tauri.conf.json → workflow `.github/workflows/release.yml` (check-version gate → bundles por OS → updater artifacts).
- Datos en runtime: `dirs::data_dir()/ElysisClient` (config.json, skins); instalaciones en `installation_directory` del config o `<app_dir>/meta`.
- `keyring` guarda el bearer de sesión Elysis en el keychain del SO; en Linux usa secret-service.
- Deep link scheme: `elysisclient://` (OAuth handoff + single-instance reenvía la URL).
