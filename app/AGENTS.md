# FRONTEND (app/)

SPA React Router 8 en modo framework. Todo lo que se renderiza vive acá.

## STRUCTURE

```
app/
├── root.tsx / layout.tsx  # Shell html + layout con outlet para todas las rutas
├── routes.ts              # REGISTRO CENTRAL de rutas (flat files en routes/)
├── routes/                # home, biblioteca, skins, settings, instance/:id, credits, NotFound
├── stores/                # Zustand: auth, elysisSession, instance, skin, activity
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
| Barra superior y cuentas | `components/TopBar.tsx`, `AccountMenu.tsx` | El menú de cuentas se abre también con el evento `open-main-menu` |
| Botón Instalar/Jugar/Detener | `components/InstanceAction.tsx` | Uno solo para todas las pantallas; estados en `utils/instanceStatus.ts` |
| Progreso de descargas | `stores/activityStore.ts` → `components/ActivityBar.tsx` | También muestra juegos abiertos y la actualización |
| Piezas de marca | `components/brand.tsx` + `app.css` | Plate, WindowMark, Chevron, IsoGrid, PageHeader, EmptyState |
| Filas de ajustes | `components/settings.tsx` | Las comparten `/settings` y la pestaña Ajustes de cada instancia |
| Instalar/lanzar juego | `stores/instanceStore.ts` | Orquesta create → install → launch |

## CONVENTIONS

- Stores con patrón singleton: flag módulo-level `initialized` + `init()` idempotente que suscribe events de Tauri. Llamar `init()` desde la ruta raíz que lo usa.
- El catálogo del proveedor seleccionado es en vivo: `reload` llama a `hml.watchCatalog` (un websocket por vez; cambiar de proveedor cierra el anterior) y `init` aplica los `CatalogSnapshot` del proveedor actual. Las instancias agregadas por código (`addRemote`) no están en el catálogo público y se conservan aparte hasta cambiar de proveedor.
- `watchRemote` / `getRemoteInstance` / `resolveCode` (en `instanceStore`) cachean instancias remotas en un `Map` módulo-level y las filtran por `PROVIDERS` — cualquier fuente nueva de instancias debe pasar ese filtro. Hablan con la API vía `hml` (`app/utils/hostmylauncher.ts`), nunca con `fetch`.
- Instalar = `create_instance` → operación `sync` del bridge (`runOperation`) → `install_minecraft`. El progreso de archivos de instancia llega como snapshots de operación (`activityStore` usa los bytes descargados de toda la operación sobre el total, con velocidad; si el total se desconoce, el conteo `install`).
- Optimismo controlado: `pendingLaunch`/`pendingStop`/`pending` arrays para estados de transición; revertir estado en `catch`.
- `Map`/`Set` en estado zustand: clonar con `new Map(get().x)` antes de mutar (ver `installed`).
- HeroUI v3: componentes compound (dot-notation `Card.Header`, etc.), no props aplanadas. Importar Tailwind antes que HeroUI styles (ver `app.css`).
- Diseño: el mismo lenguaje que `crysis-web` (rebrand 2026). Sin esquinas redondeadas (`--radius: 0`): la esquina inferior derecha se corta a 34° con `corte` o `corte-placa`. Textura: `franjas`. Colores siempre con tokens; texto rojo con `text-accent-bright` (`--accent` no llega al contraste). El tema por proveedor solo cambia colores.
- El corte es solo para la acción principal (`primary`, `danger`, `button--marca`) y los contenedores principales (filas, pósters, modales; la portada de Inicio va recta). Botones secundarios, opciones de menú y campos van rectos.
- Tipografía: Lexend Deca en la interfaz, `font-brand` (Bruno Ace SC) en títulos, navegación y botones principales (`button--marca`). La firma "ELYSIS CLIENT" es un SVG (`icons/Wordmark.tsx`): Azonix, la fuente del logo, es gratis solo para uso personal y no se incluye en el repo.
- Con `clip-path` el foco va por dentro: `focus-inset` en botones propios (los de HeroUI ya lo traen).
- Animaciones: solo `opacity`/`transform`/color; nunca tamaños (alto, ancho de layout) ni `blur` sobre algo que se redibuja. Las grandes (barridos, zooms) van con la variante `full-motion:`, que se apaga sin GPU (`utils/motion.ts` + comando `has_hardware_acceleration`).
- Un solo botón rojo por pantalla, o por fila apuntada (`InstanceAction quiet`).
- Provider activo en `localStorage.selectedProvider`; se refleja como `data-provider` en `<html>` (script inline en `root.tsx`, antes del hydration).

## ANTI-PATTERNS

- NO usar APIs de server (SSR está en `ssr: false`): loaders corren solo en cliente; nada de `process.env` de server ni secrets en el frontend.
- NO suscribir `listen()` fuera de `init()` de un store (duplica handlers en HMR).
- NO hardcodear IDs de proveedor fuera de `data/providers.data.ts`.
- NO poner lógica de negocio en `components/` — pertenece a `stores/` o `utils/`.
- NO confiar en ruteo automático: archivo nuevo en `routes/` sin entrada en `routes.ts` no existe.
