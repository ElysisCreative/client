import { t } from "~/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  cn,
  Input,
  TextField,
  toast,
  ToggleButton,
  ToggleButtonGroup,
  useOverlayState,
} from "@heroui/react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import {
  useSkinStore,
  type ArmStyle,
  type SavedSkin,
} from "~/stores/skinStore";
import { useAuthStore } from "~/stores/authStore";
import { EmptyState, PageHeader, IsoGrid } from "~/components/brand";
import ConfirmDialog from "~/components/ConfirmDialog";
import SkinViewer from "~/components/SkinViewer";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function SkinCard({
  skin,
  isSelected,
  isActive,
  onSelect,
}: {
  skin: SavedSkin;
  isSelected: boolean;
  isActive: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      className={cn(
        "corte focus-inset group relative block w-full cursor-pointer overflow-hidden text-left transition-colors",
        isSelected
          ? "bg-default"
          : "bg-surface hover:bg-surface-secondary",
      )}
    >
      <span className="block aspect-[0.95/1] overflow-hidden">
        {skin.previewUrl ? (
          <img
            src={skin.previewUrl}
            alt=""
            className="pixelated size-full object-cover object-[0_-14px] brightness-110 full-motion:transition-[scale] full-motion:duration-300 full-motion:ease-brand full-motion:group-hover:scale-105"
          />
        ) : null}
      </span>
      <span
        className={cn(
          "flex h-10 items-center gap-2 pr-8 pl-3 text-sm",
          isSelected && "bg-accent text-accent-foreground",
        )}
      >
        <span className="truncate">{skin.name}</span>
      </span>
      {isActive ? (
        <span className="corte-placa absolute top-0 left-0 bg-foreground py-1.5 pr-4 pl-2.5 font-brand text-[10px] tracking-[.1em] text-background uppercase">
          {t("En uso")}
        </span>
      ) : null}
    </button>
  );
}

function SkinUpload({ onAdded }: { onAdded: (id: string) => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleAddFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const name = file.name.replace(/\.png$/i, "") || "Skin";
      const skin = await useSkinStore
        .getState()
        .add({ name, armStyle: "wide", dataUrl });
      onAdded(skin.id);
    } catch (err) {
      toast.danger(t("No se pudo agregar la skin"), { description: String(err) });
    }
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png"
        className="hidden"
        onChange={handleAddFile}
      />
      <Button onPress={() => fileInputRef.current?.click()}>
        <PlusIcon />
        {t("Agregar skin")}
      </Button>
    </>
  );
}

/** Nombre, brazos y acciones de la skin elegida: todo se guarda al cambiarlo. */
function SkinEditor({
  skin,
  isActive,
  isMicrosoft,
  onRemoved,
}: {
  skin: SavedSkin;
  isActive: boolean;
  isMicrosoft: boolean;
  onRemoved: () => void;
}) {
  const [name, setName] = useState(skin.name);
  const [applying, setApplying] = useState(false);
  const deleteDialog = useOverlayState();

  useEffect(() => setName(skin.name), [skin.id, skin.name]);

  const update = (data: Partial<Pick<SavedSkin, "name" | "armStyle">>) =>
    useSkinStore
      .getState()
      .update(skin.id, data)
      .catch((err) => {
        console.error(err);
        toast.danger(t("No se pudo guardar la skin"));
      });

  const saveName = () => {
    const next = name.trim();
    if (!next) setName(skin.name);
    else if (next !== skin.name) void update({ name: next });
  };

  const apply = async () => {
    setApplying(true);
    const res = await useSkinStore.getState().applyToMicrosoft(skin.id);
    setApplying(false);
    if (res.ok) {
      useSkinStore.getState().setActive(skin.id);
      toast.success(t("Skin aplicada a tu cuenta de Microsoft"));
    } else
      toast.danger(t("No se pudo aplicar la skin"), { description: res.error });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-1.5">
        <TextField
          aria-label={t("Nombre de la skin")}
          value={name}
          onChange={setName}
          className="min-w-0 flex-1"
        >
          <Input
            className="w-full"
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </TextField>
        <Button
          variant="tertiary"
          isIconOnly
          aria-label={t("Eliminar {name}", { name: skin.name })}
          className="text-muted hover:text-danger-soft-foreground"
          onPress={deleteDialog.open}
        >
          <Trash2Icon />
        </Button>
      </div>
      <ToggleButtonGroup
        aria-label={t("Brazos")}
        selectionMode="single"
        disallowEmptySelection
        fullWidth
        selectedKeys={[skin.armStyle]}
        onSelectionChange={(keys) => {
          const [armStyle] = [...keys] as ArmStyle[];
          if (armStyle && armStyle !== skin.armStyle) void update({ armStyle });
        }}
      >
        <ToggleButton id="wide" className="min-w-0 flex-1 px-2">
          {t("Clásica")}
        </ToggleButton>
        <ToggleButton id="slim" className="min-w-0 flex-1 px-2">
          Slim
        </ToggleButton>
      </ToggleButtonGroup>
      <Button
        fullWidth
        className="button--marca h-12"
        isDisabled={!isMicrosoft}
        isPending={applying}
        onPress={() => void apply()}
      >
        {applying
          ? t("Aplicando…")
          : isActive
            ? t("Volver a aplicar")
            : t("Usar esta skin")}
      </Button>
      {isMicrosoft ? null : (
        <p className="pt-1 text-xs text-pretty text-muted">
          {t(
            "Solo las cuentas de Microsoft pueden cambiar su skin. Puedes guardar skins aquí y aplicarlas cuando entres con una.",
          )}
        </p>
      )}
      <ConfirmDialog
        state={deleteDialog}
        title={t("¿Eliminar {name}?", { name: skin.name })}
        confirm={t("Eliminar skin")}
        onConfirm={() => {
          onRemoved();
          void useSkinStore.getState().remove(skin.id);
        }}
      >
        {t(
          "Se borra de tu biblioteca. Si la estás usando en tu cuenta, ahí no cambia nada.",
        )}
      </ConfirmDialog>
    </div>
  );
}

export default function Skins() {
  const skins = useSkinStore((s) => s.skins);
  const activeId = useSkinStore((s) => s.activeId);
  const account = useAuthStore((s) => s.accounts.get(s.selected ?? ""));
  const selected = account?.minecraft.uuid;

  const [selectedId, setSelectedId] = useState<string | null>(null);

  const profileSkinUrl = account?.minecraft.profile?.skins.find(
    (s) => s.state === "ACTIVE",
  )?.url;

  // Recarga la biblioteca de la cuenta seleccionada al entrar y al cambiarla.
  useEffect(() => {
    setSelectedId(null);
    void useSkinStore.getState().load();
  }, [selected]);

  // El perfil se refresca después de entrar (o se cambió la skin fuera del
  // launcher): suma esa skin a la biblioteca y la marca en uso.
  useEffect(() => {
    if (useSkinStore.getState().uuid === selected)
      void useSkinStore.getState().syncProfileSkin();
  }, [selected, profileSkinUrl]);

  const skin =
    skins.find((s) => s.id === selectedId) ??
    skins.find((s) => s.id === activeId);

  // Sin una skin guardada elegida, se muestra la que tiene puesta la cuenta.
  const shown = useMemo(() => {
    if (skin) return { dataUrl: skin.dataUrl, armStyle: skin.armStyle };
    const current = account?.minecraft.profile?.skins.find(
      (s) => s.state === "ACTIVE",
    );
    return {
      dataUrl: current?.url ?? "/images/steve.png",
      armStyle: (current?.variant === "SLIM" ? "slim" : "wide") as ArmStyle,
    };
  }, [skin, account]);

  if (!account) {
    return (
      <main className="screen-in flex flex-1">
        <EmptyState
          title={t("Inicia sesión para ver tus skins")}
          action={
            <Button
              onPress={() => window.dispatchEvent(new Event("open-main-menu"))}
            >
              {t("Iniciar sesión")}
            </Button>
          }
        >
          {t("Cada cuenta guarda su propia biblioteca de skins.")}
        </EmptyState>
      </main>
    );
  }

  return (
    <main className="pieces flex min-w-0 flex-1">
      <section
        aria-label={t("Vista previa")}
        className="relative isolate flex w-[clamp(16rem,30vw,22rem)] shrink-0 flex-col overflow-hidden bg-surface"
      >
        <IsoGrid className="absolute inset-0 -z-10 text-white/[.05]" />
        {/* Degradado y no un blur: con el visor 3D encima, el blur se
            recalculaba en cada cuadro. */}
        <div className="absolute inset-x-0 bottom-0 -z-10 h-3/5 bg-[radial-gradient(60%_70%_at_50%_85%,color-mix(in_srgb,var(--accent)_26%,transparent),transparent)]" />
        <div className="min-h-0 flex-1 cursor-grab p-4 active:cursor-grabbing">
          <SkinViewer
            dataUrl={shown.dataUrl}
            armStyle={shown.armStyle}
            className="size-full"
          />
        </div>
        <div className="bg-surface p-5">
          {skin ? (
            <SkinEditor
              skin={skin}
              isActive={skin.id === activeId}
              isMicrosoft={account.type === "microsoft"}
              onRemoved={() => setSelectedId(null)}
            />
          ) : (
            <p className="text-sm text-pretty text-muted">
              {skins.length > 0
                ? t("Elige una skin para editarla o usarla.")
                : account.type === "microsoft"
                  ? t("Así se ve {name} ahora.", { name: account.minecraft.name })
                  : t("Agrega una skin para verla aquí.")}
            </p>
          )}
        </div>
      </section>

      <section
        aria-label={t("Biblioteca de skins")}
        className="flex min-w-0 flex-1 flex-col"
      >
        <PageHeader
          title="Skins"
          detail={t("Biblioteca de {name}", { name: account.minecraft.name })}
        >
          <SkinUpload onAdded={setSelectedId} />
        </PageHeader>
        {skins.length === 0 ? (
          <EmptyState title={t("No hay skins guardadas")}>
            {t(
              "Agrega un archivo PNG de 64×64 y tenlo a mano para cambiarla cuando quieras.",
            )}
          </EmptyState>
        ) : (
          <ul className="pieces grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-1.5 overflow-y-auto px-8 pb-8 max-[60rem]:px-5">
            {skins.map((s) => (
              <li key={s.id}>
                <SkinCard
                  skin={s}
                  isSelected={s.id === skin?.id}
                  isActive={s.id === activeId}
                  onSelect={() => setSelectedId(s.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
