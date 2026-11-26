import { t } from "~/i18n";
import { Button, cn } from "@heroui/react";
import {
  DownloadIcon,
  LoaderCircleIcon,
  PlayIcon,
  SquareIcon,
} from "lucide-react";
import { useInstanceStore } from "~/stores/instanceStore";
import {
  useActivity,
  useInstanceStatus,
  type InstanceStatus,
} from "~/utils/instanceStatus";

const LABELS: Record<InstanceStatus, string> = {
  available: t("Instalar"),
  installed: t("Jugar"),
  installing: t("Instalando"),
  verifying: t("Verificando"),
  launching: t("Iniciando"),
  running: t("Detener"),
  stopping: t("Deteniendo"),
};

/** Instalar, jugar o detener, según cómo esté la instancia. */
export function runPrimaryAction(id: string, status: InstanceStatus) {
  const store = useInstanceStore.getState();
  if (status === "running") void store.stop(id);
  else if (status === "installed") void store.launch(id);
  else if (status === "available") void store.install(id);
}

/**
 * La acción principal de una instancia, igual en todas las pantallas: instalar,
 * jugar o detener. Mientras trabaja, el propio botón muestra el avance.
 */
export default function InstanceAction({
  id,
  title,
  size = "md",
  quiet = false,
  className,
}: {
  id: string;
  title: string;
  size?: "md" | "lg";
  /** En listas: rojo solo en la fila apuntada (necesita un `group`). */
  quiet?: boolean;
  className?: string;
}) {
  const status = useInstanceStatus(id);
  const activity = useActivity(id);

  const working =
    status === "installing" ||
    status === "verifying" ||
    status === "launching" ||
    status === "stopping";
  const progress =
    working && activity && !activity.indeterminate ? activity.value : null;

  const handlePress = () => runPrimaryAction(id, status);

  return (
    <Button
      variant={
        quiet || working || status === "running" ? "secondary" : "primary"
      }
      size={size}
      isDisabled={working}
      aria-label={`${LABELS[status]} ${title}`}
      onPress={handlePress}
      className={cn(
        "button--marca overflow-hidden data-[disabled=true]:opacity-100",
        quiet &&
          !working &&
          status !== "running" &&
          "group-hover:[--button-bg:var(--accent)] group-hover:[--button-fg:var(--accent-foreground)] group-focus-within:[--button-bg:var(--accent)] group-focus-within:[--button-fg:var(--accent-foreground)] hover:[--button-bg-hover:var(--accent-hover)]",
        size === "lg" ? "h-14 min-w-44 px-7 text-base" : "h-10 min-w-32",
        className,
      )}
    >
      {progress !== null ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 -z-10 bg-accent-deep transition-[width] duration-300 ease-out"
          style={{ width: `${progress}%` }}
        />
      ) : null}
      {working ? (
        <LoaderCircleIcon className="animate-spin" />
      ) : status === "running" ? (
        <SquareIcon className="fill-current" />
      ) : status === "installed" ? (
        <PlayIcon className="fill-current" />
      ) : (
        <DownloadIcon />
      )}
      {LABELS[status]}
      {progress !== null ? (
        <span className="min-w-[4ch] text-right tabular-nums">{progress}%</span>
      ) : null}
    </Button>
  );
}
