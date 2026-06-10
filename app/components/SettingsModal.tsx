import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import {
  Button,
  Description,
  Label,
  Modal,
  NumberField,
  Slider,
  Switch,
  Tabs,
} from "@heroui/react";
import { AppWindowIcon, Gamepad2Icon, SettingsIcon } from "lucide-react";

const version = await getVersion();

// "2048M" -> 2048 ; clamps NaN to the provided fallback.
const mbFromStr = (value: string, fallback: number) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
};

export default function SettingsModal() {
  const [config, setConfig] = useState<Config | null>(null);
  const [systemRamMb, setSystemRamMb] = useState(0);

  useEffect(() => {
    invoke<Config>("get_config").then(setConfig);
    invoke<number>("get_system_ram").then((bytes) =>
      setSystemRamMb(Math.floor(bytes / 1024 / 1024)),
    );
  }, []);

  // Update local state immediately; pass persist=true to also write to disk.
  const update = <
    S extends keyof Config & string,
    K extends keyof Config[S] & string,
  >(
    section: S,
    key: K,
    value: Config[S][K],
    persist = true,
  ) => {
    setConfig((c) =>
      c ? { ...c, [section]: { ...c[section], [key]: value } } : c,
    );
    if (persist) invoke("set_config", { key: `${section}.${key}`, value });
  };

  const game = config?.game_default;
  const app = config?.app;
  const ramMin = game ? mbFromStr(game.memory_min, 512) : 512;
  const ramMax = game ? mbFromStr(game.memory_max, 2048) : 2048;

  return (
    <Modal>
      <Button variant="tertiary" fullWidth>
        <SettingsIcon className="size-5" />
        Configuración
      </Button>
      <Modal.Backdrop>
        <Modal.Container size="cover" className="max-w-6xl">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading className="font-semibold">
                Configuración
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body className="overflow-hidden">
              <Tabs orientation="vertical" className="h-full">
                <Tabs.ListContainer>
                  <Tabs.List
                    aria-label="Secciones de configuración"
                    className="w-48 bg-transparent"
                  >
                    <Tabs.Tab id="app">
                      <AppWindowIcon className="size-4 mr-2" />
                      Cliente
                      <Tabs.Indicator />
                    </Tabs.Tab>
                    <Tabs.Tab id="game">
                      <Gamepad2Icon className="size-4 mr-2" />
                      Instancias
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  </Tabs.List>
                </Tabs.ListContainer>
                <Tabs.Panel id="app" className="px-4 overflow-y-auto">
                  <h3 className="mb-6 font-semibold">
                    Comportamiento general de la app
                  </h3>
                  {app && (
                    <div className="space-y-6">
                      <section className="px-4 flex flex-col gap-3">
                        <Switch
                          isSelected={app.hide_on_launch}
                          onChange={(sel) =>
                            update("app", "hide_on_launch", sel)
                          }
                          className="justify-between"
                        >
                          <Switch.Content>
                            <Label className="text-sm">Minimizar ventana</Label>
                            <Description>
                              Minimiza el cliente cuando se inicia una
                              instancia.
                            </Description>
                          </Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch>
                      </section>
                    </div>
                  )}
                </Tabs.Panel>
                <Tabs.Panel id="game" className="px-4 overflow-y-auto">
                  <h3 className="mb-6 font-semibold">
                    Configuración por defecto
                  </h3>
                  {game && (
                    <div className="space-y-6">
                      <h3 className="mb-3 font-semibold">
                        Propiedades de ventana
                      </h3>
                      <section className="px-4 flex flex-col gap-3">
                        <Switch
                          isSelected={game.fullscreen}
                          onChange={(sel) =>
                            update("game_default", "fullscreen", sel)
                          }
                          className="justify-between"
                        >
                          <Switch.Content>
                            <Label>Pantalla completa</Label>
                            <Description>
                              Forzar lanzamiento en pantalla completa
                            </Description>
                          </Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch>
                        <div className="flex gap-4">
                          <NumberField
                            className="flex-1"
                            minValue={640}
                            step={160}
                            value={game.width}
                            onChange={(v) => update("game_default", "width", v)}
                          >
                            <Label>Ancho</Label>
                            <NumberField.Group>
                              <NumberField.DecrementButton />
                              <NumberField.Input />
                              <NumberField.IncrementButton />
                            </NumberField.Group>
                          </NumberField>
                          <NumberField
                            className="flex-1"
                            minValue={480}
                            step={120}
                            value={game.height}
                            onChange={(v) =>
                              update("game_default", "height", v)
                            }
                          >
                            <Label>Alto</Label>
                            <NumberField.Group>
                              <NumberField.DecrementButton />
                              <NumberField.Input />
                              <NumberField.IncrementButton />
                            </NumberField.Group>
                          </NumberField>
                        </div>
                      </section>
                      <h3 className="mb-1 font-semibold">Uso de memoría</h3>
                      <section className="px-4 flex flex-col gap-3">
                        <Slider
                          minValue={512}
                          maxValue={systemRamMb || 8192}
                          step={256}
                          value={[ramMin, ramMax]}
                          formatOptions={{ style: "unit", unit: "megabyte" }}
                          onChange={(v) => {
                            const [min, max] = v as number[];
                            setConfig((c) =>
                              c
                                ? {
                                    ...c,
                                    game_default: {
                                      ...c.game_default,
                                      memory_min: `${min}M`,
                                      memory_max: `${max}M`,
                                    },
                                  }
                                : c,
                            );
                          }}
                          onChangeEnd={(v) => {
                            const [min, max] = v as number[];
                            invoke("set_config", {
                              key: "game_default.memory_min",
                              value: `${min}M`,
                            });
                            invoke("set_config", {
                              key: "game_default.memory_max",
                              value: `${max}M`,
                            });
                          }}
                        >
                          <div className="flex justify-between">
                            <Label>Rango mín. – máx.</Label>
                            <Slider.Output />
                          </div>
                          <Slider.Track>
                            {({ state }) => (
                              <>
                                <Slider.Fill />
                                {state.values.map((_, i) => (
                                  <Slider.Thumb key={i} index={i} />
                                ))}
                              </>
                            )}
                          </Slider.Track>
                        </Slider>
                        <Description>
                          RAM detectada: {systemRamMb || "—"} MB
                        </Description>
                      </section>
                    </div>
                  )}
                </Tabs.Panel>
              </Tabs>
            </Modal.Body>
            <Modal.Footer className="justify-between">
              <p className="text-xs 2xl:text-sm text-muted">
                Crysis Client v{version}
              </p>
              <p className="text-xs 2xl:text-sm text-muted">
                © {new Date().getFullYear()} Crysis Creative™
              </p>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
