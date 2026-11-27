import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";

// Líneas que se guardan por instancia; las más viejas se descartan. El archivo
// completo queda en `<instancia>/logs/` y se puede abrir desde la pestaña.
const MAX_LINES = 20_000;
// Las líneas llegan de a cientos por segundo al arrancar: se juntan y se
// aplican al estado en tandas para no re-renderizar con cada una.
const FLUSH_MS = 100;

interface LogStore {
  /** Registros de la última sesión de cada instancia (por id). */
  logs: Map<string, InstanceLogPayload[]>;
  init: () => void;
}

let initialized = false;
const pending = new Map<string, InstanceLogPayload[]>();
// Instancias que se cerraron: su próxima línea abre una sesión nueva.
const ended = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const EMPTY: InstanceLogPayload[] = [];

export const useLogStore = create<LogStore>((set, get) => {
  const flush = () => {
    flushTimer = null;
    if (pending.size === 0) return;
    const logs = new Map(get().logs);
    for (const [id, lines] of pending) {
      const fresh = ended.delete(id);
      const next = fresh ? lines : [...(logs.get(id) ?? EMPTY), ...lines];
      logs.set(id, next.length > MAX_LINES ? next.slice(-MAX_LINES) : next);
    }
    pending.clear();
    set({ logs });
  };

  return {
    logs: new Map(),

    init: () => {
      if (initialized) return;
      initialized = true;

      listen<InstanceLogPayload>("instance-log", ({ payload }) => {
        const lines = pending.get(payload.instanceId);
        if (lines) lines.push(payload);
        else pending.set(payload.instanceId, [payload]);
        flushTimer ??= setTimeout(flush, FLUSH_MS);
      });

      // La sesión terminó: sus registros se quedan hasta que vuelva a abrirse.
      const close = ({ payload }: { payload: string }) => {
        flush(); // lo que quedó en cola es de la sesión que se cierra
        ended.add(payload);
      };
      listen<string>("minecraft-closed", close);
      listen<string>("minecraft-corrupt", close);
    },
  };
});

/** Registros en vivo de una instancia (los conserva al salir de su pantalla). */
export const useInstanceLogs = (id: string) =>
  useLogStore((s) => s.logs.get(id) ?? EMPTY);
