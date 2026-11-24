import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { OperationSnapshot } from "@hostmylauncher/tauri";
import { useInstanceStore } from "~/stores/instanceStore";
import { hml } from "~/utils/hostmylauncher";
import {
  ProgressBar as ProgressBarUI,
  Button,
  ProgressCircle,
  Tooltip,
  Label,
  Description,
} from "@heroui/react";
import { ArrowDownIcon } from "lucide-react";

interface Progress {
  label: string;
  content?: string;
  value: number;
  indeterminate: boolean;
  speed?: number;
}
type ProgressMap = Map<string, Progress>;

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

/** Bridge snapshot → panel row: bytes while downloading, else entry counts. */
function operationProgress(
  snapshot: OperationSnapshot,
  state: OperationTrack,
): Omit<Progress, "content"> {
  const stage = snapshot.progress?.stage;
  const counts = state.bytes ?? state.entries;
  const value = counts?.total
    ? Math.floor((counts.current / counts.total) * 100)
    : 0;
  if (snapshot.kind === "verify" || stage === "verify") {
    return { label: "Verificando Instancia", value: 0, indeterminate: true };
  }
  if (!stage || stage === "fetching_files") {
    return { label: "Preparando Instancia", value: 0, indeterminate: true };
  }
  const label =
    stage === "extract"
      ? "Extrayendo Instancia"
      : snapshot.kind === "repair"
        ? "Reparando Instancia"
        : "Descargando Instancia";
  const downloading = state.bytes && state.bytes.current < state.bytes.total;
  return {
    label,
    value,
    indeterminate: !counts,
    speed: downloading ? state.speed : undefined,
  };
}

function formatSpeed(bps: number): string {
  if (bps >= 1_048_576) return `${(bps / 1_048_576).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${bps.toFixed(0)} B/s`;
}

function ProgressBar({
  progress,
  speed,
}: {
  progress: Progress;
  speed?: number;
}) {
  return (
    <ProgressBarUI
      className="w-64"
      isIndeterminate={progress.indeterminate}
      value={progress.value}
    >
      <Label>{progress.label}</Label>
      <ProgressBarUI.Output />
      <ProgressBarUI.Track>
        <ProgressBarUI.Fill />
      </ProgressBarUI.Track>
      <Description className="col-start-1 col-end-3 flex justify-between overflow-hidden">
        <span className="truncate">{progress.content}</span>
        <span className="flex-1 pl-1 text-end">
          {speed && formatSpeed(speed)}
        </span>
      </Description>
    </ProgressBarUI>
  );
}

export default function DLProgress() {
  const [isOpen, setIsOpen] = useState(false);
  const installedInstances = useInstanceStore((state) => state.installed);

  const [instanceProgress, setInstanceProgress] = useState<ProgressMap>(
    new Map(),
  );
  const [minecraftProgress, setMinecraftProgress] = useState<Progress>();
  const [downloadSpeed, setDownloadSpeed] = useState<number>();
  // Titles are read when events arrive, without resubscribing on each change.
  const installedRef = useRef(installedInstances);
  installedRef.current = installedInstances;

  const total = useMemo(() => {
    const all = [...instanceProgress.values()];
    if (minecraftProgress) all.push(minecraftProgress);
    return all.reduce((acc, curr) => acc + curr.value, 0) / all.length;
  }, [instanceProgress, minecraftProgress]);
  const indeterminate = useMemo(() => {
    const all = [...instanceProgress.values()];
    if (minecraftProgress) all.push(minecraftProgress);
    return all.every((p) => p.indeterminate);
  }, [instanceProgress, minecraftProgress]);

  const addInstanceProgress = (instanceId: string, p: Progress) => {
    setInstanceProgress((prev) => {
      if (!prev.has(instanceId)) setIsOpen(true);
      return new Map(prev).set(instanceId, p);
    });
  };
  const removeInstanceProgress = (instanceId: string) => {
    setInstanceProgress((prev) => {
      const next = new Map(prev);
      next.delete(instanceId);
      return next;
    });
  };

  // Provider-file operations (sync/verify/repair) from the bridge.
  useEffect(() => {
    const sequences = new Map<string, number>();
    const tracks = new Map<string, OperationTrack>();
    return hml.subscribeOperations(
      (snapshot) => {
        const { operationId, instanceId, sequence, status } = snapshot;
        // Events are best-effort and may repeat or arrive late.
        if (sequence <= (sequences.get(operationId) ?? -1)) return;
        sequences.set(operationId, sequence);
        if (status === "succeeded" || status === "failed") {
          tracks.delete(operationId);
          removeInstanceProgress(instanceId);
          return;
        }
        const state = tracks.get(operationId) ?? { samples: [] };
        tracks.set(operationId, state);
        track(state, snapshot);
        addInstanceProgress(instanceId, {
          ...operationProgress(snapshot, state),
          content: installedRef.current.get(instanceId)?.title,
        });
      },
      (error) => console.error("operation subscription failed", error),
    );
  }, []);

  useEffect(() => {
    let unlisten: (() => void)[] = [];
    (async () => {
      unlisten = [
        await listen<ProgressPayload>("minecraft-progress", (event) => {
          const {
            values: [current, total],
            method,
            indeterminate,
            data,
          } = event.payload;
          const percent = Math.floor((current / total) * 100);
          const isJava = data?.kind?.startsWith("java");
          const subject = isJava ? "Java" : "Minecraft";
          const label =
            method === "download"
              ? `Descargando ${subject}`
              : method === "extract"
                ? `Extrayendo ${subject}`
                : method === "check"
                  ? `Verificando ${subject}`
                  : `Parcheando ${subject}`;
          const part1 = data?.mcVersion ? `Versión ${data.mcVersion}` : "";
          const part2 = data?.kind ?? "";
          const content = [part1, part2].filter(Boolean).join(" - ");
          setMinecraftProgress({
            label,
            content,
            value: percent,
            indeterminate,
          });
        }),
        await listen("minecraft-done", () => {
          setMinecraftProgress(undefined);
          setDownloadSpeed(undefined);
        }),
        await listen<DownloadSpeedPayload>("download-speed", (event) => {
          setDownloadSpeed(event.payload.bps);
        }),
      ];
    })();
    return () => unlisten.forEach((fn) => fn());
  }, []);

  if (instanceProgress.size === 0 && !minecraftProgress) return null;

  return (
    <Tooltip
      delay={0}
      shouldCloseOnPress={false}
      isOpen={true}
      onOpenChange={setIsOpen}
    >
      <Button
        variant="ghost"
        isIconOnly
        className="p-0.5"
        onPress={() => setIsOpen((prev) => !prev)}
      >
        <ProgressCircle
          aria-label="Loading"
          isIndeterminate={indeterminate}
          value={total}
        >
          <ArrowDownIcon className="absolute" />
          <ProgressCircle.Track className="size-full">
            <ProgressCircle.TrackCircle />
            <ProgressCircle.FillCircle />
          </ProgressCircle.Track>
        </ProgressCircle>
      </Button>
      <Tooltip.Content placement="right" offset={8} className="p-4">
        {[...instanceProgress.values()].map((p, i) => (
          <ProgressBar key={i} progress={p} speed={p.speed} />
        ))}
        {minecraftProgress && (
          <ProgressBar progress={minecraftProgress} speed={downloadSpeed} />
        )}
      </Tooltip.Content>
    </Tooltip>
  );
}
