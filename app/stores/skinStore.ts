import { t } from "~/i18n";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { useAuthStore } from "./authStore";
import { generateSkinPreview } from "~/utils/skinPreview";

export type ArmStyle = "wide" | "slim";

export type SkinMeta = {
  id: string;
  name: string;
  armStyle: ArmStyle;
  createdAt: number;
};

export type SavedSkin = SkinMeta & {
  dataUrl: string;
  previewUrl?: string;
  newest?: boolean;
};

// Puntero a la skin activa, guardado por cuenta: `active_skin_id:<uuid>`.
const activeKey = (uuid: string) => `active_skin_id:${uuid}`;

// uuid de la cuenta seleccionada actualmente (la dueña de la biblioteca).
const selectedUuid = (): string | undefined =>
  useAuthStore.getState().getSelected()?.minecraft.uuid;

const toModel = (armStyle: ArmStyle) =>
  armStyle === "slim" ? "slim" : "classic";

interface SkinStore {
  /** uuid de la cuenta cuya biblioteca está cargada. */
  uuid: string | null;
  skins: SavedSkin[];
  activeId: string | null;
  loading: boolean;

  /** Carga la biblioteca de la cuenta seleccionada (o la vacía si no hay). */
  load: () => Promise<void>;
  /** Crea una skin nueva en la cuenta cargada, la persiste y la añade. */
  add: (data: Omit<SavedSkin, "id" | "createdAt">) => Promise<SavedSkin>;
  /** Actualiza nombre/brazo/imagen de una skin de la cuenta cargada. */
  update: (
    id: string,
    data: Partial<Omit<SavedSkin, "id" | "createdAt">>,
  ) => Promise<void>;
  /** Elimina una skin (archivo + índice) de la cuenta cargada. */
  remove: (id: string) => Promise<void>;
  /** Marca una skin como activa para la cuenta cargada. */
  setActive: (id: string | null) => void;
  /** Skin activa resuelta, o undefined. */
  getActive: () => SavedSkin | undefined;
  /** Sube la skin a la cuenta Microsoft seleccionada (única forma soportada). */
  applyToMicrosoft: (id: string) => Promise<{ ok: boolean; error?: string }>;
  /**
   * Genera y persiste el preview de cualquier skin de la cuenta que no tenga
   * uno. La propia presencia de `previewUrl` en la skin es la marca de "ya
   * hecho" — si una skin lo tiene, se salta; si no, se genera. Se llama desde
   * `load()`. No bloquea la carga inicial.
   */
  ensurePreviews: () => Promise<void>;
}

export const useSkinStore = create<SkinStore>((set, get) => ({
  uuid: null,
  skins: [],
  activeId: null,
  loading: false,

  load: async () => {
    const uuid = selectedUuid();
    if (!uuid) {
      set({ uuid: null, skins: [], activeId: null, loading: false });
      return;
    }
    set({ loading: true });
    const skins = await invoke<SavedSkin[]>("load_all_skins", { uuid });
    set({
      uuid,
      skins,
      activeId: localStorage.getItem(activeKey(uuid)),
      loading: false,
    });
    get().ensurePreviews();
  },

  add: async (data) => {
    const uuid = get().uuid;
    if (!uuid) throw new Error("No hay cuenta seleccionada");
    const previewUrl = await generateSkinPreview(
      data.dataUrl,
      toModel(data.armStyle),
    );
    const skin = await invoke<SavedSkin>("add_skin", {
      uuid,
      name: data.name,
      armStyle: data.armStyle,
      dataUrl: data.dataUrl,
      previewUrl,
    });
    set({
      skins: [
        ...get().skins,
        {
          ...skin,
          newest: true,
        },
      ],
    });
    return skin;
  },

  update: async (id, data) => {
    const uuid = get().uuid;
    if (!uuid) throw new Error("No hay cuenta seleccionada");
    const needsPreview =
      data.dataUrl !== undefined || data.armStyle !== undefined;
    let previewUrl: string | undefined;
    if (needsPreview) {
      const current = get().skins.find((s) => s.id === id);
      const effectiveDataUrl = data.dataUrl ?? current?.dataUrl;
      const effectiveArmStyle = data.armStyle ?? current?.armStyle;
      if (effectiveDataUrl && effectiveArmStyle) {
        try {
          previewUrl = await generateSkinPreview(
            effectiveDataUrl,
            toModel(effectiveArmStyle),
          );
        } catch (e) {
          console.error("[skinStore] no se pudo regenerar el preview:", e);
        }
      }
    }
    await invoke("update_skin", {
      uuid,
      id,
      name: data.name ?? null,
      armStyle: data.armStyle ?? null,
      dataUrl: data.dataUrl ?? null,
      previewUrl: previewUrl ?? null,
    });
    set({
      skins: get().skins.map((s) =>
        s.id === id
          ? {
              ...s,
              ...(data.name !== undefined && { name: data.name }),
              ...(data.armStyle !== undefined && { armStyle: data.armStyle }),
              ...(data.dataUrl !== undefined && { dataUrl: data.dataUrl }),
              ...(previewUrl !== undefined && { previewUrl }),
            }
          : s,
      ),
    });
  },

  remove: async (id) => {
    const uuid = get().uuid;
    if (!uuid) throw new Error("No hay cuenta seleccionada");
    await invoke("delete_skin", { uuid, id });
    set({ skins: get().skins.filter((s) => s.id !== id) });
    if (get().activeId === id) get().setActive(null);
  },

  setActive: (id) => {
    const uuid = get().uuid;
    if (uuid) {
      if (id) localStorage.setItem(activeKey(uuid), id);
      else localStorage.removeItem(activeKey(uuid));
    }
    set({ activeId: id });
  },

  getActive: () => {
    const { activeId, skins } = get();
    return skins.find((s) => s.id === activeId);
  },

  applyToMicrosoft: async (id) => {
    const skin = get().skins.find((s) => s.id === id);
    if (!skin) return { ok: false, error: t("Skin no encontrada") };

    const account = useAuthStore.getState().getSelected();
    const accessToken = account?.minecraft?.access_token;
    if (!account || account.type !== "microsoft" || !accessToken) {
      return {
        ok: false,
        error: t("Necesitas una cuenta de Microsoft para cambiar la skin"),
      };
    }

    try {
      await invoke("upload_skin_to_mojang", {
        dataUrl: skin.dataUrl,
        armStyle: skin.armStyle,
        accessToken,
      });
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e) };
    }
  },

  ensurePreviews: async () => {
    const uuid = get().uuid;
    if (!uuid) return;

    const pending = get().skins.filter((s) => !s.previewUrl);
    for (const skin of pending) {
      try {
        const previewUrl = await generateSkinPreview(
          skin.dataUrl,
          toModel(skin.armStyle),
        );
        await invoke("update_skin", {
          uuid,
          id: skin.id,
          name: null,
          armStyle: null,
          dataUrl: null,
          previewUrl,
        });
        set({
          skins: get().skins.map((s) =>
            s.id === skin.id ? { ...s, previewUrl } : s,
          ),
        });
      } catch (e) {
        console.error(
          "[skinStore] no se pudo generar el preview de",
          skin.id,
          e,
        );
      }
    }
  },
}));
