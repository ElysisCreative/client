import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useInstanceStore } from "~/stores/instanceStore";
import { Button, ProgressCircle, Tooltip } from "@heroui/react";
import { ArrowDownIcon } from "lucide-react";

interface Progress {
  label: string;
  value: number;
  indeterminate: boolean;
}
type ProgressMap = Map<string, Progress>;

export default function DLProgress() {
  const [isOpen, setIsOpen] = useState(false);
  const installedInstances = useInstanceStore((state) => state.installed);

  const [instanceProgress, setInstanceProgress] = useState<ProgressMap>(
    new Map(),
  );
  const [minecraftProgress, setMinecraftProgress] = useState<Progress>();
  const [javaProgress, setJavaProgress] = useState<Progress>();

  const total = useMemo(() => {
    const all = [...instanceProgress.values()];
    if (minecraftProgress) all.push(minecraftProgress);
    if (javaProgress) all.push(javaProgress);
    return all.reduce((acc, curr) => acc + curr.value, 0) / all.length;
  }, [instanceProgress, minecraftProgress, javaProgress]);
  const indeterminate = useMemo(() => {
    const all = [...instanceProgress.values()];
    if (minecraftProgress) all.push(minecraftProgress);
    if (javaProgress) all.push(javaProgress);
    return all.every((p) => p.indeterminate);
  }, [instanceProgress, minecraftProgress, javaProgress]);

  const addInstanceProgress = (instanceId: string, p: Progress) => {
    setInstanceProgress((prev) => {
      prev.set(instanceId, p);
      return prev;
    });
  };
  const removeInstanceProgress = (instanceId: string) => {
    setInstanceProgress((prev) => {
      prev.delete(instanceId);
      return prev;
    });
  };

  useEffect(() => {
    let unlisten: (() => void)[] = [];
    async () => {
      unlisten = [
        await listen<ProgressPayload>("instance-progress", (event) => {
          const {
            values: [current, total],
            method,
            indeterminate,
            data,
          } = event.payload;
          const percent = Math.floor((current / total) * 100);
          if (data?.instanceId) {
            addInstanceProgress(data.instanceId, {
              label: `${method === "download" ? "Descargando" : "Extrayendo"} ${installedInstances.get(data.instanceId)?.title}`,
              value: percent,
              indeterminate,
            });
          }
        }),
        await listen<string>("instance-done", (event) => {
          const instanceId = event.payload;
          removeInstanceProgress(instanceId);
        }),
        await listen<ProgressPayload>("minecraft-progress", (event) => {
          const {
            values: [current, total],
            method,
            indeterminate,
            data,
          } = event.payload;
          const percent = Math.floor((current / total) * 100);
          setMinecraftProgress({
            label: "", // TODO: make label using method and data.mcVersion
            value: percent,
            indeterminate,
          });
        }),
        await listen<ProgressPayload>("minecraft-done", () => {
          setMinecraftProgress(undefined);
        }),
        await listen<ProgressPayload>("java-progress", (event) => {
          const {
            values: [current, total],
            method,
            indeterminate,
            data,
          } = event.payload;
          const percent = Math.floor((current / total) * 100);
          setJavaProgress({
            label: "", // TODO: make label using method and data.javaVersion
            value: percent,
            indeterminate,
          });
        }),
        await listen<ProgressPayload>("java-done", () => {
          setJavaProgress(undefined);
        }),
      ];
    };
    return unlisten.forEach((unlistenFn) => unlistenFn && unlistenFn());
  }, []);

  if (instanceProgress.size === 0 && !minecraftProgress && !javaProgress)
    return null;

  return (
    <Tooltip
      delay={0}
      shouldCloseOnPress={false}
      isOpen={isOpen}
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
      <Tooltip.Content placement="right top" offset={8} className="p-4">
        {null}
        {/* TODO: render ProgressBar for each instanceProgress map */}
        {/* TODO: render ProgressBar for minecraftProgress */}
        {/* TODO: render ProgressBar for javaProgress */}
      </Tooltip.Content>
    </Tooltip>
  );
}
