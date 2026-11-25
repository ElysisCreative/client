import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useAuthStore } from "./authStore";
import { useActivityStore } from "./activityStore";
import { toast } from "@heroui/react";
import {
  PROVIDERS_LIST,
  PROVIDERS,
  type ProviderId,
} from "~/data/providers.data";
import { requestInstanceCode } from "~/utils/instanceCodeRequest";
import type { InstanceDto } from "@hostmylauncher/tauri";
import {
  bridgeErrorMessage,
  hml,
  instanceCodes,
  isBridgeError,
  PROVIDER_IDS,
  runOperation,
  toInstance,
} from "~/utils/hostmylauncher";

interface InstanceStore {
  provider: ProviderId;
  remote: Instance[];
  installed: Map<string, InstalledInstance>;
  loading: boolean;
  running: string[];
  pendingLaunch: string[];
  pendingStop: string[];
  /** Being installed or updated (also while a launch checks its files). */
  installing: string[];
  /** Being verified or repaired on request. */
  verifying: string[];
  /** Shows an instance resolved by access code in the remote catalog. */
  addRemote: (instance: Instance) => void;
  launch: (id: string) => Promise<boolean>;
  stop: (id: string) => Promise<boolean>;
  install: (
    id: string,
  ) => Promise<{ instance?: Instance; code?: string | null } | never>;
  checkAndOnlyInstall: (
    scope: "minecraft" | "instance",
    id: string,
  ) => Promise<boolean>;
  remove: (id: string) => Promise<void>;
  reload: (launcherId: ProviderId) => Promise<void>;
  init: () => void;
}

const getSavedProvider = (): ProviderId => {
  const saved = localStorage.getItem("selectedProvider") as ProviderId;
  if (saved && PROVIDERS.has(saved)) return saved;
  return PROVIDERS_LIST[0].id;
};

const errorText = (error: unknown, fallback: string) =>
  typeof error === "string" ? error : fallback;

/** Resolves once `done()` holds, or with false after `timeoutMs`. */
async function waitFor(done: () => boolean, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return true;
}

/** Runs `task` with the instance listed under `key`, and clears its progress. */
async function marked<T>(
  key: "installing" | "verifying",
  id: string,
  task: () => Promise<T>,
): Promise<T> {
  const { getState, setState } = useInstanceStore;
  setState({ [key]: [...getState()[key], id] });
  try {
    return await task();
  } finally {
    setState({ [key]: getState()[key].filter((i) => i !== id) });
    useActivityStore.getState().clear(id);
  }
}

let initialized = false;
let loginToastId: string | null = null;
// Only the latest reload may publish its results.
let reloadGeneration = 0;
// Instances shown through an access code. The live catalog only lists public
// instances, so these are kept across its updates until the provider changes.
const byCode = new Map<string, Instance>();

export const useInstanceStore = create<InstanceStore>((set, get) => ({
  provider: getSavedProvider(),
  remote: [],
  installed: new Map(),
  loading: false,
  running: [],
  pendingLaunch: [],
  pendingStop: [],
  installing: [],
  verifying: [],

  addRemote: (instance) => {
    byCode.set(instance.id, instance);
    const remote = get().remote;
    if (!remote.some((i) => i.id === instance.id))
      set({ remote: [...remote, instance] });
  },
  launch: async (id: string) => {
    const account = useAuthStore.getState().getSelected();
    const accessToken = account?.minecraft?.access_token;

    if (!account || (account.type !== "offline" && !accessToken)) {
      const toastOptions = {
        description: "Elegí una cuenta para continuar.",
        actionProps: {
          children: "Iniciar sesión",
          onPress: () => window.dispatchEvent(new Event("open-main-menu")),
        },
      };

      if (loginToastId) {
        toast.update(loginToastId, "Inicia sesión para jugar", toastOptions);
      } else {
        const id = toast("Inicia sesión para jugar", {
          ...toastOptions,
          onClose: () => {
            if (loginToastId === id) loginToastId = null;
          },
        });
        loginToastId = id;
      }
      return false;
    }
    if (get().pendingLaunch.includes(id)) return false;
    set({ pendingLaunch: [...get().pendingLaunch, id] });

    try {
      const { instance } = await get().install(id);
      if (!instance) return false;

      if (account.type === "offline" && !instance.users.noPremium) {
        toast("Inicia sesión para jugar", {
          description: "Esta instancia requiere iniciar con Microsoft.",
        });
        return false;
      }

      await invoke("launch_instance", {
        instanceId: instance.id,
        username: account.minecraft.name,
        uuid: account.minecraft.uuid,
        accessToken: accessToken ?? "",
        xboxAccount: account.minecraft.xboxAccount,
        userProperties: account.minecraft.user_properties,
      });

      const installed = get().installed.get(id);
      set({
        running: [...get().running, id],
        installed: installed
          ? new Map(get().installed).set(id, {
              ...installed,
              last_played: new Date().toISOString(),
            })
          : get().installed,
      });
      return true;
    } catch (err) {
      console.error(err);
      toast.danger("Error de lanzamiento", {
        description: errorText(
          err,
          "Ocurrio un error durante el proceso de lanzamiento",
        ),
      });
      return false;
    } finally {
      set({ pendingLaunch: get().pendingLaunch.filter((s) => s !== id) });
    }
  },
  stop: async (id: string) => {
    if (get().pendingStop.includes(id)) return false;
    set({ pendingStop: [...get().pendingStop, id] });
    try {
      await invoke("stop_instance", { instanceId: id });
      return true;
    } catch (err) {
      console.error(err);
      set({
        pendingStop: get().pendingStop.filter((instanceId) => instanceId !== id),
      });
      toast.danger("No se pudo detener la instancia", {
        description: "Cerrá Minecraft manualmente y volvé a intentar.",
      });
      return false;
    }
  },
  install: (id: string) =>
    marked("installing", id, async () => {
      const failed = (description: string) => {
        toast.danger("No se pudo instalar la instancia", { description });
        return {};
      };

      let remote: Instance | null;
      try {
        remote = await getRemoteInstance(id, { fresh: true });
      } catch (err) {
        console.error(err);
        return failed(bridgeErrorMessage(err));
      }
      if (!remote) return failed("No se encontró la instancia.");
      const launcherId = remote.provider;

      let code = instanceCodes.get(launcherId, id);
      if (remote.locked && !code) {
        code = await requestInstanceCode();
        if (!code) {
          toast("Código necesario", {
            description: `Necesitas el codigo para poder jugar ${remote.title}`,
          });
          return {};
        }
        let match: Instance | null = null;
        try {
          match = await resolveCode(code);
        } catch (err) {
          return failed(bridgeErrorMessage(err));
        }
        if (match?.id !== id) {
          toast.danger("Código incorrecto", {
            description: `Necesitas el codigo para poder jugar ${remote.title}`,
          });
          return {};
        }
      }

      // create/update the local entry (it owns the folder the bridge writes to)
      try {
        const installedData = await invoke<InstalledInstance>("create_instance", {
          launcherId,
          id,
          slug: remote.slug,
          title: remote.title,
          minecraftVersion: remote.minecraft_version,
          loaderType: remote.loader.type || "",
          loaderBuild: remote.loader.build || "latest",
          icon: remote.icon,
          landscape: remote.landscape,
          javaVersion: remote.java_version,
          sugestedRam: remote.sugested_ram,
        });
        set({
          installed: new Map(get().installed).set(installedData.id, installedData),
        });
      } catch (err) {
        console.error(err);
        return failed(
          errorText(err, "Error inesperado durante el proceso de instalación"),
        );
      }

      try {
        const result = await runOperation(launcherId, id, "sync", code);
        if (result.status === "failed") {
          // A wrong or revoked code answers like a missing instance.
          const badCode =
            code &&
            (result.error?.code === "unauthorized" ||
              result.error?.code === "not_found");
          if (badCode) {
            instanceCodes.delete(launcherId, id);
            return failed("El código de acceso ya no es válido. Ingresalo de nuevo.");
          }
          return failed(bridgeErrorMessage(result.error));
        }
      } catch (err) {
        console.error(err);
        return failed(bridgeErrorMessage(err));
      }

      try {
        await invoke("install_minecraft", { instanceId: id, force: false });
      } catch (err) {
        console.error(err);
        return failed(errorText(err, "No se pudo instalar Minecraft."));
      }
      return { instance: remote, code };
    }),
  checkAndOnlyInstall: (scope, id) =>
    marked("verifying", id, async () => {
      const instance = get().installed.get(id);
      if (!instance) {
        toast("Instancia no instalada", {
          description:
            "Solo se puede verificar o reinstalar una instancia ya instalada.",
        });
        return false;
      }
      const title = instance.title ?? "la instancia";
      const failed = (description: string) => {
        toast.danger(`No se pudo verificar ${title}`, { description });
        return false;
      };

      if (scope === "minecraft") {
        try {
          await invoke("install_minecraft", { instanceId: id, force: true });
          toast.success("Archivos de Minecraft verificados", {
            description: title,
          });
          return true;
        } catch (err) {
          console.error(err);
          return failed(errorText(err, "Error durante la verificación de Minecraft."));
        }
      }

      const launcherId = instance.launcher_id;
      if (!launcherId) {
        return failed("Volvé a instalar la instancia desde el inicio.");
      }
      try {
        // Repair checks every file against the provider and restores what differs.
        const result = await runOperation(
          launcherId,
          id,
          "repair",
          instanceCodes.get(launcherId, id),
        );
        if (result.status === "failed") return failed(bridgeErrorMessage(result.error));
        const repaired =
          result.result?.kind === "repair" ? result.result.repaired : 0;
        toast.success("Archivos de instancia verificados", {
          description:
            repaired > 0
              ? `${title}: se restauraron ${repaired} archivos.`
              : title,
        });
        return true;
      } catch (err) {
        console.error(err);
        return failed(bridgeErrorMessage(err));
      }
    }),
  remove: async (id) => {
    const original = get().installed.get(id);
    if (!original) return;

    const revert = () => {
      set({ installed: new Map(get().installed).set(id, original) });
    };
    const installed = new Map(get().installed);
    installed.delete(id);
    set({ installed });

    try {
      // Si la instancia está corriendo, detenerla y esperar a que el proceso
      // termine: borrar archivos abiertos falla en Windows y es frágil en
      // macOS/Linux. El backend también rechaza borrar mientras corre.
      if (get().running.includes(id)) {
        try {
          await invoke("stop_instance", { instanceId: id });
        } catch (err) {
          console.error("stop_instance failed; aborting uninstall", err);
        }
        const stopped = await waitFor(() => !get().running.includes(id), 15000);
        if (!stopped) {
          toast.danger("No se pudo detener la instancia", {
            description: "Cerrá Minecraft manualmente antes de eliminar.",
          });
          revert();
          return;
        }
      }

      const result = await invoke<{ deleted: boolean; path: string }>(
        "uninstall_instance",
        { id },
      );
      if (!result.deleted) {
        console.warn(
          `uninstall_instance: carpeta no encontrada en ${result.path}, se limpió solo el estado`,
        );
      }
    } catch (err) {
      console.error("uninstall_instance failed", err);
      toast.danger("No se pudo eliminar la instancia", {
        description: errorText(err, "Reintentá o reiniciá el launcher."),
      });
      revert();
    }
  },
  reload: async (launcherId?: ProviderId) => {
    const generation = ++reloadGeneration;
    const providerId = launcherId || get().provider;
    const providerChanged = launcherId && launcherId !== get().provider;
    if (providerChanged) byCode.clear();
    set({
      provider: providerId,
      remote: providerChanged ? [] : get().remote,
      loading: true,
    });
    localStorage.setItem("selectedProvider", providerId);

    const [listInstalled, remote] = await Promise.all([
      invoke<InstalledInstance[]>("list_instances"),
      watchRemote(providerId),
    ]);
    if (generation !== reloadGeneration) return;
    const installed = new Map(listInstalled.map((i) => [i.id, i]));
    set({ installed, remote: withCodeResolved(remote), loading: false });
  },
  init: () => {
    if (initialized) {
      console.warn("useInstanceStore is already initialized");
      return;
    }
    initialized = true;

    invoke<string[]>("get_running_instances")
      .then((running) => set({ running }))
      .catch((err) => console.error("get_running_instances failed", err));

    listen<string>("minecraft-closed", (event) => {
      const instanceId = event.payload;
      set({
        running: get().running.filter((s) => s !== instanceId),
        pendingStop: get().pendingStop.filter((s) => s !== instanceId),
      });
    });

    listen<string>("minecraft-corrupt", (event) => {
      const instanceId = event.payload;
      const wasStopping = get().pendingStop.includes(instanceId);
      set({
        running: get().running.filter((s) => s !== instanceId),
        pendingStop: get().pendingStop.filter((s) => s !== instanceId),
      });
      if (wasStopping) return;
      toast.danger("Instalación corrupta", {
        description:
          "Minecraft cerró inesperadamente por archivos dañados. Reinstala la instancia para solucionarlo.",
      });
    });

    // Live catalog of the selected provider (started by `reload`). A snapshot
    // of the previous provider can still arrive right after switching.
    hml.subscribeCatalog(
      (snapshot) => {
        if (snapshot.launcherId !== get().provider) return;
        set({
          remote: withCodeResolved(toRemote(snapshot.instances, snapshot.launcherId)),
        });
      },
      (err) => console.error("catalog subscription failed", err),
    );

    listen("close-blocked", () => {
      toast("Hay una instalación en curso", {
        description: "Esperá a que termine para cerrar el launcher.",
      });
    });

    listen<{ sugested_ram_mb: number; total_ram_mb: number }>(
      "skip-sugested-ram",
      (event) => {
        const { sugested_ram_mb, total_ram_mb } = event.payload;
        toast("RAM sugerida no aplicada", {
          description: `Esta instancia sugiere ${sugested_ram_mb} MB de RAM, pero tu equipo tiene ${total_ram_mb} MB. Se usará la configuración global.`,
        });
      },
    );
  },
}));

const instancesCache = new Map<string, Instance>();

function remember(instance: Instance): Instance | null {
  // do not allow instances that belong to other providers
  if (!PROVIDERS.has(instance.provider as ProviderId)) return null;
  instancesCache.set(instance.id, instance);
  return instance;
}

function toRemote(list: InstanceDto[], launcherId: string): Instance[] {
  return list
    .map((dto) => remember(toInstance(dto, launcherId)))
    .filter((i): i is Instance => i !== null);
}

/** Public catalog plus the instances added through an access code. */
function withCodeResolved(list: Instance[]): Instance[] {
  const ids = new Set(list.map((i) => i.id));
  return [...list, ...[...byCode.values()].filter((i) => !ids.has(i.id))];
}

/**
 * Public catalog of one provider, kept live from now on: later changes arrive
 * through `subscribeCatalog` (see `init`). Watching another provider closes the
 * previous connection. Empty on failure (logged), and then nothing is watched.
 */
async function watchRemote(launcherId: ProviderId): Promise<Instance[]> {
  try {
    return toRemote(await hml.watchCatalog({ launcherId }), launcherId);
  } catch (e) {
    console.error(`Error al obtener instancias de ${launcherId}`, e);
    return [];
  }
}

/**
 * Resolves an access code across the known providers and saves it for that
 * instance. Null when no instance matches; throws when the lookup itself fails.
 */
export async function resolveCode(code: string): Promise<Instance | null> {
  try {
    const dto = await hml.resolveByCode({ launcherIds: PROVIDER_IDS, code });
    const instance = remember(toInstance(dto));
    if (instance) instanceCodes.set(instance.provider, instance.id, code);
    return instance;
  } catch (e) {
    if (isBridgeError(e) && e.code === "not_found") return null;
    throw e;
  }
}

/**
 * One remote instance by ID. Tries the provider it was seen under, the one it
 * was installed from and the selected one; hidden instances are re-resolved
 * with their saved access code. Null when not found; throws on other failures.
 */
export async function getRemoteInstance(
  id: string,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<Instance | null> {
  const cached = instancesCache.get(id);
  if (cached && !fresh) return cached;

  const state = useInstanceStore.getState();
  const launcherIds = [
    ...new Set(
      [cached?.provider, state.installed.get(id)?.launcher_id, state.provider].filter(
        (l): l is string => !!l && PROVIDERS.has(l as ProviderId),
      ),
    ),
  ];
  for (const launcherId of launcherIds) {
    try {
      const dto = await hml.getInstance({ launcherId, instanceId: id });
      const instance = remember(toInstance(dto, launcherId));
      if (instance) return instance;
    } catch (e) {
      if (!isBridgeError(e) || e.code !== "not_found") throw e;
    }
  }
  for (const launcherId of launcherIds) {
    const code = instanceCodes.get(launcherId, id);
    if (!code) continue;
    const instance = await resolveCode(code);
    if (instance?.id === id) return instance;
  }
  return null;
}
