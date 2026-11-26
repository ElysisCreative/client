import { t } from "~/i18n";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { invoke } from "@tauri-apps/api/core";
import { Button, cn, toast } from "@heroui/react";
import {
  FolderIcon,
  RotateCwIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useUpdate } from "~/context/updateContext";
import {
  formatSpeed,
  useActivityStore,
  type Activity,
} from "~/stores/activityStore";
import { useInstanceStore } from "~/stores/instanceStore";
import { getFeatured, useLaunchTarget } from "~/stores/launchTargetStore";
import {
  formatLastPlayed,
  STATUS_LABELS,
  useActivity,
  useInstanceStatus,
} from "~/utils/instanceStatus";
import { runPrimaryAction } from "./InstanceAction";
import { WindowMark } from "./brand";
import BusyCube from "./BusyCube";

/** La instancia que juega la barra: la de la pantalla, o la elegida en Inicio. */
function useTargetId() {
  const location = useLocation();
  const selectedId = useLaunchTarget((s) => s.selectedId);
  // Sin catálogo cargado todavía (se pide en Inicio), sirve lo instalado.
  const fallback = useInstanceStore(
    (s) =>
      getFeatured<{ id: string }>(
        s.remote.length ? s.remote : [...s.installed.values()],
        s.installed,
      )?.id,
  );
  const routeId = location.pathname.startsWith("/instance/")
    ? decodeURIComponent(location.pathname.split("/")[2] ?? "")
    : null;
  return routeId || selectedId || fallback || null;
}

function useTitle(id: string | null) {
  return useInstanceStore((s) =>
    id
      ? (s.remote.find((i) => i.id === id)?.title ?? s.installed.get(id)?.title)
      : undefined,
  );
}

/** JUGAR: el único botón rojo fuerte de la app. */
function PlayButton({ id, title }: { id: string | null; title?: string }) {
  const status = useInstanceStatus(id ?? "");
  const activity = useActivity(id ?? "");
  const working =
    status === "installing" ||
    status === "verifying" ||
    status === "launching" ||
    status === "stopping";
  const running = status === "running";
  const progress =
    working && activity && !activity.indeterminate ? activity.value : null;
  const label = running
    ? t("Detener")
    : id && status === "available"
      ? t("Instalar")
      : t("Jugar");

  return (
    <button
      type="button"
      disabled={!id || working}
      aria-label={title ? `${working ? STATUS_LABELS[status] : label} ${title}` : label}
      onClick={() => id && runPrimaryAction(id, status)}
      className={cn(
        "corte-doble focus-inset relative flex h-12 w-60 cursor-pointer items-center justify-center gap-3 overflow-hidden transition-[background-color,translate] duration-200 ease-brand disabled:cursor-default",
        !id
          ? "bg-surface-tertiary text-muted"
          : running || working
            ? "bg-default text-foreground"
            : "bg-accent text-accent-foreground hover:bg-[#e3332f] full-motion:enabled:hover:-translate-y-0.5",
      )}
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-accent-bright" />
      {working ? (
        <>
          {progress !== null ? (
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 bg-accent-deep transition-[width] duration-300 ease-out"
              style={{ width: `${progress}%` }}
            />
          ) : null}
          <BusyCube className="text-foreground" />
          <span className="relative font-brand text-sm tracking-[.12em] uppercase">
            {STATUS_LABELS[status]}
          </span>
          {progress !== null ? (
            <span className="relative font-display text-sm tabular-nums">{progress}%</span>
          ) : null}
        </>
      ) : (
        <>
          {running ? <SquareIcon className="size-3.5 fill-current" /> : null}
          <span className="font-display text-xl tracking-[.16em] uppercase">{label}</span>
        </>
      )}
    </button>
  );
}

function ActivityLine({ id, activity }: { id: string; activity: Activity }) {
  const navigate = useNavigate();
  const title = useTitle(id);
  return (
    <button
      type="button"
      onClick={() => navigate(`/instance/${id}`)}
      className="focus-inset flex min-w-0 cursor-pointer flex-col items-start gap-0.5 text-left text-xs"
    >
      <span className="max-w-full truncate text-sm">{title ?? activity.label}</span>
      <span className="flex max-w-full gap-2 truncate text-muted tabular-nums">
        <span className="truncate">
          {activity.label}
          {activity.detail ? ` · ${activity.detail}` : ""}
        </span>
        {activity.indeterminate ? null : <span>{activity.value}%</span>}
        {activity.speed ? <span>{formatSpeed(activity.speed)}</span> : null}
      </span>
    </button>
  );
}

function RunningLine({ id }: { id: string }) {
  const navigate = useNavigate();
  const title = useTitle(id) ?? id;
  const stopping = useInstanceStore((s) => s.pendingStop.includes(id));
  return (
    <span className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={() => navigate(`/instance/${id}`)}
        className="focus-inset flex min-w-0 cursor-pointer items-center gap-2 text-sm"
      >
        <WindowMark className="w-1.5 shrink-0 text-success" />
        <span className="truncate">{title}</span>
        <span className="shrink-0 text-muted">{stopping ? t("Deteniendo…") : t("En juego")}</span>
      </button>
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        isDisabled={stopping}
        aria-label={t("Detener {title}", { title })}
        onPress={() => void useInstanceStore.getState().stop(id)}
      >
        <SquareIcon className="size-3 fill-current" />
      </Button>
    </span>
  );
}

/** Izquierda: lo que está pasando en otras instancias, o qué se va a jugar. */
function Status({ targetId }: { targetId: string | null }) {
  const location = useLocation();
  const activities = useActivityStore((s) => s.activities);
  const running = useInstanceStore((s) => s.running);
  const title = useTitle(targetId);
  const lastPlayed = useInstanceStore((s) =>
    targetId ? s.installed.get(targetId)?.last_played : undefined,
  );
  const installed = useInstanceStore((s) => !!targetId && s.installed.has(targetId));

  const others = [...activities].filter(([id]) => id !== targetId);
  const othersRunning = running.filter((id) => id !== targetId);

  if (others.length) {
    const [id, activity] = others[0];
    return (
      <div className="flex min-w-0 items-center gap-3">
        <ActivityLine id={id} activity={activity} />
        {others.length > 1 ? (
          <span className="shrink-0 text-xs text-muted">+{others.length - 1}</span>
        ) : null}
      </div>
    );
  }
  if (othersRunning.length) return <RunningLine id={othersRunning[0]} />;
  // En Inicio la barra juega lo que está en grande. En el resto (también en
  // una instancia, donde actúa sobre ella y no sobre la elegida) dice cuál.
  if (!title || location.pathname === "/") return null;
  return (
    <p className="flex min-w-0 flex-col items-end gap-0.5 text-right">
      <span className="max-w-full truncate text-sm">{title}</span>
      <span className="text-xs text-muted">
        {installed ? formatLastPlayed(lastPlayed) : t("Sin instalar")}
      </span>
    </p>
  );
}

const SIDE_BUTTON =
  "focus-inset flex h-10 w-36 shrink-0 cursor-pointer items-center justify-center gap-2 bg-surface-secondary text-sm text-muted transition-colors hover:bg-surface-tertiary hover:text-foreground aria-disabled:pointer-events-none aria-disabled:opacity-40";

/** A la izquierda de JUGAR: la pantalla de la instancia. */
function ManageButton({ targetId }: { targetId: string | null }) {
  const location = useLocation();
  const installed = useInstanceStore((s) => !!targetId && s.installed.has(targetId));
  const here = location.pathname === `/instance/${targetId}`;
  const enabled = installed && !here;
  return (
    <Link
      to={enabled ? `/instance/${targetId}` : "#"}
      aria-disabled={!enabled}
      tabIndex={enabled ? undefined : -1}
      className={SIDE_BUTTON}
    >
      <SlidersHorizontalIcon className="size-4" />
      {t("Administrar")}
    </Link>
  );
}

/** A la derecha de JUGAR, en espejo: la carpeta de la instancia. */
function FolderButton({ targetId }: { targetId: string | null }) {
  const installed = useInstanceStore((s) => !!targetId && s.installed.has(targetId));
  return (
    <button
      type="button"
      aria-disabled={!installed}
      onClick={() =>
        installed &&
        invoke("open_instance_folder", { id: targetId }).catch(() =>
          toast.danger(t("No se pudo abrir la carpeta")),
        )
      }
      className={SIDE_BUTTON}
    >
      <FolderIcon className="size-4" />
      {t("Carpeta")}
    </button>
  );
}

/**
 * Junto a la carpeta, en espejo con lo de la izquierda: qué está haciendo la
 * instancia de JUGAR y a qué velocidad. El avance ya lo muestra el botón.
 */
function TargetProgress({ targetId }: { targetId: string | null }) {
  const activity = useActivity(targetId ?? "");
  if (!activity) return null;
  return (
    <p aria-live="polite" className="flex min-w-0 flex-col gap-0.5 text-xs">
      <span className="truncate">
        {activity.label}
        {activity.detail ? (
          <span className="text-muted"> · {activity.detail}</span>
        ) : null}
      </span>
      {activity.speed ? (
        <span className="text-muted tabular-nums">
          {formatSpeed(activity.speed)}
        </span>
      ) : null}
    </p>
  );
}

/** La actualización del client, junto a la carpeta. */
function UpdateNotice() {
  const activities = useActivityStore((s) => s.activities);
  const running = useInstanceStore((s) => s.running);
  const { status, version, downloadProgress, applyUpdate } = useUpdate();
  const [dismissed, setDismissed] = useState(false);

  if (status === "downloading") {
    return (
      <p className="flex min-w-0 flex-col gap-0.5 text-xs">
        <span className="truncate text-muted">{t("Descargando Elysis Client {version}", { version: version ?? "" })}</span>
        <span className="font-display tabular-nums">{downloadProgress}%</span>
      </p>
    );
  }
  if (status !== "downloaded" || dismissed) return null;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <p className="flex min-w-0 flex-col gap-0.5 text-xs">
        <span className="truncate">Elysis Client {version}</span>
        <span className="truncate text-muted">{t("Se instala al cerrar")}</span>
      </p>
      {/* Reiniciar cortaría el juego abierto o la instalación en curso. */}
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        aria-label={t("Reiniciar para actualizar")}
        isDisabled={running.length > 0 || activities.size > 0}
        onPress={() => void applyUpdate()}
      >
        <RotateCwIcon />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        aria-label={t("Ocultar aviso de actualización")}
        onPress={() => setDismissed(true)}
      >
        <XIcon />
      </Button>
    </div>
  );
}

/**
 * La barra de abajo, siempre a mano: JUGAR para la instancia en la mira (con su
 * avance dentro del botón), qué se descarga y a qué velocidad, y lo que está
 * en juego.
 */
export default function LaunchBar() {
  // El catálogo se pide en Inicio; si se abrió otra pantalla, lo pide la barra.
  useEffect(() => {
    const { remote, loading, reload, provider } = useInstanceStore.getState();
    if (!remote.length && !loading) void reload(provider);
  }, []);

  const targetId = useTargetId();
  const title = useTitle(targetId);

  return (
    <footer
      aria-label={t("Jugar")}
      className="relative z-30 grid h-16 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-t border-foreground/[.06] bg-background px-4"
    >
      <div className="flex min-w-0 items-center justify-end gap-4">
        <Status targetId={targetId} />
        <ManageButton targetId={targetId} />
      </div>
      <PlayButton id={targetId} title={title} />
      <div className="flex min-w-0 items-center gap-4">
        <FolderButton targetId={targetId} />
        <TargetProgress targetId={targetId} />
        <UpdateNotice />
      </div>
    </footer>
  );
}
