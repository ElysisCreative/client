import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useInstanceStore } from "~/stores/instanceStore";
import {
  PROVIDERS_LIST,
  PROVIDERS,
  type ProviderId,
} from "~/data/providers.data";
import { Button, Card, Label, ListBox, Select, type Key } from "@heroui/react";
import { Megaphone } from "lucide-react";

export default function Home() {
  const navigate = useNavigate();

  const remoteInstances = useInstanceStore((state) => state.remote);
  const installedInstances = useInstanceStore((state) => state.installed);
  const provider = useInstanceStore((state) => state.provider);
  const loading = useInstanceStore((state) => state.loading);

  const handleProviderChange = (value: Key | null) => {
    if (value === "stackedhost-promo") {
      window.open("https://stackedhost.com", "_blank", "noopener,noreferrer");
      return;
    }
    if (PROVIDERS.has((value as ProviderId) || "")) {
      useInstanceStore.getState().reload(value as ProviderId);
    }
  };

  useEffect(() => {
    useInstanceStore.getState().reload(useInstanceStore.getState().provider);
  }, []);

  return (
    <main className="flex-1">
      <div className="p-4 flex justify-between items-center">
        <h1 className="text-accent text-2xl font-brand font-bold uppercase">
          Crysis Client
        </h1>
        <p className="sr-only">Página principal: selector de instancias</p>
        <Select
          aria-label="Seleccionar proveedor de instancias"
          placeholder="Selecciona un proveedor"
          value={provider}
          onChange={handleProviderChange}
          className="w-48"
        >
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {PROVIDERS_LIST.map((provider) => (
                <ListBox.Item
                  key={provider.id}
                  id={provider.id}
                  textValue={provider.name}
                >
                  <div className="flex items-center gap-1.5">
                    {provider.icon && <provider.icon className="size-4" />}
                    <Label>{provider.name}</Label>
                  </div>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
              <ListBox.Item
                key="stackedhost-promo"
                textValue=""
                className="data-[selected=true]:hidden"
              >
                <div
                  role="separator"
                  className="border-t border-divider -mx-1 mb-1"
                />
                <div className="flex items-center gap-1.5">
                  <Megaphone className="size-4 text-warning" />
                  <Label className="text-xs text-muted">
                    ¿Quieres tu propio proveedor?
                  </Label>
                </div>
              </ListBox.Item>
            </ListBox>
          </Select.Popover>
        </Select>
      </div>
      {!loading && (
        <Card variant="transparent" className="mx-4 mb-2">
          <Card.Content className="flex-row items-center gap-2 py-2 px-3">
            <p className="text-xs text-muted flex-1">
              StackedHost — ¿Quieres tu propio proveedor de instancias? El
              servicio de alquiler del launcher white-label está disponible para
              servidores y estudios.
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 text-primary text-xs"
              onPress={() =>
                window.open(
                  "https://stackedhost.com",
                  "_blank",
                  "noopener,noreferrer",
                )
              }
            >
              Más info
            </Button>
          </Card.Content>
        </Card>
      )}
      <div className="p-4">
        {loading ? null : remoteInstances.length === 0 && !loading ? (
          <Card className="w-max mx-auto pr-8">
            <Card.Content className="flex-row justify-center items-center">
              <img
                src="/images/mascot/crys/zzz.png"
                className="w-60 h-60 object-contain"
              />
              <p className="text-sm text-muted font-semibold">
                No se encontraron instancias en el proveedor seleccionado
              </p>
            </Card.Content>
          </Card>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(224px,256px))] lg:grid-cols-[repeat(auto-fit,minmax(256px,288px))] 2xl:grid-cols-[repeat(auto-fit,minmax(288px,320px))] justify-center gap-4">
            {remoteInstances.map((instance) => {
              const isInstalled = installedInstances.has(instance.id);

              return (
                <li key={instance.id} className="group">
                  <Button
                    variant="ghost"
                    className="instance-btn relative w-full h-auto mb-8 2xl:mb-9 p-0 flex-col items-start gap-0"
                    onPress={() => navigate(`instance/${instance.id}`)}
                  >
                    <video
                      src={instance.animation || undefined}
                      poster={instance.landscape}
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="rounded-3xl"
                    />
                    <div className="absolute top-full px-4 py-1.5">
                      <p className="text-sm lg:text-base font-semibold tracking-wide opacity-90 group-hover:opacity-100">
                        {instance.title}
                      </p>
                    </div>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
