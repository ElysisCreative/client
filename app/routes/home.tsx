import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useInstanceStore } from "~/stores/instanceStore";
import {
  PROVIDERS_LIST,
  PROVIDERS,
  type ProviderId,
} from "~/data/providers.data";
import { Button, Label, ListBox, Select, type Key } from "@heroui/react";

export default function Home() {
  const navigate = useNavigate();

  const remoteInstances = useInstanceStore((state) => state.remote);
  const installedInstances = useInstanceStore((state) => state.installed);

  const [provider, setProvider] = useState<Key | null>(PROVIDERS_LIST[0].id);
  const handleProviderChange = (value: Key | null) => {
    setProvider(value);
    if (PROVIDERS.has((value as ProviderId) || "")) {
      useInstanceStore.getState().reload(value as ProviderId);
    }
  };

  useEffect(() => {
    useInstanceStore.getState().init();
    useInstanceStore.getState().reload(useInstanceStore.getState().provider);
  }, []);

  return (
    <main className="flex-1">
      <div className="p-4 flex justify-between items-center">
        <h1 className="text-accent text-2xl font-brand font-bold tracking-tight uppercase">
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
                  <div className="flex items-center gap-1">
                    {provider.icon && <provider.icon className="size-4" />}
                    <Label>{provider.name}</Label>
                  </div>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </div>
      <ul className="p-4 grid grid-cols-[repeat(auto-fit,minmax(224px,256px))] lg:grid-cols-[repeat(auto-fit,minmax(256px,288px))] 2xl:grid-cols-[repeat(auto-fit,minmax(288px,320px))] justify-center gap-4">
        {remoteInstances.map((instance) => {
          const isInstalled = installedInstances.has(instance.id);

          return (
            <li key={instance.id} className="group">
              <Button
                variant="ghost"
                className="instance-card relative w-full h-auto mb-8 2xl:mb-9 p-0 flex-col items-start gap-0"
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
                  <p className="text-sm 2xl:text-base font-semibold tracking-wide opacity-90 group-hover:opacity-100">
                    {instance.title}
                  </p>
                </div>
              </Button>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
