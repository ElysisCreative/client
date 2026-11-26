import { dateLocale, t } from "~/i18n";
import { useActivityStore } from "~/stores/activityStore";
import { useInstanceStore } from "~/stores/instanceStore";

export type InstanceStatus =
  | "available"
  | "installed"
  | "installing"
  | "verifying"
  | "launching"
  | "running"
  | "stopping";

export const STATUS_LABELS: Record<InstanceStatus, string> = {
  available: t("Disponible"),
  installed: t("Instalada"),
  installing: t("Instalando"),
  verifying: t("Verificando"),
  launching: t("Iniciando"),
  running: t("En juego"),
  stopping: t("Deteniendo"),
};

export function useInstanceStatus(id: string): InstanceStatus {
  return useInstanceStore((state) => {
    if (state.pendingStop.includes(id)) return "stopping";
    if (state.running.includes(id)) return "running";
    if (state.pendingLaunch.includes(id)) return "launching";
    if (state.installing.includes(id)) return "installing";
    if (state.verifying.includes(id)) return "verifying";
    return state.installed.has(id) ? "installed" : "available";
  });
}

export const useActivity = (id: string) =>
  useActivityStore((state) => state.activities.get(id));

const LOADER_LABELS: Record<LoaderType, string> = {
  fabric: "Fabric",
  forge: "Forge",
  neoforge: "NeoForge",
  quilt: "Quilt",
  legacyfabric: "Legacy Fabric",
};

/**
 * Una instancia instalada que el catálogo no trae, armada con sus datos
 * locales. Los requisitos no se conocen: no se muestran (ni bloquean nada,
 * lanzar vuelve a consultar al proveedor).
 */
export function installedAsInstance(
  local: InstalledInstance,
  provider: string,
): Instance {
  return {
    id: local.id,
    provider: local.launcher_id ?? provider,
    slug: local.slug,
    title: local.title,
    minecraft_version: local.minecraft_version,
    server: "",
    loader: {
      type: local.loader_type,
      build: local.loader_build,
      enable: !!local.loader_type,
    },
    locked: false,
    users: { noPremium: true },
    java_version: local.java_version,
    sugested_ram: local.sugested_ram,
    icon: local.icon ?? "",
    landscape: local.landscape ?? "",
    poster: "",
    animation: "",
    offCatalog: true,
  };
}

export const loaderLabel = (loader?: LoaderType | "" | null) =>
  loader ? (LOADER_LABELS[loader] ?? loader) : "Vanilla";

/** "3 h 20 min", "45 min"… o nada medido todavía. */
export function formatPlayTime(secs?: number | null): string {
  if (!secs) return t("Sin registrar");
  const minutes = Math.floor(secs / 60);
  if (minutes < 1) return t("Menos de 1 min");
  const hours = Math.floor(minutes / 60);
  if (!hours) return t("{m} min", { m: minutes });
  // Con muchas horas los minutos ya no aportan.
  if (hours >= 10) return t("{h} h", { h: hours.toLocaleString(dateLocale) });
  return minutes % 60
    ? t("{h} h {m} min", { h: hours, m: minutes % 60 })
    : t("{h} h", { h: hours });
}

export function formatLastPlayed(value?: string | null): string {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return t("Sin jugar todavía");
  const days = Math.floor(
    (new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) /
      86_400_000,
  );
  if (days === 0) return t("Jugada hoy");
  if (days === 1) return t("Jugada ayer");
  if (days < 7) return t("Jugada hace {count} días", { count: days });
  return t("Jugada el {date}", {
    date: date.toLocaleDateString(dateLocale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
  });
}
