import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import type { OperationSnapshot } from "@hostmylauncher/tauri";
import { hml } from "~/utils/hostmylauncher";

/** What is being downloaded, extracted or verified for one instance. */
export interface Activity {
  label: string;
  detail?: string;
  /** 0–100; meaningless while `indeterminate`. */
  value: number;
  indeterminate: boolean;
  /** Bytes per second. */
  speed?: number;
}

interface ActivityStore {
  activities: Map<string, Activity>;
  /** Drops an instance's activity, e.g. when its install ended or failed. */
  clear: (instanceId: string) => void;
  init: () => void;
}

type Counts = { current: number; total: number };

/** What one sync/repair has reported so far. */
interface OperationTrack {
  /** Bytes downloaded across all the operation's files, over their total. */
  bytes?: Counts;
  /** Prepared entries out of the total; used when the byte total is unknown. */
  entries?: Counts;
  /** Recent `[time, bytes]` samples; the speed is measured across them. */
  samples: [number, number][];
  speed?: number;
}

/** Parallel downloads arrive in bursts; a short window smooths the speed. */
const SPEED_WINDOW_MS = 3000;

/** Folds a progress event into the operation's track. */
function track(state: OperationTrack, snapshot: OperationSnapshot) {
  const { progress } = snapshot;
  if (!progress?.total) return;
  const counts = { current: progress.current ?? 0, total: progress.total };
  if (progress.stage === "install") state.entries = counts;
  if (progress.stage !== "download") return;
  // A retried file starts over; keep the bar from moving back.
  const shown = Math.max(counts.current, state.bytes?.current ?? 0);
  state.bytes = { current: shown, total: counts.total };
  const now = performance.now();
  const { samples } = state;
  samples.push([now, counts.current]);
  while (now - samples[0][0] > SPEED_WINDOW_MS) samples.shift();
  const [at, bytes] = samples[0];
  // Wait for a second of data before showing a speed.
  if (now - at >= 1000) {
    state.speed = Math.max(0, (counts.current - bytes) / ((now - at) / 1000));
  }
}

/** Bridge snapshot → activity: bytes while downloading, else entry counts. */
function operationActivity(
  snapshot: OperationSnapshot,
  state: OperationTrack,
): Activity {
  const stage = snapshot.progress?.stage;
  const counts = state.bytes ?? state.entries;
  const value = counts?.total
    ? Math.floor((counts.current / counts.total) * 100)
    : 0;
  if (snapshot.kind === "verify" || stage === "verify") {
    return { label: "Verificando instancia", value: 0, indeterminate: true };
  }
  if (!stage || stage === "fetching_files") {
    return { label: "Preparando instancia", value: 0, indeterminate: true };
  }
  const label =
    stage === "extract"
      ? "Extrayendo instancia"
      : snapshot.kind === "repair"
        ? "Reparando instancia"
        : "Descargando instancia";
  const downloading = state.bytes && state.bytes.current < state.bytes.total;
  return {
    label,
    value,
    indeterminate: !counts,
    speed: downloading ? state.speed : undefined,
  };
}

function minecraftActivity(payload: ProgressPayload): Activity {
  const {
    values: [current, total],
    method,
    indeterminate,
    data,
  } = payload;
  const subject = data?.kind?.startsWith("java") ? "Java" : "Minecraft";
  const verb = {
    download: "Descargando",
    extract: "Extrayendo",
    check: "Verificando",
    patch: "Parcheando",
  }[method];
  const version = data?.mcVersion ? `Versión ${data.mcVersion}` : "";
  return {
    label: `${verb} ${subject}`,
    detail: [version, data?.kind].filter(Boolean).join(" · "),
    value: total ? Math.floor((current / total) * 100) : 0,
    indeterminate,
  };
}

export function formatSpeed(bps: number): string {
  if (bps >= 1_048_576) return `${(bps / 1_048_576).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${bps.toFixed(0)} B/s`;
}

let initialized = false;

export const useActivityStore = create<ActivityStore>((set, get) => {
  const put = (id: string, next: Activity) => {
    const prev = get().activities.get(id);
    // Progress events arrive much faster than the bar can visibly move.
    if (
      prev &&
      prev.label === next.label &&
      prev.detail === next.detail &&
      prev.value === next.value &&
      prev.indeterminate === next.indeterminate &&
      prev.speed === next.speed
    )
      return;
    set({ activities: new Map(get().activities).set(id, next) });
  };
  const clear = (id: string) => {
    if (!get().activities.has(id)) return;
    const activities = new Map(get().activities);
    activities.delete(id);
    set({ activities });
  };

  return {
    activities: new Map(),
    clear,
    init: () => {
      if (initialized) return;
      initialized = true;

      // Provider-file operations (sync/verify/repair) from the bridge.
      const sequences = new Map<string, number>();
      const tracks = new Map<string, OperationTrack>();
      hml.subscribeOperations(
        (snapshot) => {
          const { operationId, instanceId, sequence, status } = snapshot;
          // Events are best-effort and may repeat or arrive late.
          if (sequence <= (sequences.get(operationId) ?? -1)) return;
          sequences.set(operationId, sequence);
          if (status === "succeeded" || status === "failed") {
            tracks.delete(operationId);
            clear(instanceId);
            return;
          }
          const state = tracks.get(operationId) ?? { samples: [] };
          tracks.set(operationId, state);
          track(state, snapshot);
          put(instanceId, operationActivity(snapshot, state));
        },
        (error) => console.error("operation subscription failed", error),
      );

      // Minecraft, loader and Java files.
      listen<ProgressPayload>("minecraft-progress", ({ payload }) => {
        const id = payload.data?.instanceId;
        if (!id) return;
        put(id, {
          ...minecraftActivity(payload),
          speed:
            payload.method === "download"
              ? get().activities.get(id)?.speed
              : undefined,
        });
      });
      listen<DownloadSpeedPayload>("download-speed", ({ payload }) => {
        const current =
          payload.instanceId && get().activities.get(payload.instanceId);
        if (current) put(payload.instanceId!, { ...current, speed: payload.bps });
      });
      listen<string>("minecraft-done", ({ payload }) => clear(payload));
    },
  };
});
