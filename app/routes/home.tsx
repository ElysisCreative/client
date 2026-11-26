import { t } from "~/i18n";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate } from "react-router";
import { cn } from "@heroui/react";
import {
  KeyRoundIcon,
  ListFilterIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { useInstanceStore } from "~/stores/instanceStore";
import { PROVIDERS, type ProviderId } from "~/data/providers.data";
import { getFeatured, useLaunchTarget } from "~/stores/launchTargetStore";
import { ActiveMark, Chevron, EmptyState } from "~/components/brand";
import Isotipo from "~/components/icons/Isotipo";
import InstanceCover from "~/components/InstanceCover";
import InstanceRequirements from "~/components/InstanceRequirements";
import { instanceCodes } from "~/utils/hostmylauncher";
import {
  formatLastPlayed,
  formatPlayTime,
  installedAsInstance,
  loaderLabel,
  STATUS_LABELS,
  useInstanceStatus,
} from "~/utils/instanceStatus";

type Filter = "all" | "installed";

/** Las imágenes de las tarjetas que no cargaron quedan con las franjas. */
function useBrokenImages() {
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const markBroken = (url: string) =>
    setBroken((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  const artOf = (instance?: Instance) =>
    instance?.landscape && !broken.has(instance.landscape)
      ? instance.landscape
      : undefined;
  return { artOf, markBroken };
}

function StatusLine({ id }: { id: string }) {
  const status = useInstanceStatus(id);
  const live = status === "running" || status === "launching";
  return (
    <p
      className={cn(
        "flex items-center gap-2 font-brand text-xs tracking-[.18em] uppercase",
        live ? "text-accent-bright" : status === "available" ? "text-muted" : "text-foreground",
      )}
    >
      {status === "running" ? (
        <span aria-hidden="true" className="size-[7px] bg-current shadow-[0_0_10px_currentColor] full-motion:animate-pulse" />
      ) : null}
      {STATUS_LABELS[status]}
    </p>
  );
}

/** Los datos de la instancia a los costados del título ("Ver detalles"). */
function Details({
  id,
  title,
  side,
  open,
  rows,
  footer,
}: {
  id: string;
  title: string;
  side: "start" | "end";
  open: boolean;
  rows: { label: string; value: string }[];
  footer?: ReactNode;
}) {
  const start = side === "start";
  return (
    <section
      id={id}
      aria-label={title}
      className={cn(
        "relative flex flex-col transition-[opacity,translate,visibility] duration-200 ease-brand max-[64rem]:hidden",
        start ? "items-end text-right" : "items-start",
        open
          ? "visible translate-x-0 opacity-100"
          : cn("invisible opacity-0", start ? "translate-x-3" : "-translate-x-3"),
      )}
    >
      <h2 className="mb-1.5 font-brand text-xs tracking-[.16em] text-accent-bright uppercase">
        {title}
      </h2>
      <dl className="w-full">
        {rows.map((row) => (
          <div
            key={row.label}
            className={cn(
              "flex flex-col gap-0.5 border-t border-foreground/[.08] py-2",
              start ? "items-end" : "items-start",
            )}
          >
            <dt className="text-xs text-muted">{row.label}</dt>
            <dd className="max-w-full truncate text-sm font-medium tabular-nums">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {/* Fuera del flujo: las columnas se alinean por abajo y el pie subía
          una tabla respecto de la otra. */}
      {footer ? (
        <div className={cn("absolute top-full", start ? "right-0" : "left-0")}>
          {footer}
        </div>
      ) : null}
    </section>
  );
}

function Hero({
  instance,
  open,
  onToggle,
}: {
  instance: Instance;
  /** "Ver detalles": vive en Inicio porque también oscurece la portada. */
  open: boolean;
  onToggle: () => void;
}) {
  const local = useInstanceStore((s) => s.installed.get(instance.id));
  const loader = loaderLabel(instance.loader.enable ? instance.loader.type : null);

  const specs = [
    { label: "Minecraft", value: instance.minecraft_version },
    { label: t("Cargador"), value: loader },
    { label: "Java", value: instance.java_version ?? t("Automático") },
    {
      label: t("RAM recomendada"),
      value: instance.sugested_ram
        ? `${Math.round(instance.sugested_ram / 1024)} GB`
        : "—",
    },
  ];
  const session = [
    // Siempre 4 filas, como la Ficha: las dos columnas quedan simétricas.
    { label: t("Última partida"), value: formatLastPlayed(local?.last_played) },
    { label: t("Tiempo jugado"), value: formatPlayTime(local?.play_time_secs) },
    {
      label: t("Acceso"),
      value: instance.offCatalog
        ? t("Fuera del catálogo")
        : instance.locked && !instanceCodes.get(instance.provider, instance.id)
          ? t("Con código")
          : t("Abierta"),
    },
    {
      label: t("Cuentas"),
      value: instance.offCatalog
        ? "—"
        : instance.users.noPremium
          ? t("Microsoft y offline")
          : t("Solo Microsoft"),
    },
  ];

  return (
    <div className="grid grid-cols-[13rem_minmax(0,1fr)_13rem] items-end gap-6 max-[64rem]:grid-cols-1">
      <Details
        id="hero-specs"
        title={t("Ficha")}
        side="start"
        open={open}
        rows={specs}
      />
      <section
        aria-labelledby="hero-title"
        className="flex min-w-0 flex-col items-center gap-3 text-center"
      >
        <StatusLine id={instance.id} />
        <h1
          id="hero-title"
          className="line-clamp-2 max-w-full font-brand text-[length:clamp(1.75rem,3.4vw,2.75rem)] leading-[1.08] tracking-[.03em] text-balance [text-shadow:0_2px_24px_rgb(5_5_6/.8)]"
        >
          {instance.title}
        </h1>
        <p className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-muted">
          <span>Minecraft {instance.minecraft_version}</span>
          <span aria-hidden="true">·</span>
          <span>{loader}</span>
          <span aria-hidden="true" className="max-[64rem]:hidden">·</span>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="hero-specs hero-session"
            onClick={onToggle}
            className="cursor-pointer underline decoration-foreground/25 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground/60 max-[64rem]:hidden"
          >
            {open ? t("Ocultar detalles") : t("Ver detalles")}
          </button>
        </p>
        <InstanceRequirements
          instance={instance}
          className="justify-center text-foreground/90"
        />
      </section>
      <Details
        id="hero-session"
        title={t("Sesión")}
        side="end"
        open={open}
        rows={session}
        footer={
          local ? (
            <Link
              to={`/instance/${instance.id}`}
              className="mt-1.5 flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-foreground"
            >
              {t("Administrar instancia")}
              <Chevron className="w-2" />
            </Link>
          ) : null
        }
      />
    </div>
  );
}

const PILL =
  "flex h-8 shrink-0 cursor-pointer items-center gap-2 px-3 text-xs transition-colors";

function Card({
  instance,
  art,
  isSelected,
  onSelect,
  onError,
}: {
  instance: Instance;
  art?: string;
  isSelected: boolean;
  onSelect: () => void;
  onError: (url: string) => void;
}) {
  const navigate = useNavigate();
  const installed = useInstanceStore((s) => s.installed.has(instance.id));
  return (
    <li data-card={instance.id} className="relative w-[13.5rem] shrink-0">
      <ActiveMark
        className={cn(
          "absolute -top-2.5 left-1/2 -translate-x-1/2 text-accent-bright transition-opacity duration-200",
          isSelected ? "opacity-100" : "opacity-0",
        )}
      />
      <button
        type="button"
        aria-pressed={isSelected}
        tabIndex={isSelected ? 0 : -1}
        onClick={onSelect}
        onDoubleClick={() => installed && navigate(`/instance/${instance.id}`)}
        className={cn(
          "group/card focus-inset relative flex h-[6.5rem] w-full cursor-pointer origin-bottom items-end overflow-hidden bg-surface-secondary text-left outline -outline-offset-1",
          "transition-[outline-color,scale,opacity,box-shadow] duration-300 ease-brand [@media(max-height:36rem)]:h-20",
          isSelected
            ? "outline-accent shadow-[0_0_24px_rgb(209_42_40/.28)]"
            : "scale-[.86] opacity-60 outline-separator hover:opacity-90 hover:outline-accent-deep",
        )}
      >
        {art ? (
          <img
            src={art}
            alt=""
            loading="lazy"
            onError={() => onError(art)}
            className="absolute inset-0 size-full object-cover transition-[scale] duration-500 ease-brand full-motion:group-hover/card:scale-[1.05]"
          />
        ) : (
          <span aria-hidden="true" className="franjas absolute inset-0">
            <Isotipo
              className={cn(
                "absolute top-1/2 right-3 h-14 w-12 -translate-y-1/2",
                isSelected ? "text-accent-deep" : "text-surface-tertiary",
              )}
            />
          </span>
        )}
        <span aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-background/95 to-transparent to-70%" />
        <span className="relative min-w-0 px-3 pb-2.5 font-brand text-xs tracking-[.04em]">
          <span className="block truncate">{instance.title}</span>
        </span>
      </button>
    </li>
  );
}

/**
 * Rueda y touchpad sobre el carrusel: avanzan de a una instancia, como un
 * carrusel y no como una lista. El listener no es pasivo para frenar el
 * desplazamiento propio del navegador.
 * - Rueda del mouse: cada muesca llega como un evento grande y avanza una.
 * - Touchpad: llegan muchos eventos chicos y, al soltar, sigue la inercia un
 *   segundo. El primer tramo de un gesto avanza una; las siguientes piden un
 *   recorrido largo, así un deslizamiento normal no se lleva varias.
 */
function useWheelSteps(
  ref: RefObject<HTMLElement | null>,
  onStep: (direction: 1 | -1) => void,
  /** El carrusel se monta y desmonta (cargando, oculto): reengancha al cambiar. */
  mounted: boolean,
) {
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const NOTCH = 50; // px en un solo evento: es una muesca de rueda
    const FIRST = 30; // px de touchpad para el primer paso del gesto
    const NEXT = 400; // px de touchpad para cada paso extra del mismo gesto
    const MAX_PER_GESTURE = 3; // tope: un deslizamiento fuerte no cruza la lista
    const IDLE = 160; // ms sin eventos: el gesto terminó
    const NOTCH_INTERVAL = 90; // ms mínimos entre muescas
    let accumulated = 0;
    let stepsInGesture = 0;
    let lastEvent = 0;
    let lastStep = 0;
    const step = (direction: 1 | -1, now: number) => {
      onStepRef.current(direction);
      accumulated = 0;
      stepsInGesture += 1;
      lastStep = now;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (now - lastEvent > IDLE) {
        accumulated = 0;
        stepsInGesture = 0;
      }
      lastEvent = now;
      // Líneas o páginas (algunos ratones) se pasan a píxeles aproximados.
      const scale = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1;
      const delta =
        (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * scale;
      if (!delta) return;
      const direction = delta > 0 ? 1 : -1;
      if (Math.abs(delta) >= NOTCH) {
        if (now - lastStep >= NOTCH_INTERVAL) step(direction, now);
        return;
      }
      // Cambiar de sentido a mitad de gesto empieza la cuenta de nuevo.
      if (accumulated && Math.sign(accumulated) !== direction) accumulated = 0;
      accumulated += delta;
      if (
        stepsInGesture < MAX_PER_GESTURE &&
        Math.abs(accumulated) >= (stepsInGesture ? NEXT : FIRST)
      )
        step(direction, now);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref, mounted]);
}

export default function Home() {
  const shelfRef = useRef<HTMLUListElement>(null);
  const centered = useRef(false);
  const selectedId = useLaunchTarget((s) => s.selectedId);
  const select = useLaunchTarget((s) => s.select);

  const remote = useInstanceStore((s) => s.remote);
  const installed = useInstanceStore((s) => s.installed);
  const provider = useInstanceStore((s) => s.provider);
  // El catálogo más lo instalado que no figura en él (privadas, retiradas):
  // si está en el disco, se puede elegir y jugar desde el carrusel.
  const instances = useMemo(() => {
    const listed = new Set(remote.map((i) => i.id));
    const extra = [...installed.values()]
      .filter(
        (local) =>
          !listed.has(local.id) &&
          // Sin proveedor, o con uno que ya no existe (renombrado): del actual.
          (!local.launcher_id ||
            local.launcher_id === provider ||
            !PROVIDERS.has(local.launcher_id as ProviderId)),
      )
      .map((local) => installedAsInstance(local, provider));
    return extra.length ? [...remote, ...extra] : remote;
  }, [remote, installed, provider]);
  const loading = useInstanceStore((s) => s.loading);

  const [filter, setFilter] = useState<Filter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [shelfOpen, setShelfOpen] = useState(true);
  // Se mantiene al cambiar de instancia: así se comparan sus fichas.
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Al volver a mostrar el carrusel, el primer centrado es directo otra vez.
  if (!shelfOpen) centered.current = false;
  const [query, setQuery] = useState("");
  const typedQuery = useDeferredValue(query.trim().toLocaleLowerCase());
  // Diferida solo mientras se escribe: al borrarla, la lista vuelve completa
  // en el mismo render (si no, otra cosa podía elegirse con la lista vieja).
  const deferredQuery = query.trim() ? typedQuery : "";
  const { artOf, markBroken } = useBrokenImages();

  useEffect(() => {
    const { reload, provider } = useInstanceStore.getState();
    void reload(provider);
  }, []);

  const list = useMemo(() => {
    const base =
      filter === "installed"
        ? instances.filter((i) => installed.has(i.id))
        : instances;
    return deferredQuery
      ? base.filter((i) => i.title.toLocaleLowerCase().includes(deferredQuery))
      : base;
  }, [instances, installed, filter, deferredQuery]);

  const featured =
    list.find((i) => i.id === selectedId) ?? getFeatured(list, installed);

  // La barra inferior juega lo que se ve en pantalla.
  useEffect(() => {
    if (featured && featured.id !== selectedId) select(featured.id);
  }, [featured, selectedId, select]);

  // La elegida, siempre en el centro del carrusel.
  useEffect(() => {
    const shelf = shelfRef.current;
    if (!shelf || !featured) return;
    const center = (smooth: boolean) => {
      const card = shelf.querySelector<HTMLElement>(`[data-card="${featured.id}"]`);
      if (!card) return;
      // offsetLeft (el carrusel es `relative`) y no getBoundingClientRect: la
      // sección entra con `scale` y eso descentraba la medición unos 10px.
      shelf.scrollTo({
        left: card.offsetLeft + card.offsetWidth / 2 - shelf.clientWidth / 2,
        behavior: smooth ? "smooth" : "auto",
      });
    };
    // La primera vez, directo: la animación quedaba cortada por el
    // ResizeObserver (que también centra al empezar a observar).
    center(
      centered.current &&
        document.documentElement.dataset.motion !== "lite" &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    centered.current = true;
    // Solo los cambios de tamaño reales: el aviso inicial (al empezar a
    // observar, en cada cambio de instancia) cortaba la animación.
    let initial = true;
    const observer = new ResizeObserver(() => {
      if (initial) initial = false;
      else center(false);
    });
    observer.observe(shelf);
    return () => observer.disconnect();
  }, [featured?.id, list.length, shelfOpen]);

  const step = (offset: number, focus = true, wrap = true) => {
    if (!featured || !list.length) return;
    const at = list.findIndex((i) => i.id === featured.id);
    const target = at + offset;
    // Con el teclado da la vuelta; con la rueda se detiene en los extremos.
    if (!wrap && (target < 0 || target >= list.length)) return;
    const next = list[(target + list.length) % list.length];
    select(next.id);
    if (focus)
      requestAnimationFrame(() =>
        shelfRef.current
          ?.querySelector<HTMLButtonElement>(`[data-card="${next.id}"] button`)
          ?.focus({ preventScroll: true }),
      );
  };

  // Una instancia agregada por código: a la vista, aunque hubiera un filtro.
  // Primero se limpia el filtro (flushSync) y recién después se elige: si no,
  // Inicio no la encuentra en la lista filtrada y elige otra.
  useEffect(() => {
    const show = (e: Event) => {
      flushSync(() => {
        setQuery("");
        setFilter("all");
        setSearchOpen(false);
        setShelfOpen(true);
      });
      select((e as CustomEvent<string>).detail);
    };
    window.addEventListener("show-instance", show);
    return () => window.removeEventListener("show-instance", show);
  }, [select]);

  useWheelSteps(
    shelfRef,
    (direction) => step(direction, false, false),
    shelfOpen && list.length > 0,
  );

  const closeSearch = () => {
    setQuery("");
    setFilter("all");
    setSearchOpen(false);
  };

  const openCode = () => window.dispatchEvent(new Event("open-instance-code"));

  if (!loading && !instances.length) {
    return (
      <main className="screen-in flex min-w-0 flex-1">
        <EmptyState
          title={t("Todo tranquilo por aquí")}
          action={
            <button
              type="button"
              onClick={openCode}
              className={cn(PILL, "h-10 bg-surface-secondary px-4 text-sm hover:bg-surface-tertiary")}
            >
              <KeyRoundIcon className="size-4" />
              {t("Ingresar código")}
            </button>
          }
        >
          {t(
            "No hay instancias públicas en este momento. Si te pasaron un código, ingrésalo para ver la tuya.",
          )}
        </EmptyState>
      </main>
    );
  }

  return (
    <main className="pieces flex min-w-0 flex-1 flex-col justify-end gap-6 px-6 pb-5 [@media(max-height:36rem)]:gap-4">
      <InstanceCover
        id={featured?.id}
        src={featured?.landscape}
        video={featured?.animation}
        darken={detailsOpen}
      />

      {featured ? (
        <Hero
          key={featured.id}
          instance={featured}
          open={detailsOpen}
          onToggle={() => setDetailsOpen((v) => !v)}
        />
      ) : null}

      <section aria-labelledby="shelf-title" className="flex flex-col gap-2.5">
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          <h2
            id="shelf-title"
            className="mr-1 font-brand text-xs tracking-[.16em] whitespace-nowrap text-muted uppercase"
          >
            {t("Instancias")} · {list.length}
          </h2>
          <button
            type="button"
            aria-expanded={searchOpen}
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            className={cn(
              PILL,
              searchOpen
                ? "bg-surface-tertiary text-foreground"
                : "bg-surface/80 text-muted hover:text-foreground",
            )}
          >
            <ListFilterIcon className="size-3.5" />
            {t("Buscar y filtrar")}
          </button>
          {searchOpen ? (
            <>
              <label className="flex h-8 min-w-0 items-center gap-2 bg-surface/80 px-2.5 outline -outline-offset-1 outline-separator focus-within:outline-foreground/40">
                <span className="sr-only">{t("Buscar instancias")}</span>
                <SearchIcon className="size-3.5 shrink-0 text-muted" />
                <input
                  autoFocus
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && closeSearch()}
                  placeholder={t("Buscar")}
                  className="w-32 min-w-0 bg-transparent text-xs outline-none placeholder:text-muted"
                />
                <button
                  type="button"
                  aria-label={t("Cerrar búsqueda")}
                  onClick={closeSearch}
                  className="cursor-pointer text-muted hover:text-foreground"
                >
                  <XIcon className="size-3.5" />
                </button>
              </label>
              <div
                role="radiogroup"
                aria-label={t("Mostrar")}
                className="flex h-8 bg-surface/80 p-[3px] outline -outline-offset-1 outline-separator"
              >
                {(["all", "installed"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={filter === value}
                    onClick={() => {
                      setFilter(value);
                      select(null);
                    }}
                    className={cn(
                      "cursor-pointer px-3 font-brand text-[11px] tracking-[.08em] uppercase transition-colors",
                      filter === value
                        ? "bg-surface-tertiary text-foreground"
                        : "text-muted hover:text-foreground",
                    )}
                  >
                    {value === "all" ? t("Todas") : t("Instaladas")}
                  </button>
                ))}
              </div>
            </>
          ) : null}
          <span data-tauri-drag-region className="flex-1" />
          <button
            type="button"
            onClick={openCode}
            className={cn(PILL, "bg-surface/80 text-muted hover:text-foreground")}
          >
            <KeyRoundIcon className="size-3.5" />
            {t("Ingresar código")}
          </button>
          <button
            type="button"
            aria-expanded={shelfOpen}
            aria-controls="shelf"
            onClick={() => setShelfOpen((v) => !v)}
            className={cn(PILL, "bg-surface/80 text-muted hover:text-foreground")}
          >
            {shelfOpen ? t("Ocultar") : t("Mostrar")}
            <Chevron className={cn("w-2.5 transition-transform", shelfOpen ? "rotate-180" : "rotate-0")} />
          </button>
        </div>

        {shelfOpen ? (
          <div id="shelf" className="flex">
            {!list.length && loading ? (
              <div
                role="status"
                aria-label={t("Cargando instancias")}
                className="flex flex-1 items-end justify-center gap-3 pt-3"
              >
                {[0.86, 1, 0.86].map((scale, i) => (
                  <span
                    key={i}
                    style={{ scale }}
                    className="silhouette h-[6.5rem] w-[13.5rem] origin-bottom [@media(max-height:36rem)]:h-20"
                  />
                ))}
              </div>
            ) : !list.length ? (
              <p className="flex h-[6.5rem] flex-1 items-center justify-center bg-surface/60 text-sm text-muted">
                {deferredQuery
                  ? t("No hay resultados para “{query}”.", { query: query.trim() })
                  : t("Todavía no instalaste ninguna. Elige una en «Todas».")}
              </p>
            ) : (
              <ul
                ref={shelfRef}
                aria-label={t("Instancias")}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                  e.preventDefault();
                  step(e.key === "ArrowRight" ? 1 : -1);
                }}
                // Sin desplazamiento propio (ni barra): solo se mueve para
                // centrar la elegida. La rueda y el touchpad van en useWheelSteps.
                className="relative flex min-w-0 flex-1 items-end gap-3 overflow-hidden px-[calc(50%-6.75rem)] pt-3 pb-1"
              >
                {list.map((instance) => (
                  <Card
                    key={instance.id}
                    instance={instance}
                    art={artOf(instance)}
                    isSelected={instance.id === featured?.id}
                    onSelect={() => select(instance.id)}
                    onError={markBroken}
                  />
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </section>
    </main>
  );
}
