import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AlertDialog,
  Button,
  Card,
  Chip,
  EmptyState,
  toast,
  useOverlayState,
} from "@heroui/react";
import {
  CheckIcon,
  PlusCircleIcon,
  Trash2Icon,
  UploadIcon,
  UserRoundIcon,
} from "lucide-react";
import {
  useSkinStore,
  type ArmStyle,
  type SavedSkin,
} from "~/stores/skinStore";
import { useAuthStore } from "~/stores/authStore";
import SkinViewer from "~/components/SkinViewer";
import SkinEditModal from "~/components/SkinEditModal";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function SkinPreview({
  skin,
  isPreview,
  isActive,
  setPreview,
}: {
  skin: SavedSkin;
  isPreview: boolean;
  isActive: boolean;
  setPreview: (id: string) => void;
}) {
  const handleDelete = () => {
    useSkinStore.getState().remove(skin.id);
  };

  return (
    <>
      <div className="group relative">
        <Button
          variant="ghost"
          aria-label={skin.name}
          className="instance-btn w-full h-auto p-0"
          onPress={() => setPreview(skin.id)}
        >
          <div className="w-full aspect-[0.90/1] flex items-center justify-center bg-surface-secondary rounded-3xl overflow-hidden">
            <img
              src={skin.previewUrl}
              alt={skin.name}
              className="w-[90%] h-full [image-rendering:pixelated] object-cover object-[0_-14px] brightness-110"
            />
          </div>
          {(isPreview || isActive) && (
            <Chip
              variant="primary"
              color="accent"
              size="sm"
              className="absolute bottom-3 left-3"
            >
              {isActive ? "Activa" : "Seleccionada"}
            </Chip>
          )}
        </Button>
        <div className="absolute bottom-0 left-0 w-full px-2 py-3 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <SkinEditModal skin={skin} />
          <AlertDialog>
            <Button
              variant="tertiary"
              size="sm"
              isIconOnly
              aria-label="Eliminar skin"
              className="text-danger"
            >
              <Trash2Icon className="size-4" />
            </Button>
            <AlertDialog.Backdrop>
              <AlertDialog.Container>
                <AlertDialog.Dialog>
                  <AlertDialog.Header>
                    <AlertDialog.Heading>Eliminar skin</AlertDialog.Heading>
                  </AlertDialog.Header>
                  <AlertDialog.Body>
                    <p className="text-sm text-muted">
                      ¿Seguro que quieres eliminar la skin?
                    </p>
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button slot="close" variant="tertiary">
                      Cancelar
                    </Button>
                    <Button variant="danger" onPress={handleDelete}>
                      Eliminar
                    </Button>
                  </AlertDialog.Footer>
                </AlertDialog.Dialog>
              </AlertDialog.Container>
            </AlertDialog.Backdrop>
          </AlertDialog>
        </div>
      </div>
    </>
  );
}

function SkinUpload({ setPreview }: { setPreview: (id: string) => void }) {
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
      setPreview(skin.id);
    } catch (err) {
      toast.danger("No se pudo añadir la skin", { description: String(err) });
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
      <Button
        variant="secondary"
        className="w-full h-auto flex-col items-center text-muted"
        onPress={() => fileInputRef.current?.click()}
      >
        <PlusCircleIcon className="size-6" />
        Agregar skin
      </Button>
    </>
  );
}

export default function Skins() {
  const skins = useSkinStore((s) => s.skins);
  const loading = useSkinStore((s) => s.loading);
  const activeId = useSkinStore((s) => s.activeId);

  const selected = useAuthStore((s) => s.selected);
  const account = useMemo(
    () => useAuthStore.getState().getSelected(),
    [selected],
  );
  const isMicrosoft = account?.type === "microsoft";

  const [previewId, setPreviewId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  // Recarga la biblioteca de la cuenta seleccionada al entrar y al cambiarla.
  useEffect(() => {
    useSkinStore.getState().load();
  }, [selected]);

  const preview = useMemo(
    () =>
      skins.find((s) => s.id === previewId) ??
      skins.find((s) => s.id === activeId) ??
      (() => {
        const skin = account?.minecraft.profile?.skins.find(
          (s) => s.state === "ACTIVE",
        );

        return {
          id: "",
          dataUrl: skin?.url,
          armStyle: skin?.variant === "CLASSIC" ? "wide" : ("slim" as ArmStyle),
        };
      })(),
    [skins, previewId, activeId, account],
  );

  const handleApply = async () => {
    if (!preview) return;
    setApplying(true);
    const res = await useSkinStore.getState().applyToMicrosoft(preview.id);
    setApplying(false);
    if (res.ok) {
      useSkinStore.getState().setActive(preview.id);
      toast.success("Skin aplicada a tu cuenta de Microsoft");
    } else
      toast.danger("No se pudo aplicar la skin", { description: res.error });
  };

  return (
    <main className="flex-1 flex flex-col">
      <div className="p-4 flex items-center justify-between">
        <h1 className="text-accent text-2xl font-brand font-bold uppercase">
          Skins
        </h1>
        <p className="sr-only">Skins: biblioteca y editor de apariencia</p>
      </div>

      {!account ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2">
          <img src="/images/mascot/crys/zzz.png" width="200" height="200" />
          <p className="text-sm text-muted font-semibold">
            Inicia sesión para gestionar tus skins
          </p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,256px)_1fr] gap-4 px-4 pt-0">
          {/* Panel izquierdo: visor 3D + acciones */}
          <div className="flex flex-col justify-center items-center gap-3">
            <div className="h-80">
              {preview ? (
                <SkinViewer
                  dataUrl={preview.dataUrl}
                  armStyle={preview.armStyle}
                  className="size-full"
                />
              ) : (
                <div className="size-full flex flex-col items-center justify-center gap-2 text-muted">
                  <UserRoundIcon className="size-10" />
                  <p className="text-sm font-semibold">Sin skin seleccionada</p>
                </div>
              )}
            </div>
            <div>
              <Button
                variant="primary"
                size="sm"
                isDisabled={!isMicrosoft || applying}
                onPress={handleApply}
              >
                <CheckIcon className="size-4" />
                {applying ? "Aplicando…" : "Aplicar"}
              </Button>
              {!isMicrosoft && (
                <p className="text-xs text-muted">
                  Solo las cuentas de Microsoft pueden cambiar su skin.
                </p>
              )}
            </div>
          </div>
          {/* Panel derecho: biblioteca */}
          <div className="min-h-0 h-full p-4 overflow-y-auto">
            {loading && skins.length === 0 ? null : skins.length === 0 ? (
              <EmptyState className="text-center">
                Aún no tienes skins. Sube un PNG para empezar.
              </EmptyState>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fit,minmax(140px,150px))] gap-4">
                <SkinUpload setPreview={setPreviewId} />
                {skins.map((skin) => {
                  const isPreview = preview?.id === skin.id;
                  const isActive = activeId === skin.id;
                  return (
                    <li key={skin.id}>
                      <SkinPreview
                        skin={skin}
                        isPreview={isPreview}
                        isActive={isActive}
                        setPreview={setPreviewId}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
