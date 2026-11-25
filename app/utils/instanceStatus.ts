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
  available: "Disponible",
  installed: "Instalada",
  installing: "Instalando",
  verifying: "Verificando",
  launching: "Iniciando",
  running: "En juego",
  stopping: "Deteniendo",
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

export const loaderLabel = (loader?: LoaderType | "" | null) =>
  loader ? (LOADER_LABELS[loader] ?? loader) : "Vanilla";

export function formatLastPlayed(value?: string | null): string {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "Sin jugar todavía";
  const days = Math.floor(
    (new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) /
      86_400_000,
  );
  if (days === 0) return "Jugada hoy";
  if (days === 1) return "Jugada ayer";
  if (days < 7) return `Jugada hace ${days} días`;
  return `Jugada el ${date.toLocaleDateString("es", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;
}
