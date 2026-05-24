import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useAuthStore } from "./authStore";
import { toast } from "@heroui/react";
import { PROVIDERS_LIST } from "~/data/providers.data";

interface InstanceStore {
  remote: Instance[];
  installed: Map<string, InstalledInstance>;
  loading: boolean;
  running: string[];
  pendingLaunch: string[];
  launch: (launcherId: string, id: string, code?: string) => Promise<boolean>;
  install: (
    launcherId: string,
    id: string,
    code?: string,
  ) => Promise<Instance | null>;
  remove: (id: string) => void;
  reload: (launcherId: string) => Promise<void>;
  init: () => void;
}

let initialized = false;

export const useInstanceStore = create<InstanceStore>((set, get) => ({
  remote: [],
  installed: new Map(),
  loading: false,
  running: [],
  pendingLaunch: [],

  launch: async (launcherId: string, id: string) => {
    const account = useAuthStore.getState().getSelected();
    const accessToken = account?.minecraft?.access_token;

    // if (!accessToken) {
    //   toast("Inicia sesión para jugar");
    //   return false;
    // }
    set({ pendingLaunch: [...get().pendingLaunch, id] });

    const instance = await get().install(launcherId, id);
    if (!instance) {
      set({ pendingLaunch: get().pendingLaunch.filter((s) => s !== id) });
      return false;
    }

    // if (account.type === "offline" && !instance.users?.noPremium) {
    //   set({ pendingLaunch: get().pendingLaunch.filter((s) => s !== id) });
    //   toast("Inicia sesión para jugar", {
    //     description: instance.users?.noPremium
    //       ? "Esta instancia requiere iniciar con Microsoft."
    //       : undefined,
    //   });
    //   return false;
    // }

    try {
      await invoke("launch_instance", {
        instanceId: instance.id,
        // username: account.minecraft.name,
        username: "testeo",
        // uuid: account.minecraft.uuid,
        uuid: "00000000-0000-0000-0000-000000000000",
        // token: accessToken,
        token: "none",
      });
    } catch (err) {
      console.error(err);
      toast.danger("Error de lanzamiento", {
        description: "Ocurrio un error durante el proceso de lanzamiento",
      });
      return false;
    }
    set({
      pendingLaunch: get().pendingLaunch.filter((s) => s !== id),
      running: [...get().running, id],
    });
    return true;
  },
  install: async (launcherId: string, id: string) => {
    const installed = get().installed;
    const isInstalled = installed.has(id);
    const remote = (await getRemote({ launcherId, id }))[0];

    let code = localStorage.getItem(remote.id);
    if (remote.locked && !code) {
      // pedir codigo
      code = prompt("codigo");
      if (!code) {
        toast("Código necesario", {
          description: `Necesitas el codigo para poder jugar ${remote.title}`,
        });
        return null;
      }
      const correct = Boolean((await getRemote({ launcherId, code }))[0]);
      if (!correct) {
        toast.danger("Código incorrecto", {
          description: `Necesitas el codigo para poder jugar ${remote.title}`,
        });
        return null;
      }
    }

    if (!isInstalled && !remote) return null;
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
      });
      installed.set(installedData.id, installedData);
      set({ installed });
    } catch (err) {
      console.error(err);
      toast.danger("No se pudo instalar la instancia", {
        description: "Error inesperado durante el proceso de instalación",
      });
      return null;
    }

    try {
      await invoke("install_instance_full", {
        instanceId: instance.id,
        instanceCode: code,
        ignoredPaths: [],
      });
    } catch (err) {
      console.error(err);
      toast.danger("No se pudo instalar la instancia", {
        description: "Error inesperado durante el proceso de instalación",
      });
      return null;
    }
    return instance;
  },
  remove: (id) => {
    const installed = get().installed;
    installed.delete(id);
    set({ installed });

    try {
      invoke("uninstall_instance", { id });
    } catch {}
  },
  reload: async (launcherId: string) => {
    set({ remote: [], loading: true });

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
    get().reload(PROVIDERS_LIST[0].id);

    listen<string>("minecraft-closed", (event) => {
      const instanceId = event.payload;
      set({
        running: get().running.filter((s) => s !== instanceId),
      });
    });
  },
}));

const instancesCache = new Map<string, Instance>();

export async function getRemote({
  launcherId,
  id,
  code,
  cache = true,
}: {
  launcherId: string;
  id?: string;
  code?: string;
  cache?: boolean;
}): Promise<Instance[]> {
  // use optional cache when call to get a single instance
  if (id && cache && instancesCache.has(`${launcherId}-${id}`)) {
    return [instancesCache.get(`${launcherId}-${id}`)!];
  }

  const invokeFunc = id || code ? "get_instance" : "get_instances";
  try {
    const result = (await invoke(invokeFunc, {
      launcherId,
      id,
      code,
    })) as Instance | Instance[];
    const instances = Array.isArray(result) ? result : [result];
    instances.forEach((i) => instancesCache.set(`${i.provider}-${i.id}`, i));
    return instances;
  } catch (e) {
    console.error(e);
    return [];
  }
}
