import { useState } from "react";
import { useNavigate } from "react-router";
import { Button, cn } from "@heroui/react";
import { RotateCwIcon, SquareIcon, XIcon } from "lucide-react";
import { useUpdate } from "~/context/updateContext";
import {
  formatSpeed,
  useActivityStore,
  type Activity,
} from "~/stores/activityStore";
import { useInstanceStore } from "~/stores/instanceStore";
import { WindowMark } from "./brand";

function Track({ value, indeterminate }: Pick<Activity, "value" | "indeterminate">) {
  return (
    <span className="absolute inset-x-0 top-0 h-[3px] overflow-hidden bg-default">
      <span
        className={cn(
          "block h-full bg-accent",
          indeterminate
            ? "w-2/5 animate-indeterminate"
            : "transition-[width] duration-300 ease-out",
        )}
        style={indeterminate ? undefined : { width: `${value}%` }}
      />
    </span>
  );
}

function ActivityItem({ id, activity }: { id: string; activity: Activity }) {
  const navigate = useNavigate();
  const title = useInstanceStore((s) => s.installed.get(id)?.title);
  return (
    <li className="min-w-0 flex-1">
      <button
        type="button"
        onClick={() => navigate(`/instance/${id}`)}
        className="focus-inset relative flex h-12 w-full cursor-pointer items-center gap-3 px-5 text-left text-sm transition-colors hover:bg-surface-secondary"
      >
        <Track {...activity} />
        <span className="min-w-0 truncate">
          {title ? <span>{title}</span> : null}
          <span className="text-muted">
            {title ? " · " : ""}
            {activity.label}
            {activity.detail ? ` · ${activity.detail}` : ""}
          </span>
        </span>
        <span className="ml-auto flex shrink-0 gap-4 tabular-nums">
          {activity.speed ? (
            <span className="text-muted">{formatSpeed(activity.speed)}</span>
          ) : null}
          {activity.indeterminate ? null : <span>{activity.value}%</span>}
        </span>
      </button>
    </li>
  );
}

function RunningItem({ id }: { id: string }) {
  const navigate = useNavigate();
  const title = useInstanceStore((s) => s.installed.get(id)?.title ?? id);
  const stopping = useInstanceStore((s) => s.pendingStop.includes(id));
  return (
    <li className="flex h-12 min-w-0 items-center gap-1 pr-3">
      <button
        type="button"
        onClick={() => navigate(`/instance/${id}`)}
        className="focus-inset flex h-full min-w-0 cursor-pointer items-center gap-3 px-5 text-sm transition-colors hover:bg-surface-secondary"
      >
        <WindowMark className="w-2 shrink-0 text-success" />
        <span className="truncate">{title}</span>
        <span className="shrink-0 text-muted">
          {stopping ? "Deteniendo…" : "En juego"}
        </span>
      </button>
      <Button
        variant="ghost"
        size="sm"
        isDisabled={stopping}
        aria-label={`Detener ${title}`}
        onPress={() => void useInstanceStore.getState().stop(id)}
      >
        <SquareIcon className="fill-current" />
        Detener
      </Button>
    </li>
  );
}

/**
 * Lo que está pasando ahora: descargas, juegos abiertos y la actualización del
 * client. No ocupa lugar cuando no hay nada.
 */
export default function ActivityBar() {
  const activities = useActivityStore((s) => s.activities);
  const running = useInstanceStore((s) => s.running);
  const { status, version, downloadProgress, applyUpdate } = useUpdate();
  const [dismissed, setDismissed] = useState(false);

  const updating = status === "downloading";
  const updateReady = status === "downloaded" && !dismissed;

  if (!activities.size && !running.length && !updating && !updateReady)
    return null;

  return (
    <footer
      aria-label="Actividad"
      className="relative z-30 flex shrink-0 animate-bar-in items-stretch border-t border-surface-secondary bg-surface"
    >
      <ul className="flex min-w-0 flex-1 items-stretch divide-x divide-separator overflow-hidden">
        {[...activities].map(([id, activity]) => (
          <ActivityItem key={id} id={id} activity={activity} />
        ))}
        {running.map((id) => (
          <RunningItem key={id} id={id} />
        ))}
      </ul>
      {updating ? (
        <p className="relative flex h-12 shrink-0 items-center gap-4 border-l border-separator px-5 text-sm">
          <Track value={downloadProgress} indeterminate={downloadProgress === 0} />
          <span className="text-muted">Descargando Elysis Client {version}</span>
          <span className="tabular-nums">{downloadProgress}%</span>
        </p>
      ) : null}
      {updateReady ? (
        <div className="flex h-12 shrink-0 items-center gap-3 border-l border-separator pr-2 pl-5 text-sm">
          <p>
            Elysis Client {version}{" "}
            <span className="text-muted">se instala al cerrar</span>
          </p>
          {/* Reiniciar cortaría el juego abierto o la instalación en curso. */}
          <Button
            size="sm"
            isDisabled={running.length > 0 || activities.size > 0}
            onPress={() => void applyUpdate()}
          >
            <RotateCwIcon />
            Reiniciar
          </Button>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            aria-label="Ocultar aviso de actualización"
            onPress={() => setDismissed(true)}
          >
            <XIcon />
          </Button>
        </div>
      ) : null}
    </footer>
  );
}
