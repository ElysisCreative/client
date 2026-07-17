import { useEffect, useMemo, useState } from "react";
import type { Route } from "../+types/root";
import { getRemote, useInstanceStore } from "~/stores/instanceStore";
import { Avatar, Button, Card } from "@heroui/react";

export default function Instance({ params }: Route.ComponentProps) {
  const { id } = params;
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
    if (!id) return;
    useInstanceStore.getState().launch(id);
  };

  useEffect(() => {
    (async () => {
      setLoading(true);
      const instance = (await getRemote({ id }))[0];
      setInstance(instance || null);
      setLoading(false);
    })();
  }, [id]);

  if (loading)
    return (
      <main className="flex-1 flex items-center justify-center">
        <p className="text-sm text-muted font-semibold">Cargando instancia…</p>
      </main>
    );
  if (!instance)
    return (
      <main className="flex-1 flex flex-col items-center justify-center gap-2">
        <img
          src="/images/mascot/crys/zzz.png"
          className="w-60 h-60 object-contain"
        />
        <p className="text-sm text-muted font-semibold">
          No se encontró la instancia
        </p>
      </main>
    );

  return (
    <main className="w-full p-4">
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
        <div className="flex flex-col-reverse">
          <Button
            variant={isLaunching || isRunning ? "tertiary" : "primary"}
            size="lg"
            isDisabled={isLaunching || isRunning}
            fullWidth
            className="ml-6 w-48 text-lg font-brand font-bold tracking-tight uppercase data-[disabled=true]:opacity-100"
            onPress={() => handleLaunch()}
          >
            {isRunning ? "Jugando" : "Jugar"}
          </Button>
          <div className="flex items-end">
            <Avatar size="lg" className="translate-y-1/2">
              <Avatar.Image src={instance.icon} />
              <Avatar.Fallback>{instance.title.slice(0, 2)}</Avatar.Fallback>
            </Avatar>
            <h1 className="mb-1 font-semibold text-shadow-sm leading-none">
              {instance.title}
            </h1>
          </div>
        </div>
        {/* <Card className="card--transparent flex-row">
          <Card.Header className="shrink-0">
          </Card.Header>
          <Card.Content></Card.Content>
        </Card> */}
      </div>
    </main>
  );
}
