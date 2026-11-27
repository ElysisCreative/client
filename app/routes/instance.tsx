import { dateLocale, plural, t } from "~/i18n";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import {
  Button,
  cn,
  Input,
  ListBox,
  Select,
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
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import type { Route } from "./+types/instance";
import { getRemoteInstance, useInstanceStore } from "~/stores/instanceStore";
import { useInstanceLogs } from "~/stores/logStore";
import { EmptyState } from "~/components/brand";
import ConfirmDialog from "~/components/ConfirmDialog";
import InstanceCover from "~/components/InstanceCover";
import InstanceRequirements from "~/components/InstanceRequirements";
import {
  GameSettingsRows,
  SettingRow,
  SettingsGroup,
  type GameSettings,
} from "~/components/settings";
import {
  formatPlayTime,
  loaderLabel,
  STATUS_LABELS,
  useInstanceStatus,
} from "~/utils/instanceStatus";
import { formatMb, mbFromString } from "~/utils/memory";

type SectionId = "overview" | "content" | "logs" | "settings";

/** Clave del selector de Registros para la sesión en vivo (no es un archivo). */
const LIVE_LOGS = "\0live";

type InstanceLogFile = { name: string; size: number; modified: number };

const formatFileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : formatMb(Math.round((bytes / 1024 / 1024) * 10) / 10);

type SettingsSaveStatus = "idle" | "saving" | "saved" | "error";

const SECTIONS = [
  { id: "overview", label: t("Resumen") },
  { id: "content", label: t("Contenido") },
  { id: "logs", label: t("Registros") },
  { id: "settings", label: t("Ajustes") },
] as const;

const MOD_SEARCH_FROM = 8;
/** Con modpacks de cientos de mods, dibujar todos a la vez trababa la pestaña. */
const MODS_PER_PAGE = 25;

function formatDate(value: string | null | undefined, empty: string) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return empty;
  return new Intl.DateTimeFormat(dateLocale, {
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
  const [modPage, setModPage] = useState(0);
  // La primera pestaña entra con la pantalla; las siguientes, con un fundido corto.
  const tabChanged = useRef(false);
  const [mods, setMods] = useState<InstalledMod[]>([]);
  const [modsLoading, setModsLoading] = useState(false);
  const liveLogs = useInstanceLogs(id);
  // Qué se ve en Registros: la sesión en vivo o un archivo de `logs/`.
  const [logSource, setLogSource] = useState<string>(LIVE_LOGS);
  const [logFiles, setLogFiles] = useState<InstanceLogFile[]>([]);
  const [fileLogs, setFileLogs] = useState<InstanceLogPayload[] | null>(null);
  const logs = logSource === LIVE_LOGS ? liveLogs : (fileLogs ?? []);
  const logCount = liveLogs.length;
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
  }, [activeSection, logs.length]);

  useEffect(() => {
    if (settings) settingsRef.current = settings;
  }, [settings]);

  useEffect(() => setLogSource(LIVE_LOGS), [id]);

  // Archivos de `logs/`: se releen al abrir la pestaña y cuando el juego se
  // abre o se cierra (Minecraft rota `latest.log` al arrancar).
  useEffect(() => {
    if (activeSection !== "logs" || !installed) return;
    let cancelled = false;
    invoke<InstanceLogFile[]>("list_instance_logs", { id })
      .then((files) => {
        if (!cancelled) setLogFiles(files);
      })
      .catch((error) => console.error("list_instance_logs failed", error));
    return () => {
      cancelled = true;
    };
  }, [activeSection, id, installed?.id, isRunning]);

  useEffect(() => {
    autoScrollLogs.current = true;
    if (logSource === LIVE_LOGS) {
      setFileLogs(null);
      return;
    }
    let cancelled = false;
    setFileLogs(null);
    invoke<InstanceLogPayload[]>("read_instance_log", { id, name: logSource })
      .then((lines) => {
        if (!cancelled) setFileLogs(lines);
      })
      .catch((error) => {
        console.error("read_instance_log failed", error);
        if (cancelled) return;
        toast.danger(t("No se pudo leer el archivo de registros"), {
          description: String(error),
        });
        setLogSource(LIVE_LOGS);
      });
    return () => {
      cancelled = true;
    };
  }, [id, logSource]);

  const loadMods = async () => {
    setModsLoading(true);
    try {
      const installedMods = await invoke<InstalledMod[]>("get_installed_mods", {
        instanceId: id,
        projectType: "mod",
      });
      setMods(
        installedMods.sort((a, b) =>
          a.name.localeCompare(b.name, dateLocale, {
            sensitivity: "base",
            numeric: true,
          }),
        ),
      );
    } catch (error) {
      console.error(error);
      toast.danger(t("No se pudo leer el contenido"), {
        description: t("Revisa la carpeta de mods y vuelve a intentarlo."),
      });
    } finally {
      setModsLoading(false);
    }
  };

  useEffect(() => setModPage(0), [id]);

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
      toast.success(t("Registros copiados"));
    } catch (error) {
      console.error("No se pudieron copiar los registros", error);
      toast.danger(t("No se pudieron copiar los registros"));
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
      toast.danger(t("No se pudo abrir la carpeta"));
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
        toast.danger(t("No se pudo cambiar el estado del mod"));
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
        toast.danger(t("No se pudo eliminar el mod"));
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
      toast.danger(t("No se pudieron guardar los ajustes"), {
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
        <main className="screen-in flex min-w-0 flex-1 items-center justify-center gap-3 text-muted">
          <Spinner size="sm" color="current" />
          {t("Cargando instancia…")}
        </main>
      );
    }
    return (
      <main className="screen-in flex min-w-0 flex-1">
        <EmptyState
          error
          title={t("No encontramos esta instancia")}
          action={
            <Button onPress={() => navigate("/")}>{t("Volver al inicio")}</Button>
          }
        >
          {t("Puede que el proveedor la haya quitado o que necesites un código.")}
        </EmptyState>
      </main>
    );
  }

  const enabledMods = mods.filter((mod) => mod.enabled).length;
  const query = modQuery.trim().toLocaleLowerCase();
  const matchingMods = query
    ? mods.filter((mod) =>
        `${mod.name} ${mod.filename}`.toLocaleLowerCase().includes(query),
      )
    : mods;
  const modPages = Math.max(1, Math.ceil(matchingMods.length / MODS_PER_PAGE));
  const page = Math.min(modPage, modPages - 1);
  const shownMods = matchingMods.slice(
    page * MODS_PER_PAGE,
    (page + 1) * MODS_PER_PAGE,
  );
  const goToModPage = (next: number) => {
    setModPage(next);
    document.getElementById("installed-content")?.scrollIntoView({ block: "start" });
  };
  const busy = status !== "installed" || busyAction !== null;

  const facts: [string, string][] = [
    ["Minecraft", display.minecraft_version],
    [
      t("Cargador"),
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
            t("Cuentas"),
            remote.users.noPremium ? t("Microsoft y offline") : t("Solo Microsoft"),
          ],
        ] as [string, string][])
      : []),
    ...(installed
      ? ([
          ["Java", installed.java_version || t("Automático")],
          [
            t("Memoria"),
            `${formatMb(settings?.memoryMin ?? 512)} – ${formatMb(settings?.memoryMax ?? 2048)}`,
          ],
          [t("Última partida"), formatDate(installed.last_played, t("Todavía no"))],
          [t("Tiempo jugado"), formatPlayTime(installed.play_time_secs)],
          [t("Instalada"), formatDate(installed.created_at, t("Sin datos"))],
        ] as [string, string][])
      : []),
  ];

  return (
    <main
      className={cn(
        "pieces flex min-w-0 flex-1 flex-col",
        // Los registros llenan la pantalla; el resto se desplaza entero.
        installed && activeSection === "logs" ? "" : "overflow-y-auto",
      )}
    >
      <InstanceCover
        id={id}
        src={display.landscape}
        video={remote?.animation}
        dim
      />
      <header className="relative flex shrink-0 flex-col items-center gap-3 px-8 pt-5 pb-5 text-center max-[60rem]:px-5 [@media(max-height:40rem)]:pb-3">
        <Button
          variant="ghost"
          size="sm"
          className="absolute top-3 left-5 text-foreground/85 max-[60rem]:left-2"
          onPress={() => navigate(-1)}
        >
          <ArrowLeftIcon />
          {t("Volver")}
        </Button>
        <p
          className={cn(
            "mt-6 font-brand text-xs tracking-[.16em] uppercase",
            status === "available" ? "text-muted" : "text-accent-bright",
          )}
        >
          {status === "installed" && installed?.last_played
            ? t("Última partida: {date}", { date: formatDate(installed.last_played, "") })
            : STATUS_LABELS[status]}
        </p>
        <h1 className="line-clamp-2 max-w-3xl font-brand text-[length:clamp(1.75rem,3.4vw,2.75rem)] leading-[1.08] tracking-[.03em] text-balance [text-shadow:0_2px_24px_rgb(5_5_6/.8)]">
          {display.title}
        </h1>
        <p className="flex flex-wrap justify-center gap-1.5 text-xs font-medium tabular-nums">
          <span className="corte-placa bg-default/85 py-1.5 pr-5 pl-2.5">
            Minecraft {display.minecraft_version}
          </span>
          <span className="corte-placa bg-default/85 py-1.5 pr-5 pl-2.5">
            {loaderLabel(loaderType)}
          </span>
        </p>
        {remote ? (
          <InstanceRequirements
            instance={remote}
            className="justify-center text-foreground/90"
          />
        ) : null}
      </header>

      {installed ? (
        <Tabs
          aria-label={t("Administrar instancia")}
          variant="secondary"
          selectedKey={activeSection}
          onSelectionChange={(key: Key | null) => {
            if (key && SECTIONS.some((section) => section.id === key)) {
              tabChanged.current = true;
              setActiveSection(key as SectionId);
            }
          }}
          className="shrink-0 items-center"
        >
          <Tabs.ListContainer className="w-fit max-w-full bg-background/70 px-1 outline -outline-offset-1 outline-separator">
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

      {/* La primera pestaña entra como una pieza más de la pantalla; al cambiar
          de pestaña (`key`), la nueva entra con un fundido corto, sin esperar. */}
      <div
        key={activeSection}
        data-quick-enter={tabChanged.current ? "" : undefined}
        className={cn(
          tabChanged.current && "screen-in",
          "mx-auto flex w-full max-w-[56rem] flex-1 flex-col px-8 pt-5 max-[60rem]:px-5",
          // Los registros llenan el alto visible (min-h-0); el resto no se
          // achica, así su relleno inferior queda antes de la barra de JUGAR.
          activeSection === "logs" && installed ? "min-h-0 pb-6" : "shrink-0 pb-8",
        )}
      >
        {!installed || activeSection === "overview" ? (
          <div className="panel flex w-full flex-col gap-7 px-7 py-6 max-[52rem]:px-5">
            <section aria-label={t("Ficha técnica")}>
              <dl className="grid grid-cols-2 gap-x-14 max-[44rem]:grid-cols-1">
                {facts.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex justify-between gap-6 border-b border-separator py-3 text-sm"
                  >
                    <dt className="shrink-0 text-muted">{label}</dt>
                    <dd className="truncate font-medium tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {installed ? (
              <section aria-labelledby="maintenance-title">
                <h2
                  id="maintenance-title"
                  className="font-brand text-xs tracking-[.16em] text-accent-bright uppercase"
                >
                  {t("Mantenimiento")}
                </h2>
                <p className="mt-1 mb-2 text-sm text-muted">
                  {t("Revisa la instalación sin tocar tus mundos.")}
                </p>
                <div className="flex flex-col divide-y divide-separator">
                  {(
                    [
                      [
                        "instance",
                        t("Archivos de la instancia"),
                        t(
                          "Restaura mods y configuraciones administradas. Puede reemplazar cambios locales; tus mundos no se tocan.",
                        ),
                      ],
                      [
                        "minecraft",
                        t("Archivos de Minecraft"),
                        t("Comprueba el juego, el cargador, las librerías y Java."),
                      ],
                    ] as const
                  ).map(([scope, label, description]) => (
                    <SettingRow
                      key={scope}
                      label={label}
                      description={description}
                      className="bg-transparent px-0"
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
                        {t("Verificar")}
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
            id="installed-content"
            aria-label={t("Contenido instalado")}
            className="flex w-full flex-1 flex-col"
          >
            <div className="mb-3 flex items-center gap-2">
              <p className="mr-auto text-sm text-muted">
                {mods.length > 0
                  ? plural(mods.length, "{count} mod", "{count} mods") +
                    (enabledMods < mods.length
                      ? t(", {count} sin activar", { count: mods.length - enabledMods })
                      : "")
                  : null}
              </p>
              {mods.length >= MOD_SEARCH_FROM ? (
                <TextField
                  aria-label={t("Buscar mods")}
                  value={modQuery}
                  onChange={(value) => {
                    setModQuery(value);
                    setModPage(0);
                  }}
                  className="relative w-56"
                >
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted" />
                  <Input placeholder={t("Buscar")} className="w-full pl-9" />
                </TextField>
              ) : null}
              <Button
                variant="tertiary"
                isIconOnly
                aria-label={t("Actualizar lista de mods")}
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
                  {t("Leyendo contenido…")}
                </p>
              ) : (
                <EmptyState
                  title={t("No hay mods instalados")}
                  action={
                    <Button
                      variant="secondary"
                      onPress={() => void handleOpenFolder()}
                    >
                      <FolderOpenIcon />
                      {t("Abrir carpeta")}
                    </Button>
                  }
                >
                  {t("Puedes agregar archivos a mano en la carpeta de la instancia.")}
                </EmptyState>
              )
            ) : shownMods.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted">
                {t("No hay resultados para “{query}”.", { query: modQuery.trim() })}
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
                        aria-label={t(mod.enabled ? "Desactivar {name}" : "Activar {name}", { name: mod.name })}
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
                        aria-label={t("Eliminar {name}", { name: mod.name })}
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
            {modPages > 1 ? (
              <nav
                aria-label={t("Páginas de mods")}
                className="mt-3 grid grid-cols-[8rem_minmax(0,1fr)_8rem] items-center gap-3"
              >
                <Button
                  variant="secondary"
                  isDisabled={page === 0}
                  onPress={() => goToModPage(page - 1)}
                >
                  <ChevronLeftIcon />
                  {t("Anterior")}
                </Button>
                <p className="text-center text-sm text-muted tabular-nums">
                  {t("{from}–{to} de {total}", {
                    from: page * MODS_PER_PAGE + 1,
                    to: page * MODS_PER_PAGE + shownMods.length,
                    total: matchingMods.length,
                  })}
                </p>
                <Button
                  variant="secondary"
                  isDisabled={page === modPages - 1}
                  onPress={() => goToModPage(page + 1)}
                >
                  {t("Siguiente")}
                  <ChevronRightIcon />
                </Button>
              </nav>
            ) : null}
          </section>
        ) : null}

        {installed && activeSection === "logs" ? (
          <section
            aria-label={t("Registros")}
            className="relative flex min-h-0 flex-1 flex-col gap-1.5"
          >
            <Select
              aria-label={t("Registros a mostrar")}
              className="w-72 max-w-full"
              selectedKey={logSource}
              onSelectionChange={(key) => {
                if (key !== null) setLogSource(String(key));
              }}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item id={LIVE_LOGS} textValue={t("Sesión actual")}>
                    {t("Sesión actual")}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                  {logFiles.map((file) => (
                    <ListBox.Item
                      key={file.name}
                      id={file.name}
                      textValue={file.name}
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{file.name}</span>
                        <span className="text-xs text-muted">
                          {new Date(file.modified).toLocaleString(dateLocale, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                          {" · "}
                          {formatFileSize(file.size)}
                        </span>
                      </span>
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
            <div
              ref={terminalRef}
              onScroll={handleLogsScroll}
              className="selectable min-h-0 flex-1 overflow-auto bg-surface p-4 font-mono text-xs leading-[1.65] text-foreground/85"
              role="log"
              aria-live="off"
            >
              {logSource !== LIVE_LOGS && fileLogs === null ? (
                <div className="grid h-full place-items-center">
                  <Spinner size="sm" />
                </div>
              ) : logs.length === 0 ? (
                <p className="grid h-full place-items-center font-sans text-sm text-muted">
                  {logSource !== LIVE_LOGS
                    ? t("El archivo está vacío.")
                    : isRunning
                      ? t("Esperando nuevos mensajes…")
                      : t("Inicia la instancia para ver sus registros.")}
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
                    {t("Ir al final")}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => void handleCopyLogs()}
                >
                  <CopyIcon />
                  {t("Copiar")}
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}

        {installed && activeSection === "settings" && settings ? (
          <div className="-mt-6 w-full">
            <SettingsGroup
              id="instance-game"
              title={t("Juego")}
              description={
                <>
                  {t("Reemplazan los ajustes generales solo en esta instancia.")}
                  <span aria-live="polite" className="mt-2 block">
                    {settingsSaveStatus === "saving"
                      ? t("Guardando…")
                      : settingsSaveStatus === "saved"
                        ? t("Guardado")
                        : settingsSaveStatus === "error"
                          ? t("No se pudo guardar")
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
            <SettingsGroup id="instance-remove" title={t("Eliminar")}>
              <SettingRow
                label={t("Eliminar esta instancia")}
                description={t(
                  "Borra del disco la instancia y todos sus datos, incluidos los mundos.",
                )}
              >
                <Button
                  variant="danger-soft"
                  size="sm"
                  onPress={deleteDialog.open}
                >
                  <Trash2Icon />
                  {t("Eliminar")}
                </Button>
              </SettingRow>
            </SettingsGroup>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        state={deleteDialog}
        title={t("¿Eliminar {title}?", { title: display.title })}
        confirm={t("Eliminar instancia")}
        onConfirm={() => {
          void useInstanceStore.getState().remove(id);
          navigate("/biblioteca");
        }}
      >
        {t(
          "Se borran del disco la instancia y todos sus datos, incluidos los mundos. Esta acción no se puede deshacer.",
        )}
      </ConfirmDialog>
      <ConfirmDialog
        state={modDeleteDialog}
        title={t("¿Eliminar {name}?", { name: modToDelete?.name ?? "" })}
        confirm={t("Eliminar mod")}
        onConfirm={() =>
          modToDelete && void handleDeleteMod(modToDelete.filename)
        }
      >
        {t("El archivo {file} se borra de la instancia.", {
          file: modToDelete?.filename ?? "",
        })}
      </ConfirmDialog>
    </main>
  );
}
