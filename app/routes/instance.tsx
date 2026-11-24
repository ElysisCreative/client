import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AlertDialog,
  Avatar,
  Button,
  Description,
  Label,
  NumberField,
  Slider,
  Switch,
  Tabs,
  toast,
  type Key,
} from "@heroui/react";
import {
  ActivityIcon,
  ArrowBigDownIcon,
  BoxesIcon,
  CopyIcon,
  FolderOpenIcon,
  Gamepad2Icon,
  LoaderCircleIcon,
  MemoryStickIcon,
  PlayIcon,
  RefreshCwIcon,
  Settings2Icon,
  SquareIcon,
  TerminalIcon,
  Trash2Icon,
  WrenchIcon,
} from "lucide-react";
import type { Route } from "./+types/instance";
import { getRemoteInstance, useInstanceStore } from "~/stores/instanceStore";

type SectionId = "overview" | "content" | "logs" | "settings";
type SettingsSaveStatus = "idle" | "saving" | "saved" | "error";

interface InstanceSettings {
  width: number;
  height: number;
  fullscreen: boolean;
  memoryMin: number;
  memoryMax: number;
}

const SECTIONS = [
  { id: "overview", label: "Resumen", icon: ActivityIcon },
  { id: "content", label: "Contenido", icon: BoxesIcon },
  { id: "logs", label: "Registros", icon: TerminalIcon },
  { id: "settings", label: "Ajustes", icon: Settings2Icon },
] as const;

const LOADER_LABELS: Partial<Record<LoaderType, string>> = {
  fabric: "Fabric",
  forge: "Forge",
  neoforge: "NeoForge",
  quilt: "Quilt",
  legacyfabric: "Legacy Fabric",
};

function mbFromString(value: string | null | undefined, fallback: number) {
  const match = value?.trim().match(/^(\d+)([kmg]?)$/i);
  if (!match) return fallback;

  const amount = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  if (unit === "g") return amount * 1024;
  if (unit === "k") return Math.max(1, Math.ceil(amount / 1024));
  if (!unit) return Math.max(1, Math.ceil(amount / 1024 / 1024));
  return amount;
}

function formatDate(value?: string | null) {
  if (!value) return "Nunca";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Nunca";
  return new Intl.DateTimeFormat("es", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function InstanceManager({ params }: Route.ComponentProps) {
  const id = params.id;
  const navigate = useNavigate();
  const installed = useInstanceStore((state) => state.installed.get(id));
  const isRunning = useInstanceStore((state) => state.running.includes(id));
  const isLaunching = useInstanceStore((state) =>
    state.pendingLaunch.includes(id),
  );
  const isStopping = useInstanceStore((state) =>
    state.pendingStop.includes(id),
  );
  const [remote, setRemote] = useState<Instance | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId>("overview");
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [mods, setMods] = useState<InstalledMod[]>([]);
  const [modsLoading, setModsLoading] = useState(false);
  const [logs, setLogs] = useState<InstanceLogPayload[]>([]);
  const [logCount, setLogCount] = useState(0);
  const [systemRamMb, setSystemRamMb] = useState(8192);
  const [settings, setSettings] = useState<InstanceSettings | null>(null);
  const [settingsSaveStatus, setSettingsSaveStatus] =
    useState<SettingsSaveStatus>("idle");
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const terminalRef = useRef<HTMLDivElement>(null);
  const autoScrollLogs = useRef(true);
  const settingsRef = useRef<InstanceSettings | null>(null);
  const settingsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logVirtualizer = useVirtualizer({
    count: logs.length,
    getScrollElement: () => terminalRef.current,
    estimateSize: () => 20,
    overscan: 10,
  });

  const display = remote ?? installed;
  const loaderType = remote?.loader.type ?? installed?.loader_type;
  const loaderBuild = remote?.loader.build ?? installed?.loader_build;

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setLogs([]);
      setLogCount(0);
      try {
        const current = useInstanceStore.getState().installed.get(id);
        const [remoteResult, localResult, config, ramBytes] = await Promise.all([
          getRemoteInstance(id).catch((error) => {
            console.error("getRemoteInstance failed", error);
            return null;
          }),
          current
            ? Promise.resolve<InstalledInstance[] | null>(null)
            : invoke<InstalledInstance[]>("list_instances").catch((error) => {
                console.error("list_instances failed", error);
                return null;
              }),
          invoke<Config>("get_config").catch((error) => {
            console.error("get_config failed", error);
            return null;
          }),
          invoke<number>("get_system_ram").catch((error) => {
            console.error("get_system_ram failed", error);
            return 0;
          }),
        ]);
        if (cancelled) return;

        if (localResult) {
          useInstanceStore.setState({
            installed: new Map(localResult.map((instance) => [instance.id, instance])),
          });
        }

        const local = current ?? localResult?.find((instance) => instance.id === id);
        const gameDefaults = config?.game_default ?? {
          width: 854,
          height: 480,
          fullscreen: false,
          memory_min: "512M",
          memory_max: "2048M",
        };
        setRemote(remoteResult);
        setSystemRamMb(
          ramBytes > 0 ? Math.max(512, Math.floor(ramBytes / 1024 / 1024)) : 8192,
        );

        if (local) {
          setSettings({
            width: local.width ?? gameDefaults.width,
            height: local.height ?? gameDefaults.height,
            fullscreen: local.fullscreen ?? gameDefaults.fullscreen,
            memoryMin: mbFromString(
              local.memory_min,
              mbFromString(gameDefaults.memory_min, 512),
            ),
            memoryMax: mbFromString(
              local.memory_max,
              mbFromString(gameDefaults.memory_max, 2048),
            ),
          });
        }
      } catch (error) {
        console.error("Failed to load instance manager", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (activeSection !== "logs" || !terminalRef.current) return;
    if (autoScrollLogs.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
    setShowScrollToBottom(!autoScrollLogs.current);
  }, [activeSection, logCount]);

  useEffect(() => {
    if (settings) settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    listen<InstanceLogPayload>("instance-log", (event) => {
      if (event.payload.instanceId !== id) return;
      setLogCount((count) => count + 1);
       setLogs((current) => [...current, event.payload]);
    }).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [id]);

  const loadMods = async () => {
    setModsLoading(true);
    try {
      const installedMods = await invoke<InstalledMod[]>("get_installed_mods", {
        instanceId: id,
        projectType: "mod",
      });
      setMods(installedMods);
    } catch (error) {
      console.error(error);
      toast.danger("No se pudo leer el contenido", {
        description: "Revisá la carpeta de mods y volvé a intentar.",
      });
    } finally {
      setModsLoading(false);
    }
  };

  useEffect(() => {
    if (activeSection === "content" && installed) void loadMods();
  }, [activeSection, id, installed?.id]);

  const runAction = async (name: string, action: () => Promise<unknown>) => {
    setBusyAction(name);
    try {
      await action();
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyLogs = async () => {
    try {
      await navigator.clipboard.writeText(
        logs.map((entry) => `[${entry.type.toUpperCase()}] ${entry.content}`).join("\n"),
      );
      toast.success("Registros copiados");
    } catch (error) {
      console.error("No se pudieron copiar los registros", error);
      toast.danger("No se pudieron copiar los registros");
    }
  };

  const handleLogsScroll = () => {
    const terminal = terminalRef.current;
    if (!terminal) return;

    const atBottom =
      terminal.scrollHeight - terminal.scrollTop - terminal.clientHeight <= 24;
    autoScrollLogs.current = atBottom;
    setShowScrollToBottom(!atBottom);
  };

  const handleScrollToBottom = () => {
    const terminal = terminalRef.current;
    if (!terminal) return;

    autoScrollLogs.current = true;
    terminal.scrollTo({ top: terminal.scrollHeight, behavior: "smooth" });
    setShowScrollToBottom(false);
  };

  const handleOpenFolder = async () => {
    try {
      await invoke("open_instance_folder", { id });
    } catch (error) {
      console.error(error);
      toast.danger("No se pudo abrir la carpeta");
    }
  };

  const handleToggleMod = async (mod: InstalledMod, enabled: boolean) => {
    await runAction(`mod:${mod.filename}`, async () => {
      try {
        await invoke("toggle_mod", {
          instanceId: id,
          filename: mod.filename,
          enabled,
        });
        await loadMods();
      } catch (error) {
        console.error(error);
        toast.danger("No se pudo cambiar el estado del mod");
      }
    });
  };

  const handleDeleteMod = async (filename: string) => {
    await runAction(`mod:${filename}`, async () => {
      try {
        await invoke("delete_mod", { instanceId: id, filename });
        await loadMods();
      } catch (error) {
        console.error(error);
        toast.danger("No se pudo eliminar el mod");
      }
    });
  };

  const persistSettings = async (nextSettings: InstanceSettings) => {
    setSettingsSaveStatus("saving");
    try {
      const updated = await invoke<InstalledInstance>(
        "update_instance_settings",
        {
          instanceId: id,
          width: nextSettings.width,
          height: nextSettings.height,
          fullscreen: nextSettings.fullscreen,
          memoryMinMb: nextSettings.memoryMin,
          memoryMaxMb: nextSettings.memoryMax,
        },
      );
      const next = new Map(useInstanceStore.getState().installed);
      next.set(updated.id, updated);
      useInstanceStore.setState({ installed: next });
      setSettingsSaveStatus("saved");
    } catch (error) {
      console.error(error);
      setSettingsSaveStatus("error");
      toast.danger("No se pudieron guardar los ajustes", {
        description: String(error),
      });
    }
  };

  const queueSettingsSave = (nextSettings: InstanceSettings) => {
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    setSettingsSaveStatus("saving");
    if (settingsSaveTimer.current) clearTimeout(settingsSaveTimer.current);
    settingsSaveTimer.current = setTimeout(() => {
      settingsSaveTimer.current = null;
      void persistSettings(nextSettings);
    }, 400);
  };

  const updateSettings = (patch: Partial<InstanceSettings>) => {
    const current = settingsRef.current;
    if (!current) return;
    queueSettingsSave({ ...current, ...patch });
  };

  if (loading && !display) {
    return (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted">
        <LoaderCircleIcon className="size-5 animate-spin text-accent" />
        <p>Cargando administración…</p>
      </main>
    );
  }

  if (!display) {
    return (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted">
        <img src="/images/mascot/crys/zzz.png" alt="" className="size-40" />
        <p>No se encontró la instancia.</p>
        <Button variant="secondary" onPress={() => navigate("/")}>
          Volver al inicio
        </Button>
      </main>
    );
  }

  if (!installed) {
    return (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted">
        <Avatar size="lg">
          <Avatar.Image src={display.icon ?? undefined} />
          <Avatar.Fallback>{display.title.slice(0, 2)}</Avatar.Fallback>
        </Avatar>
        <h1 className="text-xl font-semibold">{display.title}</h1>
        <p>Instalá esta instancia para poder jugarla y administrarla.</p>
        <div className="flex gap-2">
          <Button variant="secondary" onPress={() => navigate("/")}>
            Volver al inicio
          </Button>
          <Button
            variant="primary"
            isPending={installing}
            onPress={async () => {
              setInstalling(true);
              try {
                await useInstanceStore.getState().install(id);
              } finally {
                setInstalling(false);
              }
            }}
          >
            Instalar
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-w-0 flex-1 overflow-y-auto p-4">
      <header className="relative isolate min-h-[8.5rem] overflow-hidden rounded-2xl bg-surface text-white [@media(max-height:40rem)]:min-h-28">
        {display.landscape ? (
          <img
            src={display.landscape}
            alt=""
            className="absolute inset-0 -z-20 size-full object-cover"
          />
        ) : null}
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(0,0,0,0.86),rgba(0,0,0,0.48)_58%,rgba(0,0,0,0.22)),linear-gradient(0deg,rgba(0,0,0,0.64),transparent_68%)]" />
        <div className="absolute bottom-5 left-5 flex max-w-[calc(100%-15rem)] items-center gap-3.5 max-[52rem]:max-w-[calc(100%-11rem)] [@media(max-height:40rem)]:bottom-4">
          <Avatar
            size="lg"
            className="shrink-0 shadow-[0_0.5rem_1.5rem_rgb(0_0_0/0.28)]"
          >
            <Avatar.Image src={display.icon ?? undefined} />
            <Avatar.Fallback>{display.title.slice(0, 2)}</Avatar.Fallback>
          </Avatar>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight xl:text-2xl">
              {display.title}
            </h1>
            <p className="mt-1 truncate text-xs text-white/70 xl:text-sm">
              Minecraft {display.minecraft_version}
              {loaderType ? ` · ${LOADER_LABELS[loaderType] ?? loaderType}` : ""}
              {loaderBuild ? ` ${loaderBuild}` : ""}
            </p>
          </div>
        </div>
        <div className="absolute right-5 bottom-5 flex gap-2 [@media(max-height:40rem)]:bottom-4">
          <Button
            variant={isRunning ? "danger" : "primary"}
            size="lg"
            isDisabled={isLaunching || isStopping}
            className="data-[disabled=true]:opacity-100"
            onPress={() =>
              void runAction(isRunning ? "stop" : "launch", () =>
                isRunning
                  ? useInstanceStore.getState().stop(id)
                  : useInstanceStore.getState().launch(id),
              )
            }
          >
            {isLaunching || isStopping ? (
              <LoaderCircleIcon className="size-4 animate-spin" />
            ) : isRunning ? (
              <SquareIcon className="size-4 fill-current" />
            ) : (
              <PlayIcon className="size-4 fill-current" />
            )}
            {isLaunching
              ? "Iniciando…"
              : isStopping
                ? "Deteniendo…"
                : isRunning
                  ? "Detener"
                  : "Jugar"}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            isIconOnly
            aria-label="Abrir carpeta de la instancia"
            className="max-[52rem]:hidden"
            onPress={() => void handleOpenFolder()}
          >
            <FolderOpenIcon className="size-4" />
          </Button>
        </div>
      </header>

      <div className="mt-4 grid grid-cols-[10.5rem_minmax(0,1fr)] gap-5 max-[52rem]:grid-cols-1">
        <Tabs
          aria-label="Administrar instancia"
          selectedKey={activeSection}
          onSelectionChange={(key: Key | null) => {
            if (key && SECTIONS.some((section) => section.id === key)) {
              setActiveSection(key as SectionId);
            }
          }}
          className="sticky top-0 self-start max-[52rem]:static max-[52rem]:z-10 max-[52rem]:overflow-x-auto"
        >
          <Tabs.List className="flex-col gap-1 max-[52rem]:flex-row">
            {SECTIONS.map((section) => (
              <Tabs.Tab
                key={section.id}
                id={section.id}
                className="w-full justify-start gap-2 rounded-xl max-[52rem]:w-auto max-[52rem]:flex-1 max-[52rem]:shrink-0"
              >
                <section.icon className="size-4" />
                {section.label}
                {section.id === "logs" && logCount > 0 ? (
                  <span className="ml-auto min-w-5 rounded-full bg-surface-tertiary px-1.5 py-0.5 text-center text-[0.625rem] text-muted tabular-nums">
                    {logCount > 999 ? "+999" : logCount}
                  </span>
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>

        <div className="min-w-0 px-1 pt-1">
          {activeSection === "overview" ? (
            <div className="flex flex-col gap-8">
              <section aria-labelledby="instance-status-title">
                <div className="mb-4">
                  <div>
                    <h2
                      id="instance-status-title"
                      className="text-base font-[650] tracking-[-0.015em]"
                    >
                      Estado de la instancia
                    </h2>
                    <p className="mt-1 text-xs text-muted">
                      Información local y estado de ejecución.
                    </p>
                  </div>
                </div>
                <dl className="grid grid-cols-2 border-t border-separator">
                  <div className="min-w-0 border-b border-separator py-3.5 pr-4">
                    <dt className="text-[0.6875rem] text-muted">Última partida</dt>
                    <dd className="mt-1 truncate text-[0.8125rem] font-semibold tabular-nums">
                      {formatDate(installed.last_played)}
                    </dd>
                  </div>
                  <div className="min-w-0 border-b border-l border-separator py-3.5 pl-4">
                    <dt className="text-[0.6875rem] text-muted">Instalada</dt>
                    <dd className="mt-1 truncate text-[0.8125rem] font-semibold tabular-nums">
                      {formatDate(installed.created_at)}
                    </dd>
                  </div>
                  <div className="min-w-0 border-b border-separator py-3.5 pr-4">
                    <dt className="text-[0.6875rem] text-muted">Memoria</dt>
                    <dd className="mt-1 truncate text-[0.8125rem] font-semibold tabular-nums">
                      {settings?.memoryMin ?? 512}–{settings?.memoryMax ?? 2048} MB
                    </dd>
                  </div>
                  <div className="min-w-0 border-b border-l border-separator py-3.5 pl-4">
                    <dt className="text-[0.6875rem] text-muted">Java</dt>
                    <dd className="mt-1 truncate text-[0.8125rem] font-semibold tabular-nums">
                      {installed.java_version || "Automático"}
                    </dd>
                  </div>
                </dl>
              </section>

              <section aria-labelledby="maintenance-title">
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <h2
                      id="maintenance-title"
                      className="text-base font-[650] tracking-[-0.015em]"
                    >
                      Mantenimiento
                    </h2>
                    <p className="mt-1 text-xs text-muted">
                      Revisá la instalación sin perder tus mundos.
                    </p>
                  </div>
                </div>
                <div className="border-t border-separator">
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-separator py-3">
                    <WrenchIcon className="size-5 text-muted" />
                    <span className="flex min-w-0 flex-col">
                      <strong className="text-[0.8125rem] font-semibold">
                        Archivos de la instancia
                      </strong>
                      <small className="truncate text-[0.6875rem] text-muted">
                        Restaura mods y configuraciones administradas.
                      </small>
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      isDisabled={busyAction !== null}
                      onPress={() =>
                        void runAction("repair-instance", () =>
                          useInstanceStore
                            .getState()
                            .checkAndOnlyInstall("instance", id),
                        )
                      }
                    >
                      {busyAction === "repair-instance" ? (
                        <LoaderCircleIcon className="size-4 animate-spin" />
                      ) : (
                        <RefreshCwIcon className="size-4" />
                      )}
                      Verificar
                    </Button>
                  </div>
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-separator py-3">
                    <Gamepad2Icon className="size-5 text-muted" />
                    <span className="flex min-w-0 flex-col">
                      <strong className="text-[0.8125rem] font-semibold">
                        Archivos de Minecraft
                      </strong>
                      <small className="truncate text-[0.6875rem] text-muted">
                        Comprueba juego, loader, librerías y Java.
                      </small>
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      isDisabled={busyAction !== null}
                      onPress={() =>
                        void runAction("repair-minecraft", () =>
                          useInstanceStore
                            .getState()
                            .checkAndOnlyInstall("minecraft", id),
                        )
                      }
                    >
                      {busyAction === "repair-minecraft" ? (
                        <LoaderCircleIcon className="size-4 animate-spin" />
                      ) : (
                        <RefreshCwIcon className="size-4" />
                      )}
                      Verificar
                    </Button>
                  </div>
                </div>
              </section>

              <section className="flex items-center justify-between gap-4 border-t border-danger/35 pt-4">
                <div>
                  <h2 className="text-base font-[650] tracking-[-0.015em]">
                    Remover instancia
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Remueve esta instancia junto con todos sus datos.
                  </p>
                </div>
                <AlertDialog>
                  <Button variant="danger-soft" size="sm">
                    <Trash2Icon className="size-4" />
                    Eliminar
                  </Button>
                  <AlertDialog.Backdrop>
                    <AlertDialog.Container>
                      <AlertDialog.Dialog className="sm:max-w-md">
                        <AlertDialog.Header>
                          <AlertDialog.Heading>
                            ¿Eliminar {display.title}?
                          </AlertDialog.Heading>
                        </AlertDialog.Header>
                        <AlertDialog.Body>
                          Esta acción no se puede deshacer. Se eliminarán la
                          instancia y todos sus datos locales.
                        </AlertDialog.Body>
                        <AlertDialog.Footer>
                          <Button slot="close" variant="tertiary">
                            Cancelar
                          </Button>
                          <Button
                            slot="close"
                            variant="danger"
                            onPress={() => {
                              void useInstanceStore.getState().remove(id);
                              navigate("/");
                            }}
                          >
                            Eliminar instancia
                          </Button>
                        </AlertDialog.Footer>
                      </AlertDialog.Dialog>
                    </AlertDialog.Container>
                  </AlertDialog.Backdrop>
                </AlertDialog>
              </section>
            </div>
          ) : null}

          {activeSection === "content" ? (
            <section aria-labelledby="content-title">
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h2
                    id="content-title"
                    className="text-base font-[650] tracking-[-0.015em]"
                  >
                    Contenido instalado
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Mods detectados en la carpeta local de esta instancia.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  isIconOnly
                  aria-label="Actualizar lista de mods"
                  isDisabled={modsLoading}
                  onPress={() => void loadMods()}
                >
                  <RefreshCwIcon
                    className={`size-4 ${modsLoading ? "animate-spin" : ""}`}
                  />
                </Button>
              </div>

              {modsLoading && mods.length === 0 ? (
                <div className="flex min-h-68 flex-col items-center justify-center gap-2.5 border-t border-separator text-center text-muted">
                  <LoaderCircleIcon className="size-5 animate-spin" />
                  <p>Leyendo contenido…</p>
                </div>
              ) : mods.length === 0 ? (
                <div className="flex min-h-68 flex-col items-center justify-center gap-2.5 border-t border-separator text-center text-muted">
                  <BoxesIcon className="size-9" />
                  <h3 className="text-[0.9375rem] font-[650] text-foreground">
                    No hay mods instalados
                  </h3>
                  <p className="max-w-96 text-xs">
                    Podés agregar archivos manualmente desde la carpeta local.
                  </p>
                  <Button variant="secondary" onPress={() => void handleOpenFolder()}>
                    <FolderOpenIcon className="size-4" />
                    Abrir carpeta
                  </Button>
                </div>
              ) : (
                <ul className="border-t border-separator">
                  {mods.map((mod) => {
                    const isBusy = busyAction === `mod:${mod.filename}`;
                    return (
                      <li
                        key={mod.filename}
                        className="flex items-center gap-3 border-b border-separator py-2.5"
                      >
                        <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-[0.65rem] bg-surface-secondary text-muted">
                          {mod.icon_url ? (
                            <img src={mod.icon_url} alt="" className="size-full object-cover" />
                          ) : (
                            <BoxesIcon className="size-4" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{mod.name}</p>
                          <p className="truncate text-xs text-muted">{mod.filename}</p>
                        </div>
                        <Switch
                          aria-label={`${mod.enabled ? "Desactivar" : "Activar"} ${mod.name}`}
                          isSelected={mod.enabled}
                          isDisabled={isBusy}
                          onChange={(enabled) => void handleToggleMod(mod, enabled)}
                        >
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch>
                        <AlertDialog>
                          <Button
                            size="sm"
                            variant="ghost"
                            isIconOnly
                            aria-label={`Eliminar ${mod.name}`}
                            isDisabled={isBusy}
                          >
                            {isBusy ? (
                              <LoaderCircleIcon className="size-4 animate-spin" />
                            ) : (
                              <Trash2Icon className="size-4" />
                            )}
                          </Button>
                          <AlertDialog.Backdrop>
                            <AlertDialog.Container>
                              <AlertDialog.Dialog className="sm:max-w-md">
                                <AlertDialog.Header>
                                  <AlertDialog.Icon status="danger" />
                                  <AlertDialog.Heading>
                                    ¿Eliminar {mod.name}?
                                  </AlertDialog.Heading>
                                </AlertDialog.Header>
                                <AlertDialog.Body>
                                  El archivo {mod.filename} se borrará de la instancia.
                                </AlertDialog.Body>
                                <AlertDialog.Footer>
                                  <Button slot="close" variant="tertiary">
                                    Cancelar
                                  </Button>
                                  <Button
                                    slot="close"
                                    variant="danger"
                                    onPress={() => void handleDeleteMod(mod.filename)}
                                  >
                                    Eliminar
                                  </Button>
                                </AlertDialog.Footer>
                              </AlertDialog.Dialog>
                            </AlertDialog.Container>
                          </AlertDialog.Backdrop>
                        </AlertDialog>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          {activeSection === "logs" ? (
            <section className="min-h-0" aria-labelledby="logs-title">
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h2
                    id="logs-title"
                    className="text-base font-[650] tracking-[-0.015em]"
                  >
                    Registros en vivo
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={logs.length === 0}
                    onPress={() => void handleCopyLogs()}
                  >
                    <CopyIcon className="size-4" />
                    Copiar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={!showScrollToBottom}
                    onPress={handleScrollToBottom}
                  >
                    <ArrowBigDownIcon className="size-4" />
                    Ir al final
                  </Button>
                </div>
              </div>
              <div className="rounded-xl bg-surface p-3">
                <div
                  ref={terminalRef}
                  onScroll={handleLogsScroll}
                  className="logs-selectable min-h-80 max-h-[calc(100vh-18rem)] overflow-auto rounded-lg bg-black p-3.5 font-mono text-[0.6875rem] leading-[1.6] text-[oklch(83%_0.015_27.44)]"
                  role="log"
                  aria-live="polite"
                >
                  {logs.length === 0 ? (
                    <div className="flex min-h-72 flex-col items-center justify-center gap-2.5 text-center text-muted">
                      <TerminalIcon className="size-7" />
                      <p>{isRunning ? "Esperando nuevos mensajes…" : "Iniciá la instancia para ver sus registros."}</p>
                    </div>
                  ) : (
                    <div
                      className="relative w-full"
                      style={{ height: logVirtualizer.getTotalSize() }}
                    >
                      {logVirtualizer.getVirtualItems().map((virtualRow) => {
                        const entry = logs[virtualRow.index];

                        return (
                          <p
                            key={virtualRow.key}
                            data-index={virtualRow.index}
                            ref={logVirtualizer.measureElement}
                            className="absolute top-0 left-0 grid w-full grid-cols-[3.25rem_minmax(0,1fr)] gap-2.5 whitespace-pre-wrap break-words"
                            style={{
                              transform: `translateY(${virtualRow.start}px)`,
                            }}
                          >
                            <span
                              className={`text-[0.625rem] uppercase ${entry.type === "warn" ? "text-warning" : entry.type === "error" || entry.type === "fatal" ? "text-danger" : "text-muted"}`}
                            >
                              {entry.type}
                            </span>
                            {entry.content}
                          </p>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          ) : null}

          {activeSection === "settings" && settings ? (
            <section aria-labelledby="settings-title">
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h2
                    id="settings-title"
                    className="text-base font-[650] tracking-[-0.015em]"
                  >
                    Ajustes de ejecución
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Estos valores reemplazan la configuración general.
                  </p>
                </div>
                <span className="text-xs text-muted" aria-live="polite">
                  {settingsSaveStatus === "saving"
                    ? "Guardando…"
                    : settingsSaveStatus === "saved"
                      ? "Guardado"
                      : settingsSaveStatus === "error"
                        ? "No se pudo guardar"
                        : null}
                </span>
              </div>

              <div className="flex flex-col gap-4 border-t border-separator py-5">
                <div className="flex items-start gap-3">
                  <Gamepad2Icon className="mt-0.5 size-5 text-accent" />
                  <div>
                    <h3 className="text-sm font-[650]">Ventana del juego</h3>
                    <p className="mt-0.5 text-xs text-muted">
                      Resolución inicial y modo de pantalla.
                    </p>
                  </div>
                </div>
                <Switch
                  isSelected={settings.fullscreen}
                  onChange={(fullscreen) => updateSettings({ fullscreen })}
                  className="justify-between"
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    Pantalla completa
                  </Switch.Content>
                  <Description>Ignora la resolución al iniciar.</Description>
                </Switch>
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    minValue={640}
                    step={1}
                    value={settings.width}
                    isDisabled={settings.fullscreen}
                    onChange={(width) => updateSettings({ width })}
                  >
                    <Label>Ancho</Label>
                    <NumberField.Group>
                      <NumberField.DecrementButton />
                      <NumberField.Input />
                      <NumberField.IncrementButton />
                    </NumberField.Group>
                  </NumberField>
                  <NumberField
                    minValue={480}
                    step={1}
                    value={settings.height}
                    isDisabled={settings.fullscreen}
                    onChange={(height) => updateSettings({ height })}
                  >
                    <Label>Alto</Label>
                    <NumberField.Group>
                      <NumberField.DecrementButton />
                      <NumberField.Input />
                      <NumberField.IncrementButton />
                    </NumberField.Group>
                  </NumberField>
                </div>
              </div>

              <div className="flex flex-col gap-4 border-t border-separator py-5">
                <div className="flex items-start gap-3">
                  <MemoryStickIcon className="mt-0.5 size-5 text-accent" />
                  <div>
                    <h3 className="text-sm font-[650]">Memoria asignada</h3>
                    <p className="mt-0.5 text-xs text-muted">
                      Rango mínimo y máximo disponible para Java.
                    </p>
                  </div>
                </div>
                <Slider
                  minValue={512}
                  maxValue={systemRamMb}
                  step={256}
                  value={[settings.memoryMin, settings.memoryMax]}
                  formatOptions={{ style: "unit", unit: "megabyte" }}
                  onChange={(value) => {
                    const [memoryMin, memoryMax] = value as number[];
                    const next = settingsRef.current;
                    if (!next) return;
                    settingsRef.current = { ...next, memoryMin, memoryMax };
                    setSettings(settingsRef.current);
                  }}
                  onChangeEnd={(value) => {
                    const [memoryMin, memoryMax] = value as number[];
                    updateSettings({ memoryMin, memoryMax });
                  }}
                >
                  <div className="flex justify-between gap-4">
                    <Label>Rango mín. – máx.</Label>
                    <Slider.Output />
                  </div>
                  <Slider.Track>
                    {({ state }) => (
                      <>
                        <Slider.Fill />
                        {state.values.map((_, index) => (
                          <Slider.Thumb key={index} index={index} />
                        ))}
                      </>
                    )}
                  </Slider.Track>
                </Slider>
                <Description>RAM detectada: {systemRamMb} MB</Description>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </main>
  );
}
