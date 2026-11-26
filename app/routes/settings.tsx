import { t } from "~/i18n";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Button, Link, Slider, toast } from "@heroui/react";
import { FolderOpenIcon } from "lucide-react";
import { PageHeader } from "~/components/brand";
import {
  GameSettingsRows,
  SettingRow,
  SettingsGroup,
  SliderTrack,
  SwitchRow,
  type GameSettings,
} from "~/components/settings";
import { useUpdate } from "~/context/updateContext";
import { mbFromString } from "~/utils/memory";
import { applyMotion } from "~/utils/motion";
import LanguagePicker from "~/components/LanguagePicker";
import { applyWindowFrame } from "~/components/WindowControls";
import {
  getPreference,
  setPreference,
  type Preference,
} from "~/utils/preferences";

export default function Settings() {
  const navigate = useNavigate();
  const update = useUpdate();
  const [config, setConfig] = useState<Config | null>(null);
  const [systemRamMb, setSystemRamMb] = useState(0);
  const [version, setVersion] = useState("");
  const [prefs, setPrefs] = useState(() => ({
    intro: getPreference("intro"),
    introSound: getPreference("introSound"),
    reduceMotion: getPreference("reduceMotion"),
    nativeFrame: getPreference("nativeFrame"),
  }));
  const setPref = (name: Preference, value: boolean) => {
    setPreference(name, value);
    setPrefs((p) => ({ ...p, [name]: value }));
  };

  useEffect(() => {
    invoke<Config>("get_config").then(setConfig);
    invoke<number>("get_system_ram").then((bytes) =>
      setSystemRamMb(Math.floor(bytes / 1024 / 1024)),
    );
    getVersion().then(setVersion);
  }, []);

  const save = (key: string, value: unknown) =>
    invoke("set_config", { key, value }).catch((err) => {
      console.error(err);
      toast.danger(t("No se pudo guardar el ajuste"));
    });

  // Update local state immediately; pass persist=false to skip the disk write.
  const set = <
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
    if (persist) void save(`${section}.${key}`, value);
  };

  if (!config) return <main className="flex-1" />;

  const { app, game_default: game } = config;

  const setGame = (patch: Partial<GameSettings>, persist = true) => {
    if (patch.width !== undefined)
      set("game_default", "width", patch.width, persist);
    if (patch.height !== undefined)
      set("game_default", "height", patch.height, persist);
    if (patch.fullscreen !== undefined)
      set("game_default", "fullscreen", patch.fullscreen, persist);
    if (patch.memoryMin !== undefined)
      set("game_default", "memory_min", `${patch.memoryMin}M`, persist);
    if (patch.memoryMax !== undefined)
      set("game_default", "memory_max", `${patch.memoryMax}M`, persist);
  };

  const openInstallDir = async () => {
    try {
      await invoke("open_path", { path: app.installation_directory });
    } catch (err) {
      console.error(err);
      toast.danger(t("No se pudo abrir la carpeta"), {
        description: t("Comprueba que la carpeta exista y vuelve a intentarlo."),
      });
    }
  };

  const chooseInstallDir = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      defaultPath: app.installation_directory,
    });
    if (typeof selected === "string")
      set("app", "installation_directory", selected);
  };

  return (
    <main className="screen-in min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl">
        <PageHeader title={t("Ajustes")} detail={t("Se guardan solos")} />
        <div className="pieces px-8 pb-8 max-[60rem]:px-5">
          <SettingsGroup
            id="settings-game"
            title={t("Juego")}
            description={t("Para todas las instancias. Cada una puede tener los suyos.")}
          >
            <GameSettingsRows
              systemRamMb={systemRamMb}
              value={{
                width: game.width,
                height: game.height,
                fullscreen: game.fullscreen,
                memoryMin: mbFromString(game.memory_min, 512),
                memoryMax: mbFromString(game.memory_max, 2048),
              }}
              onChange={setGame}
              onMemoryPreview={(memory) => setGame(memory, false)}
            />
          </SettingsGroup>

          <SettingsGroup id="settings-client" title="Client">
            <SwitchRow
              label={t("Minimizar al jugar")}
              description={t("Minimiza el client cuando se inicia una instancia.")}
              isSelected={app.hide_on_launch}
              onChange={(selected) => set("app", "hide_on_launch", selected)}
            />
            <SettingRow
              stacked
              label={t("Carpeta de instalación")}
              description={t("Donde se guardan el juego, Java, las instancias y sus archivos.")}
            >
              <div className="flex gap-1.5">
                <Button
                  variant="tertiary"
                  aria-label={t("Abrir la carpeta de instalación")}
                  className="min-w-0 flex-1 justify-start bg-field hover:bg-field-hover"
                  onPress={() => void openInstallDir()}
                >
                  <FolderOpenIcon className="text-muted" />
                  <span className="truncate font-normal">
                    {app.installation_directory}
                  </span>
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => void chooseInstallDir()}
                >
                  {t("Cambiar")}
                </Button>
              </div>
            </SettingRow>
          </SettingsGroup>

          <SettingsGroup id="settings-interface" title={t("Interfaz")}>
            <SettingRow
              label={t("Idioma")}
              description={t("El client se recarga al cambiarlo.")}
            >
              <LanguagePicker />
            </SettingRow>
            <SwitchRow
              label={t("Intro al abrir")}
              description={t("La animación de la marca cada vez que abres el client.")}
              isSelected={prefs.intro}
              isDisabled={prefs.reduceMotion}
              onChange={(value) => setPref("intro", value)}
            />
            <SwitchRow
              label={t("Sonido de la intro")}
              isSelected={prefs.introSound}
              isDisabled={!prefs.intro || prefs.reduceMotion}
              onChange={(value) => setPref("introSound", value)}
            />
            <SwitchRow
              label={t("Marco del sistema")}
              description={t(
                "Usa la barra de título de tu sistema en lugar de la del client. Actívala si mover o cambiar el tamaño de la ventana falla.",
              )}
              isSelected={prefs.nativeFrame}
              onChange={(value) => {
                setPref("nativeFrame", value);
                applyWindowFrame();
              }}
            />
            <SwitchRow
              label={t("Reducir animaciones")}
              description={t(
                "Quita la intro y los movimientos de la interfaz. Útil en equipos lentos o si el movimiento te molesta.",
              )}
              isSelected={prefs.reduceMotion}
              onChange={(value) => {
                setPref("reduceMotion", value);
                applyMotion();
              }}
            />
          </SettingsGroup>

          <SettingsGroup
            id="settings-network"
            title={t("Conexión")}
            description={t("Si las descargas fallan, empieza por aquí.")}
          >
            <SettingRow
              stacked
              label={
                <span className="flex justify-between gap-4">
                  {t("Descargas simultáneas")}
                  <span className="tabular-nums">
                    {app.download_concurrency}
                  </span>
                </span>
              }
              description={t(
                "Cuántos archivos se descargan a la vez. Bájalo si tu red es inestable.",
              )}
            >
              <Slider
                aria-label={t("Descargas simultáneas")}
                minValue={1}
                maxValue={64}
                step={1}
                value={app.download_concurrency}
                onChange={(v) =>
                  set("app", "download_concurrency", v as number, false)
                }
                onChangeEnd={(v) => void save("app.download_concurrency", v)}
              >
                <SliderTrack />
              </Slider>
            </SettingRow>
            <SwitchRow
              label={t("DNS de Cloudflare (1.1.1.1)")}
              description={t(
                "Resuelve las descargas por DNS-over-HTTPS. Actívalo solo si la instalación falla por un DNS bloqueado o secuestrado por tu red.",
              )}
              isSelected={app.cloudflare_dns}
              onChange={(selected) => set("app", "cloudflare_dns", selected)}
            />
            <SwitchRow
              label={t("Forzar IPv4")}
              description={t(
                "Ignora las direcciones IPv6 al descargar. Actívalo si la instalación falla en tu red pero funciona con una VPN.",
              )}
              isSelected={app.force_ipv4}
              onChange={(selected) => set("app", "force_ipv4", selected)}
            />
          </SettingsGroup>

          <SettingsGroup id="settings-about" title={t("Acerca de")}>
            <SettingRow
              label={`Elysis Client ${version}`}
              description={
                update.status === "downloading"
                  ? t("Descargando la versión {version}: {progress}%", {
                      version: update.version ?? "",
                      progress: update.downloadProgress,
                    })
                  : update.status === "downloaded"
                    ? t("La versión {version} se instala al cerrar el client.", {
                        version: update.version ?? "",
                      })
                    : update.status === "checking"
                      ? t("Buscando actualizaciones…")
                      : t("Las actualizaciones se instalan solas.")
              }
            >
              <Button
                variant="tertiary"
                size="sm"
                onPress={() => navigate("/credits")}
              >
                {t("Créditos y licencia")}
              </Button>
            </SettingRow>
            <SettingRow
              label={t("Registros")}
              description={t(
                "Lo que hizo el client en cada sesión. Si algo falla, este archivo ayuda a encontrar la causa.",
              )}
            >
              <Button
                variant="tertiary"
                size="sm"
                onPress={() =>
                  void invoke("open_logs_folder").catch(() =>
                    toast.danger(t("No se pudo abrir la carpeta")),
                  )
                }
              >
                <FolderOpenIcon />
                {t("Abrir carpeta")}
              </Button>
            </SettingRow>
            <SettingRow
              label={t("Privacidad y datos")}
              description={t("Qué datos usa el client y para qué.")}
            >
              <Link
                href="https://elysiscreative.com/client/policies"
                className="text-sm"
              >
                {t("Leer la política")}
                <Link.Icon />
              </Link>
            </SettingRow>
            <p className="pt-3 text-xs text-muted">
              © {new Date().getFullYear()} Elysis Creative™
            </p>
          </SettingsGroup>
        </div>
      </div>
    </main>
  );
}
