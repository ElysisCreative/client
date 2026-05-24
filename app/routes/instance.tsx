import { useEffect, useMemo, useState } from "react";
import type { Route } from "../+types/root";
import { getRemote, useInstanceStore } from "~/stores/instanceStore";
import { Button } from "@heroui/react";

export default function Instance({ params }: Route.ComponentProps) {
  const { provider, id } = params;
  const [loading, setLoading] = useState(false);
  const [instance, setInstance] = useState<Instance | null>(null);

  const pendingInstances = useInstanceStore((state) => state.pendingLaunch);
  const runningInstances = useInstanceStore((state) => state.running);
  const isLaunching = useMemo(() => {
    return pendingInstances.includes(id!);
  }, [pendingInstances]);
  const isRunning = useMemo(() => {
    return runningInstances.includes(id!);
  }, [runningInstances]);

  const handleLaunch = () => {
    if (!provider || !instance) return;
    useInstanceStore.getState().launch(provider, instance.id);
  };

  useEffect(() => {
    (async () => {
      setLoading(true);
      const instance = (await getRemote({ launcherId: provider!, id }))[0];
      setInstance(instance || null);
      setLoading(false);
    })();
  }, []);

  if (loading) return <p>cargando</p>;
  if (!instance) return <p>wtf</p>;

  return (
    <main className="p-4">
      <video
        src={instance.animation || undefined}
        poster={instance.landscape}
        autoPlay
        loop
        muted
        playsInline
        className="w-full h-full object-cover rounded-3xl"
      />
      <div className="absolute bottom-4 p-4">
        <h1 className="mb-1 font-semibold text-shadow-sm">{instance.title}</h1>
        <Button
          variant={isLaunching || isRunning ? "tertiary" : "primary"}
          size="lg"
          isDisabled={isLaunching || isRunning}
          className="text-lg font-brand font-bold tracking-tight uppercase data-[disabled=true]:opacity-100"
          onPress={() => handleLaunch()}
        >
          {isRunning ? "Jugando" : "Jugar"}
        </Button>
      </div>
    </main>
  );
}
