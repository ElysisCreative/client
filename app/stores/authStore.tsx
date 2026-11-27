import { t } from "~/i18n";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "@heroui/react";

export interface UserFetchedData {
  username: string;
  id: string;
  raw_id: string;
  skin_texture: string;
  avatar: string;
}

interface AuthState {
  selected: string | undefined;
  accounts: Map<string, Account>;
  deviceCodeData: AuthCodeData | null;
  cancelDeviceCode: () => Promise<void>;
  login: (
    type: "msa" | "msa_devicecode" | "offline",
    username?: string,
  ) => Promise<void>;
  logout: (uuid: string) => void;
  replaceAccount: (oldUuid: string, account: Account) => void;
  /** Marca `skin` como la activa del perfil de la cuenta y recalcula su avatar. */
  setProfileSkin: (uuid: string, skin: MinecraftSkin) => Promise<void>;
  select: (uuid: string) => Promise<void>;
  getSelected: () => Account | undefined;
  init: () => Promise<void>;
}

let initialized = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  selected: undefined,
  accounts: new Map(),
  deviceCodeData: null,

  cancelDeviceCode: async () => {
    await invoke("cancel_microsoft_devicecode");
  },
  login: async (
    type: "msa" | "msa_devicecode" | "offline",
    username?: string,
  ) => {
    try {
      switch (type) {
        case "msa":
          await invoke("login_microsoft");
          break;
        case "msa_devicecode":
          const codeData = await invoke<AuthCodeData>(
            "login_microsoft_devicecode",
          );
          set({ deviceCodeData: codeData });
          break;
        case "offline":
          await invoke("login_offline", { username });
          break;
        default:
          break;
      }
    } catch (e) {
      console.error(e);
      toast.danger(t("No se pudo iniciar sesión"), {
        description: String(e),
      });
    }
  },
  logout: (uuid: string) => {
    if (!uuid) return;
    const accounts = new Map(get().accounts);
    accounts.delete(uuid);

    const selected =
      get().selected === uuid
        ? accounts.values().next().value?.minecraft.uuid
        : get().selected;
    set({ selected, accounts });
    saveAccounts({ selected, accounts });
  },
  // Reemplaza una cuenta cuyo uuid cambió (p. ej. renombrar la cuenta offline de
  // Elysis: el uuid se deriva del nombre, así que cambia). Conserva la selección
  // si la vieja estaba seleccionada.
  replaceAccount: (oldUuid: string, account: Account) => {
    const wasSelected = get().selected === oldUuid;
    const accounts = new Map(get().accounts);
    if (oldUuid !== account.minecraft.uuid) accounts.delete(oldUuid);
    accounts.set(account.minecraft.uuid, account);
    const selected = wasSelected ? account.minecraft.uuid : get().selected;
    set({ accounts, selected });
    saveAccounts({ selected, accounts });
  },
  setProfileSkin: async (uuid, skin) => {
    let avatar: string | undefined;
    if (skin.base64) {
      avatar = await invoke<string>("get_skin_face", {
        skinBase64: skin.base64,
      }).catch(() => undefined);
    }
    const account = get().accounts.get(uuid);
    if (!account) return;
    const profile = account.minecraft.profile ?? { skins: [], capes: [] };
    const skins = [
      ...profile.skins
        .filter((s) => s.id !== skin.id)
        .map((s) => ({ ...s, state: "INACTIVE" })),
      { ...skin, state: "ACTIVE" },
    ];
    const accounts = new Map(get().accounts);
    accounts.set(uuid, {
      ...account,
      minecraft: {
        ...account.minecraft,
        profile: { ...profile, skins, avatar: avatar ?? profile.avatar },
      },
    });
    set({ accounts });
    saveAccounts({ selected: get().selected, accounts });
  },
  select: async (uuid) => {
    const selectedAcc = get().accounts.get(uuid);

    if (selectedAcc) {
      set({ selected: uuid });

      const updated = (await refreshMicrosoftToken(selectedAcc)) || selectedAcc;
      const accounts = new Map(get().accounts);
      accounts.set(uuid, updated);
      set({ selected: uuid, accounts });
      saveAccounts({ selected: uuid, accounts });
    }
  },
  getSelected: () => {
    return get().accounts.get(get().selected || "");
  },
  init: async () => {
    if (initialized) {
      console.warn("useAuthStore is already initialized");
      return;
    }
    initialized = true;

    const storedSelected = localStorage.getItem("accountSelected");
    const storedAccounts = JSON.parse(
      localStorage.getItem("accounts") || "[]",
    ) as Account[];

    const accounts = new Map(
      storedAccounts.map((acc) => [acc.minecraft.uuid, acc]),
    );
    const selected =
      storedSelected && accounts.has(storedSelected)
        ? storedSelected
        : undefined;
    set({ selected, accounts });

    if (selected) {
      const selectedAcc = accounts.get(selected)!;
      const updated = (await refreshMicrosoftToken(selectedAcc)) || selectedAcc;
      const next = new Map(accounts);
      next.set(updated.minecraft.uuid, updated);

      set({ selected, accounts: next });
      saveAccounts({ selected, accounts: next });
    }

    listen<{ ok: boolean; data?: Account; error?: string }>(
      "login_result",
      (event) => {
        set({ deviceCodeData: null });
        const payload = event.payload;
        if (payload.error) {
          toast.danger(t("No se pudo iniciar sesión"), {
            description: payload.error,
          });
          return;
        }
        if (!payload.ok || !payload.data) {
          toast.danger(t("No se pudo iniciar sesión"), {
            description: t("No llegaron los datos de la cuenta."),
          });
          return;
        }

        const accounts = new Map(get().accounts);
        accounts.set(payload.data.minecraft.uuid, payload.data);
        set({
          accounts,
          selected: payload.data.minecraft.uuid,
        });
        get().select(payload.data.minecraft.uuid);
      },
    );

    const steps: Record<string, string> = {
      xbl: t("Autenticando con Xbox Live…"),
      xsts: t("Verificando la cuenta de Xbox…"),
      mc_login: t("Iniciando sesión en Minecraft…"),
      profile: t("Obteniendo el perfil…"),
    };
    listen<{ step: string }>("login_progress", ({ payload }) => {
      const msg = steps[payload.step] ?? payload.step;
      toast(msg);
    });
  },
}));

const refreshMicrosoftToken = async (old: Account): Promise<Account | null> => {
  if (!old || old.type !== "microsoft") return null;

  const refreshToken = old.minecraft.refresh_token;
  if (!refreshToken) return null;

  try {
    const result = await invoke<{
      refreshed: boolean;
      account?: Account;
      profile?: {
        name: string;
        uuid: string;
        skins: MinecraftSkin[];
        capes: MinecraftSkin[];
        avatar: string;
      };
    }>("refresh_account", {
      accessToken: old.minecraft.access_token,
      refreshToken,
      accessTokenExpiresAt: old.minecraft.access_token_expires_at,
    });
    if (result.refreshed) return result.account!;

    const profile = result.profile!;
    return {
      ...old,
      minecraft: {
        ...old.minecraft,
        name: profile?.name,
        profile: {
          skins: profile.skins,
          capes: profile.capes,
          avatar: profile.avatar,
        },
      },
    };
  } catch (e) {
    console.error("Error refrescando token:", e);
    return null;
  }
};

const saveAccounts = ({
  selected,
  accounts,
}: {
  selected?: string;
  accounts: Map<string, Account>;
}) => {
  localStorage.setItem("accountSelected", selected || "");
  localStorage.setItem("accounts", JSON.stringify([...accounts.values()]));
};
