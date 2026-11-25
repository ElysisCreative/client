import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Button,
  cn,
  Input,
  Spinner,
  Switch,
  Tabs,
  TextField,
  toast,
  useOverlayState,
  type Key,
} from "@heroui/react";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  CopyIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import type { Route } from "./+types/instance";
import { getRemoteInstance, useInstanceStore } from "~/stores/instanceStore";
import { EmptyState, Plate } from "~/components/brand";
import ConfirmDialog from "~/components/ConfirmDialog";
import InstanceAction from "~/components/InstanceAction";
import InstanceMedia from "~/components/InstanceMedia";
import InstanceRequirements from "~/components/InstanceRequirements";
import {
  GameSettingsRows,
  SettingRow,
  SettingsGroup,
  type GameSettings,
} from "~/components/settings";
import {
  loaderLabel,
  STATUS_LABELS,
  useInstanceStatus,
} from "~/utils/instanceStatus";
import { formatMb, mbFromString } from "~/utils/memory";

type SectionId = "overview" | "content" | "logs" | "settings";
type SettingsSaveStatus = "idle" | "saving" | "saved" | "error";

const SECTIONS = [
  { id: "overview", label: "Resumen" },
  { id: "content", label: "Contenido" },
  { id: "logs", label: "Registros" },
  { id: "settings", label: "Ajustes" },
] as const;

const MOD_SEARCH_FROM = 8;

function formatDate(value: string | null | undefined, empty: string) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return empty;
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
  const status = useInstanceStatus(id);
  const deleteDialog = useOverlayState();
  const [modToDelete, setModToDelete] = useState<InstalledMod | null>(null);
  const modDeleteDialog = useOverlayState();
  const [remote, setRemote] = useState<Instance | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId>("overview");
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [modQuery, setModQuery] = useState("");
  const [mods, setMods] = useState<InstalledMod[]>([]);
  const [modsLoading, setModsLoading] = useState(false);
  const [logs, setLogs] = useState<InstanceLogPayload[]>([]);
  const [logCount, setLogCount] = useState(0);
  const [systemRamMb, setSystemRamMb] = useState(8192);
  const [settings, setSettings] = useState<GameSettings | null>(null);
  const [settingsSaveStatus, setSettingsSaveStatus] =
    useState<SettingsSaveStatus>("idle");
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const terminalRef = useRef<HTMLDivElement>(null);
  const autoScrollLogs = useRef(true);
  const settingsRef = useRef<GameSettings | null>(null);
  const settingsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logVirtualizer = useVirtualizer({
    count: logs.length,
    getScrollElement: () => terminalRef.current,
    estimateSize: () => 20,
    overscan: 10,
  });

  const display = remote ?? installed;
  const loaderType = remote?.loader.type ?? installed?.loader_type;

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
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
  }, [id, installed?.id]);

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
    setLogs([]);
    setLogCount(0);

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
    terminal.scrollTo({ top: terminal.scrollHeight });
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

  const persistSettings = async (nextSettings: GameSettings) => {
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

  const queueSettingsSave = (nextSettings: GameSettings) => {
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    setSettingsSaveStatus("saving");
    if (settingsSaveTimer.current) clearTimeout(settingsSaveTimer.current);
    settingsSaveTimer.current = setTimeout(() => {
      settingsSaveTimer.current = null;
      void persistSettings(nextSettings);
    }, 400);
  };

  const updateSettings = (patch: Partial<GameSettings>) => {
    const current = settingsRef.current;
    if (!current) return;
    queueSettingsSave({ ...current, ...patch });
  };

  if (!display) {
    if (loading) {
      return (
        <main className="flex min-w-0 flex-1 items-center justify-center gap-3 text-muted">
          <Spinner size="sm" color="current" />
          Cargando instancia…
        </main>
      );
    }
    return (
      <main className="flex min-w-0 flex-1">
        <EmptyState
          error
          title="No encontramos esta instancia"
          action={
            <Button onPress={() => navigate("/")}>Volver al inicio</Button>
          }
        >
          Puede que el proveedor la haya quitado o que necesites un código.
        </EmptyState>
      </main>
    );
  }

  const enabledMods = mods.filter((mod) => mod.enabled).length;
  const query = modQuery.trim().toLocaleLowerCase();
  const shownMods = query
    ? mods.filter((mod) =>
        `${mod.name} ${mod.filename}`.toLocaleLowerCase().includes(query),
      )
    : mods;
  const busy = status !== "installed" || busyAction !== null;

  const facts: [string, string][] = [
    ["Minecraft", display.minecraft_version],
    [
      "Loader",
      [
        loaderLabel(loaderType),
        remote?.loader.build ?? installed?.loader_build,
      ]
        .filter((part) => part && part !== "latest")
        .join(" "),
    ],
    ...(remote
      ? ([
          [
            "Cuentas",
            remote.users.noPremium ? "Microsoft y offline" : "Solo Microsoft",
          ],
        ] as [string, string][])
      : []),
    ...(installed
      ? ([
          ["Java", installed.java_version || "Automático"],
          [
            "Memoria",
            `${formatMb(settings?.memoryMin ?? 512)} – ${formatMb(settings?.memoryMax ?? 2048)}`,
          ],
          ["Última partida", formatDate(installed.last_played, "Todavía no")],
          ["Instalada", formatDate(installed.created_at, "Sin datos")],
        ] as [string, string][])
      : []),
  ];

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="relative isolate flex shrink-0 flex-col justify-end gap-3 overflow-hidden bg-surface px-8 pt-16 pb-6 max-[60rem]:px-5 [@media(max-height:40rem)]:pt-13 [@media(max-height:40rem)]:pb-4">
        <InstanceMedia
          src={display.landscape}
          className="absolute inset-0 -z-20 size-full"
        />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgb(11_11_12/.95),rgb(11_11_12/.35)_75%),linear-gradient(90deg,rgb(11_11_12/.7),transparent_70%)]" />
        <Button
          variant="ghost"
          size="sm"
          className="absolute top-3 left-5 text-white/85 max-[60rem]:left-2"
          onPress={() => navigate(-1)}
        >
          <ArrowLeftIcon />
          Volver
        </Button>
        <div className="flex items-end justify-between gap-6">
          <div className="flex min-w-0 flex-col gap-3">
            <h1 className="line-clamp-2 font-brand text-[length:clamp(1.75rem,3.4vw,2.75rem)] leading-[1.05] text-balance text-white">
              {display.title}
            </h1>
            <Plate
              lead={STATUS_LABELS[status]}
              quiet={status === "available" || status === "installed"}
            >
              Minecraft {display.minecraft_version} · {loaderLabel(loaderType)}
            </Plate>
            {remote ? (
              <InstanceRequirements
                instance={remote}
                className="text-white/90"
              />
            ) : null}
          </div>
          <div className="flex shrink-0 gap-2">
            {installed ? (
              <Button
                variant="secondary"
                isIconOnly
                aria-label="Abrir la carpeta de la instancia"
                className="size-14"
                onPress={() => void handleOpenFolder()}
              >
                <FolderOpenIcon className="size-5" />
              </Button>
            ) : null}
            <InstanceAction id={id} title={display.title} size="lg" />
          </div>
        </div>
      </header>

      {installed ? (
        <Tabs
          aria-label="Administrar instancia"
          variant="secondary"
          selectedKey={activeSection}
          onSelectionChange={(key: Key | null) => {
            if (key && SECTIONS.some((section) => section.id === key)) {
              setActiveSection(key as SectionId);
            }
          }}
          className="shrink-0"
        >
          <Tabs.ListContainer className="px-4 max-[60rem]:px-1">
            <Tabs.List>
              {SECTIONS.map((section) => (
                <Tabs.Tab
                  key={section.id}
                  id={section.id}
                  className="gap-2 font-brand text-[13px] font-normal tracking-[.06em] uppercase"
                >
                  {section.label}
                  {section.id === "logs" && logCount > 0 ? (
                    <span className="bg-default px-1.5 py-0.5 font-sans text-[11px] leading-none tracking-normal text-muted tabular-nums">
                      {logCount > 999 ? "999+" : logCount}
                    </span>
                  ) : null}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      ) : null}

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col px-8 pt-6 max-[60rem]:px-5",
          activeSection === "logs" && installed
            ? "pb-6"
            : "overflow-y-auto pb-8",
        )}
      >
        {!installed || activeSection === "overview" ? (
          <div className="grid max-w-5xl grid-cols-2 gap-x-12 gap-y-8 max-[52rem]:grid-cols-1">
            <section aria-labelledby="facts-title">
              <h2 id="facts-title" className="mb-3 font-brand text-lg">
                Ficha técnica
              </h2>
              <dl>
                {facts.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex justify-between gap-6 border-b border-separator py-2.5 text-sm"
                  >
                    <dt className="shrink-0 text-muted">{label}</dt>
                    <dd className="truncate tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {installed ? (
              <section aria-labelledby="maintenance-title">
                <h2
                  id="maintenance-title"
                  className="mb-3 font-brand text-lg"
                >
                  Mantenimiento
                </h2>
                <div className="flex flex-col gap-1.5">
                  {(
                    [
                      [
                        "instance",
                        "Archivos de la instancia",
                        "Restaura mods y configuraciones administradas. Puede reemplazar cambios locales; tus mundos no se tocan.",
                      ],
                      [
                        "minecraft",
                        "Archivos de Minecraft",
                        "Comprueba el juego, el loader, las librerías y Java.",
                      ],
                    ] as const
                  ).map(([scope, label, description]) => (
                    <SettingRow
                      key={scope}
                      label={label}
                      description={description}
                    >
                      <Button
                        size="sm"
                        variant="secondary"
                        isDisabled={busy}
                        isPending={busyAction === `verify-${scope}`}
                        onPress={() =>
                          void runAction(`verify-${scope}`, () =>
                            useInstanceStore
                              .getState()
                              .checkAndOnlyInstall(scope, id),
                          )
                        }
                      >
                        Verificar
                      </Button>
                    </SettingRow>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {installed && activeSection === "content" ? (
          <section
            aria-label="Contenido instalado"
            className="flex max-w-5xl flex-1 flex-col"
          >
            <div className="mb-3 flex items-center gap-2">
              <p className="mr-auto text-sm text-muted">
                {mods.length > 0
                  ? `${mods.length} ${mods.length === 1 ? "mod" : "mods"}${enabledMods < mods.length ? `, ${mods.length - enabledMods} sin activar` : ""}`
                  : null}
              </p>
              {mods.length >= MOD_SEARCH_FROM ? (
                <TextField
                  aria-label="Buscar mods"
                  value={modQuery}
                  onChange={setModQuery}
                  className="relative w-56"
                >
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted" />
                  <Input placeholder="Buscar" className="w-full pl-9" />
                </TextField>
              ) : null}
              <Button
                variant="tertiary"
                isIconOnly
                aria-label="Actualizar lista de mods"
                isDisabled={modsLoading}
                onPress={() => void loadMods()}
              >
                <RefreshCwIcon className={cn(modsLoading && "animate-spin")} />
              </Button>
            </div>

            {mods.length === 0 ? (
              modsLoading ? (
                <p className="m-auto flex items-center gap-3 text-sm text-muted">
                  <Spinner size="sm" color="current" />
                  Leyendo contenido…
                </p>
              ) : (
                <EmptyState
                  title="No hay mods instalados"
                  action={
                    <Button
                      variant="secondary"
                      onPress={() => void handleOpenFolder()}
                    >
                      <FolderOpenIcon />
                      Abrir carpeta
                    </Button>
                  }
                >
                  Podés agregar archivos a mano en la carpeta de la instancia.
                </EmptyState>
              )
            ) : shownMods.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted">
                No hay resultados para “{modQuery.trim()}”.
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {shownMods.map((mod) => {
                  const isBusy = busyAction === `mod:${mod.filename}`;
                  return (
                    <li
                      key={mod.filename}
                      className="flex items-center gap-4 bg-surface py-2 pr-2 pl-3"
                    >
                      {mod.icon_url ? (
                        <img
                          src={mod.icon_url}
                          alt=""
                          className="size-9 shrink-0 object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="grid size-9 shrink-0 place-items-center bg-surface-tertiary font-brand text-sm text-muted uppercase"
                        >
                          {mod.name.slice(0, 1)}
                        </span>
                      )}
                      <div
                        className={cn(
                          "min-w-0 flex-1",
                          !mod.enabled && "opacity-60",
                        )}
                      >
                        <p className="truncate text-sm">{mod.name}</p>
                        <p className="truncate text-xs text-muted">
                          {mod.filename}
                        </p>
                      </div>
                      <Switch
                        aria-label={`${mod.enabled ? "Desactivar" : "Activar"} ${mod.name}`}
                        isSelected={mod.enabled}
                        isDisabled={isBusy}
                        onChange={(enabled) =>
                          void handleToggleMod(mod, enabled)
                        }
                      >
                        <Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch.Content>
                      </Switch>
                      <Button
                        variant="ghost"
                        isIconOnly
                        aria-label={`Eliminar ${mod.name}`}
                        isDisabled={isBusy}
                        className="text-muted hover:text-danger-soft-foreground"
                        onPress={() => {
                          setModToDelete(mod);
                          modDeleteDialog.open();
                        }}
                      >
                        <Trash2Icon />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}

        {installed && activeSection === "logs" ? (
          <section
            aria-label="Registros en vivo"
            className="relative flex min-h-0 flex-1 flex-col"
          >
            <div
              ref={terminalRef}
              onScroll={handleLogsScroll}
              className="selectable min-h-0 flex-1 overflow-auto bg-surface p-4 font-mono text-xs leading-[1.65] text-foreground/85"
              role="log"
              aria-live="off"
            >
              {logs.length === 0 ? (
                <p className="grid h-full place-items-center font-sans text-sm text-muted">
                  {isRunning
                    ? "Esperando nuevos mensajes…"
                    : "Iniciá la instancia para ver sus registros."}
                </p>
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
                        className="absolute top-0 left-0 grid w-full grid-cols-[3.25rem_minmax(0,1fr)] gap-2.5 break-words whitespace-pre-wrap"
                        style={{
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        <span
                          className={cn(
                            "uppercase",
                            entry.type === "warn"
                              ? "text-warning"
                              : entry.type === "error" ||
                                  entry.type === "fatal"
                                ? "text-danger-soft-foreground"
                                : "text-muted",
                          )}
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
            {logs.length > 0 ? (
              <div className="absolute right-4 bottom-4 flex gap-1.5">
                {showScrollToBottom ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={handleScrollToBottom}
                  >
                    <ArrowDownIcon />
                    Ir al final
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => void handleCopyLogs()}
                >
                  <CopyIcon />
                  Copiar
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}

        {installed && activeSection === "settings" && settings ? (
          <div className="-mt-6 max-w-5xl">
            <SettingsGroup
              id="instance-game"
              title="Juego"
              description={
                <>
                  Reemplazan los ajustes generales solo en esta instancia.
                  <span aria-live="polite" className="mt-2 block">
                    {settingsSaveStatus === "saving"
                      ? "Guardando…"
                      : settingsSaveStatus === "saved"
                        ? "Guardado"
                        : settingsSaveStatus === "error"
                          ? "No se pudo guardar"
                          : null}
                  </span>
                </>
              }
            >
              <GameSettingsRows
                value={settings}
                systemRamMb={systemRamMb}
                onChange={updateSettings}
                onMemoryPreview={(memory) => {
                  const current = settingsRef.current;
                  if (!current) return;
                  settingsRef.current = { ...current, ...memory };
                  setSettings(settingsRef.current);
                }}
              />
            </SettingsGroup>
            <SettingsGroup id="instance-remove" title="Eliminar">
              <SettingRow
                label="Eliminar esta instancia"
                description="Borra del disco la instancia y todos sus datos, incluidos los mundos."
              >
                <Button
                  variant="danger-soft"
                  size="sm"
                  onPress={deleteDialog.open}
                >
                  <Trash2Icon />
                  Eliminar
                </Button>
              </SettingRow>
            </SettingsGroup>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        state={deleteDialog}
        title={`¿Eliminar ${display.title}?`}
        confirm="Eliminar instancia"
        onConfirm={() => {
          void useInstanceStore.getState().remove(id);
          navigate("/biblioteca");
        }}
      >
        Se borran del disco la instancia y todos sus datos, incluidos los mundos.
        Esta acción no se puede deshacer.
      </ConfirmDialog>
      <ConfirmDialog
        state={modDeleteDialog}
        title={`¿Eliminar ${modToDelete?.name ?? ""}?`}
        confirm="Eliminar mod"
        onConfirm={() =>
          modToDelete && void handleDeleteMod(modToDelete.filename)
        }
      >
        El archivo {modToDelete?.filename} se borra de la instancia.
      </ConfirmDialog>
    </main>
  );
}
