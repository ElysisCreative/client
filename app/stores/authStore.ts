import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";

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
  login: (type: "msa" | "offline", username?: string) => void;
  logout: (uuid: string) => void;
  select: (uuid: string) => void;
  getSelected: () => Account | undefined;
  init: () => void;
}

let initialized = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  selected: undefined,
  accounts: new Map(),

  login: async (type: "msa" | "offline", username?: string) => {
    const invokeLoginType =
      type === "msa" ? "login_microsoft" : "login_offline";

    try {
      const result = await invoke<Account>(invokeLoginType, { username });
      const accounts = get().accounts;
      accounts.set(result.minecraft.uuid, result);
      get().select(result.minecraft.uuid);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  },
  logout: (uuid: string) => {
    if (!uuid) return;
    let selected = get().selected;
    const accounts = get().accounts;
    accounts.delete(uuid);

    if (selected === uuid)
      selected = accounts.values().next().value?.minecraft.uuid;
    set({ selected, accounts });
    saveAccounts({ selected, accounts });
  },
  select: async (uuid) => {
    const accounts = get().accounts;
    const selectedAcc = accounts.get(uuid);

    if (selectedAcc) {
      set({ selected: uuid });

      const updated = (await refreshMicrosoftToken(selectedAcc)) || selectedAcc;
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

    const storedSelected = JSON.parse(
      localStorage.getItem("accountSelected") || "null",
    ) as string | undefined;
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
      accounts.set(updated.minecraft.uuid, updated);

      set({ selected, accounts });
      saveAccounts({ selected, accounts });
    }
  },
}));

const getMinecraftAvatar = (uuid: string, size = 128) => {
  return {
    primary: `https://mc-heads.net/avatar/${uuid}/${size}`,
    fallback: `https://visage.surgeplay.com/face/${size}/${uuid}`,
  };
};

export const fetchUserData = async (
  name?: string,
): Promise<UserFetchedData | null> => {
  if (!name) return null;

  try {
    const res = await fetch(`https://playerdb.co/api/player/minecraft/${name}`);

    if (!res.ok) return null;

    const { data } = await res.json();
    if (!data?.player) return null;

    const avatar = getMinecraftAvatar(data.player.id);

    return {
      username: data.player.username,
      id: data.player.id,
      raw_id: data.player.raw_id,
      skin_texture: data.player.skin_texture,
      avatar: avatar.primary,
    };
  } catch (err) {
    console.error("[fetchUserData]", err);
    return null;
  }
};

const refreshMicrosoftToken = async (
  user: Account,
): Promise<Account | null> => {
  if (!user || user.type !== "microsoft") return null;

  const refreshToken = (user as any)?.minecraft?.refresh_token;
  if (!refreshToken) return null;

  try {
    const result = await invoke<{
      access_token: string;
      refresh_token: string;
    }>("refresh_microsoft_token", { refreshToken });

    const updatedUser: Account = {
      ...user,
      minecraft: {
        ...user.minecraft,
        access_token: result.access_token,
        refresh_token: result.refresh_token,
      },
    };

    return updatedUser;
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
