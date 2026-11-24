# FRONTEND (app/)

SPA React Router 8 en modo framework. Todo lo que se renderiza vive acá.

## STRUCTURE

```
app/
├── root.tsx / layout.tsx  # Shell html + layout con outlet para todas las rutas
├── routes.ts              # REGISTRO CENTRAL de rutas (flat files en routes/)
├── routes/                # home, biblioteca, skins, instance/:id, credits, NotFound
├── stores/                # Zustand: auth, elysisSession, instance, skin
├── components/            # UI compartida + icons/ (SVG propios y de providers)
├── utils/                 # SkinViewerGLTF (three.js), skinPreview, instanceCodeRequest
├── context/               # updateContext (notificaciones de updater)
└── data/                  # providers.data.ts — catálogo de proveedores
```

## WHERE TO LOOK

| Task | Location | Notes |
| ---- | -------- | ----- |
| Ruta nueva | Crear archivo en `routes/` + registrar en `routes.ts` (dentro de `layout`) | Tipos: `./+types/<nombre>` |
| Evento del backend | `stores/*` → `listen()` de `@tauri-apps/api/event` | `init()` de cada store es quien suscribe |
| Toasts | `toast` de `@heroui/react` (`.danger`, `.success`) | Copy en español |
| Invocar backend | `invoke()` de `@tauri-apps/api/core` | Args en camelCase (Tauri mapea a snake_case) |
| Instalar/lanzar juego | `stores/instanceStore.ts` | Orquesta create → install → launch |

## CONVENTIONS

- Stores con patrón singleton: flag módulo-level `initialized` + `init()` idempotente que suscribe events de Tauri. Llamar `init()` desde la ruta raíz que lo usa.
- El catálogo del proveedor seleccionado es en vivo: `reload` llama a `hml.watchCatalog` (un websocket por vez; cambiar de proveedor cierra el anterior) y `init` aplica los `CatalogSnapshot` del proveedor actual. Las instancias agregadas por código (`addRemote`) no están en el catálogo público y se conservan aparte hasta cambiar de proveedor.
- `watchRemote` / `getRemoteInstance` / `resolveCode` (en `instanceStore`) cachean instancias remotas en un `Map` módulo-level y las filtran por `PROVIDERS` — cualquier fuente nueva de instancias debe pasar ese filtro. Hablan con la API vía `hml` (`app/utils/hostmylauncher.ts`), nunca con `fetch`.
- Instalar = `create_instance` → operación `sync` del bridge (`runOperation`) → `install_minecraft`. El progreso de archivos de instancia llega como snapshots de operación (`DLProgress` usa los bytes descargados de toda la operación sobre el total, con velocidad; si el total se desconoce, el conteo `install`).
- Optimismo controlado: `pendingLaunch`/`pendingStop`/`pending` arrays para estados de transición; revertir estado en `catch`.
- `Map`/`Set` en estado zustand: clonar con `new Map(get().x)` antes de mutar (ver `installed`).
- HeroUI v3: componentes compound (dot-notation `Card.Header`, etc.), no props aplanadas. Importar Tailwind antes que HeroUI styles (ver `app.css`).
- Provider activo en `localStorage.selectedProvider`; se refleja como `data-provider` en `<html>` (script inline en `root.tsx`, antes del hydration).

## ANTI-PATTERNS

- NO usar APIs de server (SSR está en `ssr: false`): loaders corren solo en cliente; nada de `process.env` de server ni secrets en el frontend.
- NO suscribir `listen()` fuera de `init()` de un store (duplica handlers en HMR).
- NO hardcodear IDs de proveedor fuera de `data/providers.data.ts`.
- NO poner lógica de negocio en `components/` — pertenece a `stores/` o `utils/`.
- NO confiar en ruteo automático: archivo nuevo en `routes/` sin entrada en `routes.ts` no existe.
