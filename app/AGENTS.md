# FRONTEND (app/)

SPA React Router 8 en modo framework. Todo lo que se renderiza vive aquí.

## STRUCTURE

```
app/
├── root.tsx / layout.tsx  # Shell html + layout: TopBar, outlet, LaunchBar, Intro y modales globales
├── i18n.ts / i18n.en.ts   # t(): el texto en español es la clave; diccionario en inglés
├── routes.ts              # REGISTRO CENTRAL de rutas (flat files en routes/)
├── routes/                # home, biblioteca, skins, settings, instance/:id, credits, NotFound
├── stores/                # Zustand: auth, elysisSession, instance, skin, activity, launchTarget
├── components/            # UI compartida + icons/ (SVG propios y de providers) + intro/ (animación y sonido)
├── utils/                 # SkinViewerGLTF (three.js), skinPreview, instanceCodeRequest, motion, preferences
├── context/               # updateContext (notificaciones de updater)
└── data/                  # providers.data.ts — catálogo de proveedores
```

## WHERE TO LOOK

| Task | Location | Notes |
| ---- | -------- | ----- |
| Ruta nueva | Crear archivo en `routes/` + registrar en `routes.ts` (dentro de `layout`) | Tipos: `./+types/<nombre>` |
| Evento del backend | `stores/*` → `listen()` de `@tauri-apps/api/event` | `init()` de cada store es quien suscribe |
| Toasts | `toast` de `@heroui/react` (`.danger`, `.success`) | Copy en español, con `t()` |
| Avisar que algo terminó | `utils/notify.ts` (`notifyDone`) | Notificación del sistema si la ventana no tiene foco; si lo tiene, un toast. Hoy: al terminar una instalación nueva |
| Textos e idioma | `i18n.ts` + `i18n.en.ts` | `t("Texto en español", { var })`; toda clave nueva va al diccionario. Cambiar de idioma recarga |
| Invocar backend | `invoke()` de `@tauri-apps/api/core` | Args en camelCase (Tauri mapea a snake_case) |
| Barra superior y cuentas | `components/TopBar.tsx`, `AccountMenu.tsx`, `WindowControls.tsx` | Es la barra de la ventana (`decorations: false`, se arrastra con `data-tauri-drag-region`); «Marco del sistema» en Ajustes vuelve a la nativa. El menú de cuentas se abre también con el evento `open-main-menu` |
| Botón Instalar/Jugar/Detener | `components/InstanceAction.tsx` | Uno solo para todas las pantallas; estados en `utils/instanceStatus.ts` |
| Barra inferior (JUGAR) | `components/LaunchBar.tsx` + `stores/launchTargetStore.ts` | Juega la instancia de la pantalla `/instance/:id`, la elegida en Inicio o la última jugada. También muestra descargas (`activityStore`), juegos abiertos y la actualización |
| Portada a pantalla completa | `components/InstanceCover.tsx` | Va detrás de las dos barras (el layout es `relative isolate`); sin imagen queda `BrandScene`, quieta |
| Intro y preferencias de interfaz | `components/intro/`, `utils/preferences.ts`, `utils/motion.ts` | La intro no sale en modo lite, con «Reducir animaciones» ni si está apagada |
| Piezas de marca | `components/brand.tsx` + `app.css` | Plate, WindowMark, Chevron, ActiveMark, IsoGrid, PageHeader, EmptyState; clases `corte`, `corte-doble`, `corte-placa`, `franjas`, `panel`, `iso-lines` |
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
- Tipografía: Lexend Deca en la interfaz, `font-brand` (Bruno Ace SC) en títulos, navegación y botones principales (`button--marca`), `font-display` (Azonix) solo en JUGAR, cifras y "ELYSIS CLIENT". Azonix no tiene Ñ ni tildes: nunca con textos del servidor ni traducciones que puedan traerlas. La firma de la barra es el isotipo con "ELYSIS CLIENT" en una línea.
- Textos: todo lo visible pasa por `t()`, en español con tú ("vuelve", "cierra"), y su traducción va a `i18n.en.ts`. Interpolar con `{var}`, nunca concatenar frases; para cantidades, `plural()`.
- Simetría: lo que va en espejo (Administrar y Carpeta a los lados de JUGAR) comparte ancho; separaciones iguales entre controles de un mismo bloque (medir, no estimar).
- Con `clip-path` el foco va por dentro: `focus-inset` en botones propios (los de HeroUI ya lo traen).
- Animaciones: solo `opacity`/`transform`/color; nunca tamaños (alto, ancho de layout) ni `blur` sobre algo que se redibuja. Las grandes (barridos, zooms) van con la variante `full-motion:`, que se apaga sin GPU (`utils/motion.ts` + comando `has_hardware_acceleration`).
- Entrada de pantallas (ver `app.css`): `screen-in` en el `<main>` de pantallas sin portada; `pieces` en el contenedor cuyas piezas entran una tras otra. Nunca `screen-in` en un contenedor de portada (`InstanceCover`, fondos `aria-hidden`): el `translate` la encoge a la pantalla. Toda pantalla nueva lleva una de las dos.
- Selector de sección: una placa (`ActiveMark`) bajo el enlace con `data-section`; vive dentro del enlace activo (siempre centrada, sin medir) y se desliza al cambiar de sección. `sectionOf` en `TopBar.tsx` decide qué ruta cae en qué sección; fuera de la navegación se queda en la última.
- Un solo botón rojo por pantalla, o por fila apuntada (`InstanceAction quiet`).
- Selector de proveedor oculto (`PROVIDER_PICKER = false` en `data/providers.data.ts`): se usa siempre el primero. Con `true`, el activo vuelve a leerse de `localStorage.selectedProvider` y se refleja como `data-provider` en `<html>` (script inline en `root.tsx`).

## ANTI-PATTERNS

- NO usar APIs de server (SSR está en `ssr: false`): loaders corren solo en cliente; nada de `process.env` de server ni secrets en el frontend.
- NO suscribir `listen()` fuera de `init()` de un store (duplica handlers en HMR).
- NO hardcodear IDs de proveedor fuera de `data/providers.data.ts`.
- NO poner lógica de negocio en `components/` — pertenece a `stores/` o `utils/`.
- NO confiar en ruteo automático: archivo nuevo en `routes/` sin entrada en `routes.ts` no existe.
