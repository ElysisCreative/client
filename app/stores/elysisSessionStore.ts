import { t } from "~/i18n";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "@heroui/react";
import { useAuthStore } from "./authStore";

/*
 * Sesión de cuenta Elysis (única, separada del listado de cuentas Minecraft).
 * El login se hace por handoff loopback + OTT en el backend (`login_elysis`);
 * el bearer queda en el keychain del SO y acá solo guardamos la identidad de
 * alcance reducido. Al iniciar, el backend también agrega una cuenta `offline`
 * derivada al authStore vía el evento `login_result` (no se maneja aquí).
 */
interface ElysisSessionState {
  session: ElysisSession | null;
  loading: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  setMinecraftName: (name: string) => Promise<void>;
  init: () => Promise<void>;
}

let initialized = false;

export const useElysisSessionStore = create<ElysisSessionState>((set, get) => ({
  session: null,
  loading: false,

  login: async () => {
    set({ loading: true });
    try {
      // Abre el navegador y arma el listener; el resultado llega por evento.
      await invoke("login_elysis");
    } catch (e) {
      set({ loading: false });
      toast.danger(t("No se pudo iniciar sesión con Elysis"), {
        description: String(e),
      });
    }
  },

  logout: async () => {
    const session = get().session;
    try {
      await invoke("logout_elysis");
    } catch (e) {
      console.error("Error cerrando sesión Elysis:", e);
    }
    // La cuenta offline ligada a Elysis solo se va al deslogear (no se borra a
    // mano): la quitamos del listado junto con la sesión.
    if (session?.accountUuid) {
      useAuthStore.getState().logout(session.accountUuid);
    }
    set({ session: null });
  },

  setMinecraftName: async (name: string) => {
    const session = get().session;
    if (!session) throw new Error("No hay una sesión Elysis activa");
    const oldUuid = session.accountUuid;
    // El backend valida (no premium, formato); devuelve la identidad actualizada.
    const updated = await invoke<ElysisSession>("set_elysis_minecraft_name", {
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
    toast(t("Nombre actualizado a {name}", { name: newName }));
  },

  init: async () => {
    if (initialized) {
       console.warn("useElysisSessionStore is already initialized");
      return;
    }
    initialized = true;

    listen<{ ok: boolean; data?: ElysisSession; error?: string }>(
      "elysis_login_result",
      ({ payload }) => {
        set({ loading: false });
        if (!payload.ok || !payload.data) {
          if (payload.error) {
            toast.danger(t("No se pudo iniciar sesión con Elysis"), {
              description: payload.error,
            });
          }
          return;
        }
        set({ session: payload.data });
        toast(
          t("Sesión de Elysis iniciada como {name}", {
            name: payload.data.displayName || payload.data.username,
          }),
        );
      },
    );

    // Restaura la sesión guardada (valida el bearer del keychain contra la web).
    try {
      const restored = await invoke<ElysisSession | null>("get_elysis_session");
      if (restored) set({ session: restored });
    } catch (e) {
      console.error("Error restaurando sesión Elysis:", e);
    }
  },
}));
