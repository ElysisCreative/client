import { t } from "~/i18n";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { legacyTokens, useAuthStore } from "./authStore";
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
  /** URL de la textura en Mojang: la skin se importó del perfil o se subió. */
  textureUrl?: string;
  newest?: boolean;
};

// Puntero a la skin activa, guardado por cuenta: `active_skin_id:<uuid>`.
const activeKey = (uuid: string) => `active_skin_id:${uuid}`;

// uuid de la cuenta seleccionada actualmente (la dueña de la biblioteca).
const selectedUuid = (): string | undefined =>
  useAuthStore.getState().getSelected()?.minecraft.uuid;

const toModel = (armStyle: ArmStyle) =>
  armStyle === "slim" ? "slim" : "classic";

/** Skin que la cuenta seleccionada tiene puesta en Mojang, si se conoce. */
const profileSkin = (): MinecraftSkin | undefined =>
  useAuthStore
    .getState()
    .getSelected()
    ?.minecraft.profile?.skins.find((s) => s.state === "ACTIVE");

/**
 * Skin en uso: la que coincide con la textura activa del perfil de Mojang. Sin
 * perfil (cuenta offline) o sin coincidencia, la última marcada en el launcher.
 */
const resolveActiveId = (uuid: string, skins: SavedSkin[]): string | null => {
  const url = profileSkin()?.url;
  const match = url && skins.find((s) => s.textureUrl === url);
  return match ? match.id : localStorage.getItem(activeKey(uuid));
};

// Importaciones en curso (`<uuid>|<url>`), para no guardar dos veces la misma
// skin si `syncProfileSkin` se dispara de nuevo antes de terminar.
const importing = new Set<string>();

interface SkinStore {
  /** uuid de la cuenta cuya biblioteca está cargada. */
  uuid: string | null;
  skins: SavedSkin[];
  activeId: string | null;
  loading: boolean;

  /** Carga la biblioteca de la cuenta seleccionada (o la vacía si no hay). */
  load: () => Promise<void>;
  /**
   * Suma a la biblioteca la skin que la cuenta tiene puesta en Mojang (al
   * iniciar sesión o si se cambió fuera del launcher) y la marca en uso. Así
   * siempre se puede volver a ella aunque después se aplique otra.
   */
  syncProfileSkin: () => Promise<void>;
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
    if (selectedUuid() !== uuid) return; // se cambió de cuenta mientras tanto
    set({
      uuid,
      skins,
      activeId: resolveActiveId(uuid, skins),
      loading: false,
    });
    await get().syncProfileSkin();
    get().ensurePreviews();
  },

  syncProfileSkin: async () => {
    const uuid = get().uuid;
    const current = profileSkin();
    if (!uuid || uuid !== selectedUuid() || !current?.url || !current.base64)
      return;
    const url = current.url;
    const key = `${uuid}|${url}`;
    if (get().skins.some((s) => s.textureUrl === url) || importing.has(key)) {
      set({ activeId: resolveActiveId(uuid, get().skins) });
      return;
    }

    importing.add(key);
    try {
      const dataUrl = `data:image/png;base64,${current.base64}`;
      const armStyle: ArmStyle = current.variant === "SLIM" ? "slim" : "wide";
      const previewUrl = await generateSkinPreview(dataUrl, toModel(armStyle));
      const skin = await invoke<SavedSkin>("add_skin", {
        uuid,
        name: t("Skin de Mojang"),
        armStyle,
        dataUrl,
        previewUrl,
        textureUrl: url,
      });
      if (get().uuid !== uuid) return;
      // Un `load()` en paralelo pudo haberla leído ya del disco.
      const skins = get().skins.some((s) => s.id === skin.id)
        ? get().skins
        : [...get().skins, skin];
      set({ skins, activeId: resolveActiveId(uuid, skins) });
    } catch (e) {
      console.error("[skinStore] no se pudo importar la skin del perfil:", e);
    } finally {
      importing.delete(key);
    }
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
      textureUrl: null,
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
      textureUrl: data.textureUrl ?? null,
    });
    set({
      skins: get().skins.map((s) =>
        s.id === id
          ? {
              ...s,
              ...(data.name !== undefined && { name: data.name }),
              ...(data.armStyle !== undefined && { armStyle: data.armStyle }),
              ...(data.dataUrl !== undefined && { dataUrl: data.dataUrl }),
              ...(data.textureUrl !== undefined && {
                textureUrl: data.textureUrl,
              }),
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
    if (!account || account.type !== "microsoft") {
      return {
        ok: false,
        error: t("Necesitas una cuenta de Microsoft para cambiar la skin"),
      };
    }

    let applied: MinecraftSkin | null;
    try {
      applied = await invoke<MinecraftSkin | null>(
        "upload_skin_to_mojang",
        {
          dataUrl: skin.dataUrl,
          armStyle: skin.armStyle,
          // El token lo lee Rust del llavero por uuid.
          uuid: account.minecraft.uuid,
          legacy: legacyTokens(account),
        },
      );
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e) };
    }
    if (applied?.url) {
      // Recordar su textura en Mojang y reflejar el cambio en el perfil de la
      // cuenta (avatar incluido), para que la nueva quede como la «en uso».
      await get()
        .update(id, { textureUrl: applied.url })
        .catch((e) => console.error("[skinStore]", e));
      await useAuthStore.getState().setProfileSkin(account.minecraft.uuid, {
        ...applied,
        base64: skin.dataUrl.split(",")[1],
      });
    }
    return { ok: true };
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
          textureUrl: null,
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
