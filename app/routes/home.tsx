import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router";
import { useInstanceStore } from "~/stores/instanceStore";
import {
  PROVIDERS_LIST,
  PROVIDERS,
  type ProviderId,
} from "~/data/providers.data";
import {
  Button,
  Input,
  Label,
  ListBox,
  Select,
  Spinner,
  Tabs,
  TextField,
  type Key,
} from "@heroui/react";
import {
  CircleAlertIcon,
  DownloadIcon,
  LoaderCircleIcon,
  MegaphoneIcon,
  PlusCircleIcon,
  PlayIcon,
  SearchIcon,
  SettingsIcon,
  SquareIcon,
} from "lucide-react";

type InstanceStatus =
  | "available"
  | "installed"
  | "installing"
  | "launching"
  | "running";

const STATUS_LABELS: Record<InstanceStatus, string> = {
  available: "Disponible",
  installed: "Instalada",
  installing: "Instalando",
  launching: "Iniciando",
  running: "En ejecución",
};

type HomeTab = "available" | "installed";

function mapInstalledInstances(
  installed: Map<string, InstalledInstance>,
  remoteIds: Set<string>,
): (InstalledInstance & { animation: string; landscape: string })[] {
  const mapped: (InstalledInstance & {
    animation: string;
    landscape: string;
  })[] = [];

  for (const item of installed.values()) {
    if (remoteIds.has(item.id)) continue;
    mapped.push({
      ...item,
      animation: "",
      landscape: item.landscape ?? item.icon ?? "",
    });
  }

  mapped.sort((a, b) => {
    const at = a.last_played ? new Date(a.last_played).getTime() : 0;
    const bt = b.last_played ? new Date(b.last_played).getTime() : 0;
    return bt - at;
  });

  return mapped;
}

function getFeaturedInstance(
  instances: Instance[],
  installed: Map<string, InstalledInstance>,
) {
  let latest: Instance | undefined;
  let latestTime = -1;

  for (const instance of instances) {
    const local = installed.get(instance.id);
    if (!local) continue;

    const playedAt = local.last_played
      ? new Date(local.last_played).getTime()
      : -1;
    if (playedAt > latestTime) {
      latest = instance;
      latestTime = playedAt;
    }
  }

  return (
    latest ??
    instances.find((instance) => installed.has(instance.id)) ??
    instances[0]
  );
}

function getStatus(
  id: string,
  installed: Map<string, InstalledInstance>,
  installing: Set<string>,
  pendingLaunch: string[],
  running: string[],
): InstanceStatus {
  if (running.includes(id)) return "running";
  if (pendingLaunch.includes(id)) return "launching";
  if (installing.has(id)) return "installing";
  if (installed.has(id)) return "installed";
  return "available";
}

export default function Home() {
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement>(null);
  const tabScrollTop = useRef<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [installing, setInstalling] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase());

  const remoteInstances = useInstanceStore((state) => state.remote);
  const installedInstances = useInstanceStore((state) => state.installed);
  const provider = useInstanceStore((state) => state.provider);
  const loading = useInstanceStore((state) => state.loading);
  const pendingLaunch = useInstanceStore((state) => state.pendingLaunch);
  const running = useInstanceStore((state) => state.running);

  const [tab, setTab] = useState<HomeTab>("available");

  const remoteIds = new Set(remoteInstances.map((instance) => instance.id));
  const installedOnlyList = mapInstalledInstances(installedInstances, remoteIds);

  const fallbackFeatured = getFeaturedInstance(
    remoteInstances,
    installedInstances,
  );
  const availableFeatured =
    remoteInstances.find((instance) => instance.id === selectedId) ??
    fallbackFeatured;
  const installedFeatured =
    installedOnlyList.find((instance) => instance.id === selectedId) ??
    installedOnlyList[0];

  const catalog =
    tab === "installed"
      ? installedOnlyList
      : remoteInstances;
  const featured =
    tab === "installed"
      ? installedFeatured
      : availableFeatured;
  const filteredInstances = deferredQuery
    ? catalog.filter((instance) =>
        instance.title.toLocaleLowerCase().includes(deferredQuery),
      )
    : catalog;
  const providerName = PROVIDERS.get(provider)?.name ?? "Proveedor";
  const providerEmpty = !loading && remoteInstances.length === 0;

  useEffect(() => {
    useInstanceStore.getState().reload(useInstanceStore.getState().provider);
  }, []);

  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleHoverSelect = (id: string) => {
    if (id === featured.id) return;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = null;
      setSelectedId(id);
    }, 250);
  };
  const cancelHoverSelect = () => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };

  useEffect(() => cancelHoverSelect, []);

  useLayoutEffect(() => {
    if (tabScrollTop.current === null) return;
    mainRef.current?.scrollTo({ top: tabScrollTop.current, behavior: "instant" });
    tabScrollTop.current = null;
  }, [tab]);

  const handleProviderChange = (value: Key | null) => {
    if (value === "stackedhost-promo") {
      window.open("https://stackedhost.com", "_blank", "noopener,noreferrer");
      return;
    }
    if (PROVIDERS.has((value as ProviderId) || "")) {
      setSelectedId(null);
      setQuery("");
      useInstanceStore.getState().reload(value as ProviderId);
    }
  };

  const handleTabChange = (value: Key | null) => {
    if (value !== "available" && value !== "installed") return;
    tabScrollTop.current = mainRef.current?.scrollTop ?? null;
    setTab(value);
    setSelectedId(null);
    setQuery("");
  };

  const handlePrimaryAction = async (instance: { id: string }) => {
    const status = getStatus(
      instance.id,
      installedInstances,
      installing,
      pendingLaunch,
      running,
    );

    if (status === "running" || status === "launching") return;
    if (status === "installed") {
      await useInstanceStore.getState().launch(instance.id);
      return;
    }

    setInstalling((current) => new Set(current).add(instance.id));
    try {
      await useInstanceStore.getState().install(instance.id);
    } finally {
      setInstalling((current) => {
        const next = new Set(current);
        next.delete(instance.id);
        return next;
      });
    }
  };

  return (
    <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto">
      <header className="flex items-center justify-between gap-4 px-4 py-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-brand font-bold uppercase text-accent xl:text-2xl">
            Elysis Client
          </h1>
          <p className="sr-only">Página principal: catálogo de instancias</p>
        </div>
        <div className="flex items-center gap-2">
          {loading ? (
            <span role="status" aria-label="Actualizando instancias">
              <Spinner size="sm" color="current" className="text-muted" />
            </span>
          ) : null}
          <Select
            aria-label="Seleccionar proveedor de instancias"
            placeholder="Selecciona un proveedor"
            value={provider}
            onChange={handleProviderChange}
            className="w-48 shrink-0"
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {PROVIDERS_LIST.map((item) => (
                  <ListBox.Item
                    key={item.id}
                    id={item.id}
                    textValue={item.name}
                  >
                    <div className="flex items-center gap-1.5">
                      {item.icon ? <item.icon className="size-4" /> : null}
                      <Label>{item.name}</Label>
                    </div>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
                <ListBox.Item
                  id="stackedhost-promo"
                  textValue="StackedHost"
                  className="data-[selected=true]:hidden"
                >
                  <div
                    role="separator"
                    className="-mx-1 mb-1 border-t border-divider"
                  />
                  <div className="flex items-center gap-1.5">
                    <MegaphoneIcon className="size-4 text-warning" />
                    <Label className="text-xs text-muted">
                      ¿Quieres tu propio proveedor?
                    </Label>
                  </div>
                </ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
        </div>
      </header>

      <div className="space-y-5 px-4 pb-8">
        {providerEmpty ? (
          <div className="flex h-[clamp(12.5rem,60vh,34rem)] min-h-50 [@media(max-height:40rem)]:h-50 items-center justify-center gap-5 overflow-hidden rounded-2xl bg-surface p-5">
            <img
              src="/images/mascot/crys/zzz.png"
              alt=""
              className="size-40 object-contain"
            />
            <div className="max-w-sm">
              <p className="text-lg font-semibold">Todo tranqui por acá</p>
              <p className="mt-1 text-sm text-muted">
                Este proveedor no tiene instancias para mostrar todavía.
              </p>
            </div>
          </div>
        ) : tab === "installed" && !featured ? (
          <div className="flex h-[clamp(12.5rem,60vh,34rem)] min-h-50 [@media(max-height:40rem)]:h-50 items-center justify-center gap-5 overflow-hidden rounded-2xl bg-surface p-5">
            <img
              src="/images/mascot/crys/zzz.png"
              alt=""
              className="size-40 object-contain"
            />
            <div className="max-w-sm">
              <p className="text-lg font-semibold">Nada instalado aún</p>
              <p className="mt-1 text-sm text-muted">
                Instalá una instancia desde la pestaña Disponibles y aparece
                acá.
              </p>
            </div>
          </div>
        ) : loading && remoteInstances.length === 0 ? (
          <div className="h-[clamp(12.5rem,60vh,34rem)] min-h-50 [@media(max-height:40rem)]:h-50 flex items-end overflow-hidden rounded-2xl bg-surface p-5">
            <p className="text-sm font-semibold text-muted">
              Cargando instancias…
            </p>
          </div>
        ) : featured ? (
          <section
            className="h-[clamp(12.5rem,60vh,34rem)] min-h-50 [@media(max-height:40rem)]:h-50 group relative isolate overflow-hidden rounded-2xl bg-surface"
            aria-labelledby="featured-instance-title"
          >
            <video
              key={featured.id}
              src={featured.animation || undefined}
              poster={featured.landscape}
              autoPlay
              loop
              muted
              playsInline
              aria-hidden="true"
              className="absolute inset-0 -z-20 size-full animate-hero-media-in object-cover"
            />
            <div className="absolute inset-0 -z-10 bg-[linear-gradient(45deg,rgba(0,0,0,0.80)_0%,rgba(0,0,0,0.42)_45%,rgba(0,0,0,0.04)_82%)]" />

            <div className="flex h-full max-w-xl flex-col items-start justify-end p-5 xl:p-7">
              {(() => {
                const status = getStatus(
                  featured.id,
                  installedInstances,
                  installing,
                  pendingLaunch,
                  running,
                );
                const isBusy =
                  status === "installing" ||
                  status === "launching" ||
                  status === "running";

                return (
                  <>
                    <h2
                      id="featured-instance-title"
                      className="max-w-full truncate text-2xl font-semibold tracking-tight text-white xl:text-4xl"
                    >
                      {featured.title}
                    </h2>
                    <p className="mt-1 text-xs font-medium text-white/70">
                      {providerName}
                    </p>
                    <div className="mt-4 flex items-center gap-2">
                      <Button
                        variant="primary"
                        size="lg"
                        isDisabled={isBusy}
                        onPress={() => handlePrimaryAction(featured)}
                        className="min-w-32 font-semibold data-[disabled=true]:opacity-90"
                      >
                        {status === "available" ? (
                          <DownloadIcon className="size-4" />
                        ) : status === "launching" ||
                          status === "installing" ? (
                          <LoaderCircleIcon className="size-4 animate-spin" />
                        ) : status === "running" ? (
                          <SquareIcon className="size-4 fill-current" />
                        ) : (
                          <PlayIcon className="size-4 fill-current" />
                        )}
                        {status === "available"
                          ? "Instalar"
                          : status === "installing"
                            ? "Instalando…"
                          : status === "launching"
                            ? "Iniciando…"
                            : status === "running"
                              ? "En ejecución"
                              : "Jugar"}
                      </Button>
                      {status === "installed" || status === "running" ? (
                        <Button
                          variant="secondary"
                          size="lg"
                          onPress={() => navigate(`/instance/${featured.id}`)}
                          className="bg-black/45 text-white"
                        >
                          <SettingsIcon className="size-4" />
                          Opciones
                        </Button>
                      ) : null}
                    </div>
                  </>
                );
              })()}
            </div>
          </section>
        ) : null}

        {providerEmpty ? (
          <div className="flex min-h-52 items-center justify-center gap-5 rounded-2xl border border-border bg-surface/40 p-6">
            <img
              src="/images/mascot/crys/zzz.png"
              alt=""
              className="size-32 object-contain"
            />
            <div className="max-w-sm">
              <CircleAlertIcon className="mb-2 size-5 text-muted" />
              <p className="text-sm font-semibold">
                No se encontraron instancias
              </p>
              <p className="mt-1 text-xs text-muted">
                El proveedor seleccionado no devolvió ninguna instancia.
              </p>
            </div>
          </div>
        ) : (
          <section aria-labelledby="instances-heading">
            <div className="mb-6 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2
                  id="instances-heading"
                  className="text-sm font-semibold uppercase tracking-[0.12em]"
                >
                  Instancias
                </h2>
                <Tabs
                  aria-label="Tipo de instancias"
                  selectedKey={tab}
                  onSelectionChange={handleTabChange}
                  className="mt-1 w-fit"
                >
                  <Tabs.List aria-label="Tipo de instancias">
                    <Tabs.Tab id="available">
                      Disponibles
                      <Tabs.Indicator />
                    </Tabs.Tab>
                    <Tabs.Tab id="installed">
                      Instaladas
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  </Tabs.List>
                </Tabs>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <TextField
                  aria-label="Buscar instancias"
                  value={query}
                  onChange={setQuery}
                  className="w-52 shrink-0 xl:w-64"
                >
                  <div className="relative">
                    <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted" />
                    <Input placeholder="Buscar" className="w-full pl-9" />
                  </div>
                </TextField>
                <Button
                  variant="tertiary"
                  size="sm"
                  onPress={() =>
                    window.dispatchEvent(new Event("open-instance-code"))
                  }
                >
                  <PlusCircleIcon className="size-4" />
                  Ingresar código
                </Button>
              </div>
            </div>

            {filteredInstances.length === 0 ? (
              <div className="flex min-h-52 items-center justify-center rounded-2xl border border-dashed border-border">
                <p className="text-sm text-muted">
                  No hay resultados para “{query.trim()}”.
                </p>
              </div>
            ) : (
              <ul
                className="grid grid-cols-[repeat(auto-fill,minmax(min(15rem,100%),1fr))] gap-6 xl:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]"
                onMouseLeave={cancelHoverSelect}
              >
                {filteredInstances.map((instance) => {
                  const status = getStatus(
                    instance.id,
                    installedInstances,
                    installing,
                    pendingLaunch,
                    running,
                  );
                  const isSelected = featured.id === instance.id;
                  const isBusy =
                    status === "installing" ||
                    status === "launching" ||
                    status === "running";

                  return (
                    <li
                      key={instance.id}
                      className="instance-btn relative cursor-pointer [--instance-btn-radius:1rem]"
                      data-selected={isSelected}
                      onMouseEnter={() => handleHoverSelect(instance.id)}
                      onMouseLeave={cancelHoverSelect}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("button")) return;
                        setSelectedId(instance.id);
                      }}
                    >
                      <article
                        className="relative overflow-hidden rounded-2xl border border-border bg-surface transition-[background-color,border-color,scale] duration-150 active:scale-[0.97] data-[selected=true]:bg-surface-secondary"
                        data-selected={isSelected}
                        data-installed={status !== "available"}
                      >
                        <div
                          className="relative block overflow-hidden"
                        >
                          <img
                            src={instance.landscape}
                            alt=""
                            loading="lazy"
                            className="aspect-video w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(0,0,0,0.58),transparent_55%)]" />
                        </div>

                        <div className="flex min-w-0 items-center gap-3 p-3">
                          <button
                            type="button"
                            className="min-w-0 flex-1 cursor-pointer text-left outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-focus"
                            onClick={() => setSelectedId(instance.id)}
                          >
                            <span className="block truncate text-sm font-semibold">
                              {instance.title}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted">
                              {isSelected ? "Seleccionada" : providerName}
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            {status !== "available" ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                isIconOnly
                                aria-label={`Opciones de ${instance.title}`}
                                onPress={() => navigate(`/instance/${instance.id}`)}
                              >
                                <SettingsIcon className="size-4" />
                              </Button>
                            ) : null}
                            <Button
                              variant={status === "available" ? "secondary" : "primary"}
                              size="sm"
                              isDisabled={isBusy}
                              onPress={() => handlePrimaryAction(instance)}
                              className="shrink-0 font-semibold data-[disabled=true]:opacity-80"
                            >
                              {status === "available" ? (
                                <DownloadIcon className="size-3.5" />
                              ) : status === "launching" ||
                                status === "installing" ? (
                                <LoaderCircleIcon className="size-3.5 animate-spin" />
                              ) : (
                                <PlayIcon className="size-3.5" />
                              )}
                              {status === "available"
                                ? "Instalar"
                                : status === "installing"
                                  ? "Instalando"
                                : status === "launching"
                                  ? "Iniciando"
                                  : status === "running"
                                    ? "Jugando"
                                    : "Jugar"}
                            </Button>
                          </div>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
