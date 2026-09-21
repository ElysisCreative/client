import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useAuthStore } from "./authStore";
import { toast } from "@heroui/react";
import {
  PROVIDERS_LIST,
  PROVIDERS,
  type ProviderId,
} from "~/data/providers.data";
import { requestInstanceCode } from "~/utils/instanceCodeRequest";

interface InstanceStore {
  provider: ProviderId;
  remote: Instance[];
  installed: Map<string, InstalledInstance>;
  loading: boolean;
  running: string[];
  pendingLaunch: string[];
  pendingStop: string[];
  getBy: ({ code }: { code?: string }) => Promise<boolean>;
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

let initialized = false;
let loginToastId: string | null = null;

export const useInstanceStore = create<InstanceStore>((set, get) => ({
  provider: getSavedProvider(),
  remote: [],
  installed: new Map(),
  loading: false,
  running: [],
  pendingLaunch: [],
  pendingStop: [],

  getBy: async ({ code }) => {
    if (!code) return false;
    let remote = get().remote;
    const instance = (await getRemote({ code }))[0];

    if (!instance) {
      toast.danger("Código incorrecto", {
        description: "El código no coincidio con ninguna instancia existente",
      });
      return false;
    }
    if (!remote.some((i) => i.id === instance.id))
      remote = [...remote, instance];

    set({ remote });
    return true;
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
    set({ pendingLaunch: [...get().pendingLaunch, id] });

    const { instance } = await get().install(id);
    if (!instance) {
      set({ pendingLaunch: get().pendingLaunch.filter((s) => s !== id) });
      return false;
    }

    if (account.type === "offline" && !instance.users?.noPremium) {
      set({ pendingLaunch: get().pendingLaunch.filter((s) => s !== id) });
      toast("Inicia sesión para jugar", {
        description: instance.users?.noPremium
          ? "Esta instancia requiere iniciar con Microsoft."
          : undefined,
      });
      return false;
    }

    try {
      await invoke("launch_instance", {
        instanceId: instance.id,
        username: account.minecraft.name,
        uuid: account.minecraft.uuid,
        accessToken: accessToken ?? "",
        xboxAccount: account.minecraft.xboxAccount,
        userProperties: account.minecraft.user_properties,
      });

      set({
        pendingLaunch: get().pendingLaunch.filter((s) => s !== id),
        running: [...get().running, id],
        installed: new Map(get().installed).set(id, {
          ...get().installed.get(id)!,
          last_played: new Date().toISOString(),
        }),
      });
    } catch (err) {
      console.error(err);
      set({ pendingLaunch: get().pendingLaunch.filter((s) => s !== id) });
      toast.danger("Error de lanzamiento", {
        description: "Ocurrio un error durante el proceso de lanzamiento",
      });
      return false;
    }
    return true;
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
  install: async (id: string) => {
    const installed = get().installed;
    const isInstalled = installed.has(id);
    const remote = (await getRemote({ id }))[0];

    let sessionCode = sessionStorage.getItem(remote.id);
    if (sessionCode) localStorage.setItem(remote.id, sessionCode);
    let code = sessionCode || localStorage.getItem(remote.id);
    if (remote.locked && !code) {
      code = await requestInstanceCode();
      if (!code) {
        toast("Código necesario", {
          description: `Necesitas el codigo para poder jugar ${remote.title}`,
        });
        return {};
      }
      const correct = Boolean((await getRemote({ code }))[0]);
      if (!correct) {
        toast.danger("Código incorrecto", {
          description: `Necesitas el codigo para poder jugar ${remote.title}`,
        });
        return {};
      }
    }

    if (!isInstalled && !remote) return {};
    let installedData = installed.get(id);
    const instance = {
      ...installedData,
      ...remote,
    };

    // create/update instance
    try {
      installedData = await invoke<InstalledInstance>("create_instance", {
        id,
        slug: instance.slug,
        title: instance.title,
        minecraftVersion: instance.minecraft_version,
        loaderType: instance.loader.type || "",
        loaderBuild: instance.loader.build || "latest",
        icon: instance.icon,
        landscape: instance.landscape,
        javaVersion: instance.java_version,
        sugestedRam: instance.sugested_ram,
      });
      const next = new Map(get().installed);
      next.set(installedData.id, installedData);
      set({ installed: next });
    } catch (err) {
      console.error(err);
      toast.danger("No se pudo instalar la instancia", {
        description: "Error inesperado durante el proceso de instalación",
      });
      return {};
    }

    try {
      await invoke("install_instance_full", {
        instanceId: instance.id,
        instanceCode: code,
        ignoredPaths: [],
        force: false,
      });
    } catch (err) {
      console.error(err);
      toast.danger("No se pudo instalar la instancia", {
        description: "Error inesperado durante el proceso de instalación",
      });
      return {};
    }
    return { instance, code };
  },
  checkAndOnlyInstall: async (scope, id) => {
    const installed = get().installed;
    if (!installed.has(id)) {
      toast("Instancia no instalada", {
        description:
          "Solo se puede verificar o reinstalar una instancia ya instalada.",
      });
      return false;
    }

    const instance = installed.get(id);
    const title = instance?.title ?? "la instancia";

    try {
      if (scope === "minecraft") {
        await invoke("install_minecraft", {
          instanceId: id,
          force: true,
        });
        toast.success("Archivos de Minecraft verificados", {
          description: title,
        });
      } else {
        await invoke("install_instance_files", {
          instanceId: id,
          instanceCode: null,
          ignoredPaths: [],
          force: true,
        });
        toast.success("Archivos de instancia verificados", {
          description: title,
        });
      }
      return true;
    } catch (err) {
      console.error(err);
      toast.danger(`No se pudo verificar ${title}`, {
        description:
          scope === "minecraft"
            ? "Error durante la verificación de Minecraft."
            : "Error durante la verificación de los archivos de instancia.",
      });
      return false;
    }
  },
  remove: async (id) => {
    const original = get().installed.get(id);
    if (!original) return;

    const installed = new Map(get().installed);
    installed.delete(id);
    set({ installed });

    try {
      // Si la instancia está corriendo, detenerla antes. En Windows los file
      // locks del proceso Minecraft hacen que `remove_dir_all` falle; en
      // macOS/Linux eliminar el cwd de un proceso vivo también es problemático.
      if (get().running.includes(id)) {
        try {
          await invoke("stop_instance", { instanceId: id });
        } catch (err) {
          console.error("stop_instance failed; aborting uninstall", err);
          toast.danger("No se pudo detener la instancia", {
            description: "Cerrá Minecraft manualmente antes de eliminar.",
          });
          const reverted = new Map(get().installed);
          reverted.set(id, original);
          set({ installed: reverted });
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
        description: "Reintentá o reiniciá el launcher.",
      });
      get().reload(get().provider);
    }
  },
  reload: async (launcherId?: ProviderId) => {
    const providerId = launcherId || get().provider;
    const providerChanged = launcherId && launcherId !== get().provider;
    set({
      provider: providerId,
      remote: providerChanged ? [] : get().remote,
      loading: true,
    });
    localStorage.setItem("selectedProvider", providerId);

    const listInstalled = (await invoke(
      "list_instances",
    )) as InstalledInstance[];
    const installed = new Map(listInstalled.map((i) => [i.id, i]));
    const remote = await getRemote({ launcherId });
    set({ installed, remote, loading: false });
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

export async function getRemote({
  launcherId,
  id,
  code,
  cache = true,
}: {
  launcherId?: string;
  id?: string;
  code?: string;
  cache?: boolean;
}): Promise<Instance[]> {
  // use optional cache when call to get a single instance
  if (id && cache && instancesCache.has(id)) {
    return [instancesCache.get(id)!];
  }

  const invokeFunc = !launcherId ? "get_instance" : "get_instances";
  if (!launcherId && !id && !code) return [];

  try {
    const result = (await invoke(invokeFunc, {
      launcherId,
      id,
      code,
    })) as Instance | Instance[];
    // do not allow instances that belong to other providers
    const instances = (Array.isArray(result) ? result : [result])?.filter((i) =>
      PROVIDERS.has(i.provider as ProviderId),
    );
    instances.forEach((i) => instancesCache.set(i.id, i));
    return instances;
  } catch (e) {
    console.error(
      `Error al obtener instancia(s) con params { launcherId: ${launcherId}, id: ${id}, code: ${code} }`,
      e,
    );
    return [];
  }
}
