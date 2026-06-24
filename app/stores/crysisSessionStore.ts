import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "@heroui/react";
import { useAuthStore } from "./authStore";

/*
 * Sesión de cuenta Crysis (única, separada del listado de cuentas Minecraft).
 * El login se hace por handoff loopback + OTT en el backend (`login_crysis`);
 * el bearer queda en el keychain del SO y acá solo guardamos la identidad de
 * alcance reducido. Al iniciar, el backend también agrega una cuenta `offline`
 * derivada al authStore vía el evento `login_result` (no se maneja aquí).
 */
interface CrysisSessionState {
  session: CrysisSession | null;
  loading: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  setMinecraftName: (name: string) => Promise<void>;
  init: () => Promise<void>;
}

let initialized = false;

export const useCrysisSessionStore = create<CrysisSessionState>((set, get) => ({
  session: null,
  loading: false,

  login: async () => {
    set({ loading: true });
    try {
      // Abre el navegador y arma el listener; el resultado llega por evento.
      await invoke("login_crysis");
    } catch (e) {
      set({ loading: false });
      toast.danger("No se pudo iniciar sesión con Crysis", {
        description: String(e),
      });
    }
  },

  logout: async () => {
    const session = get().session;
    try {
      await invoke("logout_crysis");
    } catch (e) {
      console.error("Error cerrando sesión Crysis:", e);
    }
    // La cuenta offline ligada a Crysis solo se va al deslogear (no se borra a
    // mano): la quitamos del listado junto con la sesión.
    if (session?.accountUuid) {
      useAuthStore.getState().logout(session.accountUuid);
    }
    set({ session: null });
  },

  setMinecraftName: async (name: string) => {
    const session = get().session;
    if (!session) throw new Error("No hay una sesión Crysis activa");
    const oldUuid = session.accountUuid;
    // El backend valida (no premium, formato); devuelve la identidad actualizada.
    const updated = await invoke<CrysisSession>("set_crysis_minecraft_name", {
      name,
    });
    set({ session: updated });
    // El uuid offline se deriva del nombre, así que cambia: reemplazamos la
    // cuenta (mismo lugar en el listado) en vez de renombrar in-place.
    const newName = updated.minecraft?.name ?? name;
    useAuthStore.getState().replaceAccount(oldUuid, {
      type: "offline",
      minecraft: { name: newName, uuid: updated.accountUuid },
    });
    toast(`Nombre actualizado a ${newName}`);
  },

  init: async () => {
    if (initialized) {
      console.warn("useCrysisSessionStore is already initialized");
      return;
    }
    initialized = true;

    listen<{ ok: boolean; data?: CrysisSession; error?: string }>(
      "crysis_login_result",
      ({ payload }) => {
        set({ loading: false });
        if (!payload.ok || !payload.data) {
          if (payload.error) {
            toast.danger("No se pudo iniciar sesión con Crysis", {
              description: payload.error,
            });
          }
          return;
        }
        set({ session: payload.data });
        toast(
          `Sesión Crysis iniciada como ${
            payload.data.displayName || payload.data.username
          }`,
        );
      },
    );

    // Restaura la sesión guardada (valida el bearer del keychain contra la web).
    try {
      const restored = await invoke<CrysisSession | null>("get_crysis_session");
      if (restored) set({ session: restored });
    } catch (e) {
      console.error("Error restaurando sesión Crysis:", e);
    }
  },
}));
