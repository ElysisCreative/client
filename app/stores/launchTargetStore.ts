import { create } from "zustand";

/**
 * La instancia "en la mira" del botón JUGAR de la barra inferior: la que se
 * eligió en Inicio. Las pantallas de instancia mandan sobre ella (ver
 * `useLaunchTargetId`). Solo interfaz: instalar y lanzar siguen en instanceStore.
 */
export const useLaunchTarget = create<{
  selectedId: string | null;
  select: (id: string | null) => void;
}>((set) => ({
  selectedId: null,
  select: (selectedId) => set({ selectedId }),
}));

/** La última jugada; si no, la primera instalada; si no, la primera. */
export function getFeatured<T extends { id: string }>(
  instances: T[],
  installed: Map<string, InstalledInstance>,
): T | undefined {
  let latest: T | undefined;
  let latestTime = -1;
  for (const instance of instances) {
    const local = installed.get(instance.id);
    if (!local) continue;
    const playedAt = local.last_played
      ? new Date(local.last_played).getTime()
      : -1;
    if (!latest || playedAt > latestTime) {
      latest = instance;
      latestTime = playedAt;
    }
  }
  return latest ?? instances[0];
}
