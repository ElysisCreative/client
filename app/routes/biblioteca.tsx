import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router";
import { useInstanceStore } from "~/stores/instanceStore";
import {
  AlertDialog,
  Avatar,
  Button,
  Card,
  Dropdown,
  Label,
  useOverlayState,
} from "@heroui/react";
import { EllipsisVerticalIcon } from "lucide-react";

const formatedLoaderType = {
  fabric: "Fabric",
  forge: "Forge",
  neoforge: "NeoForge",
  quilt: "Quilt",
};

function formatLastPlayed(value?: string | null): string {
  if (!value) return "Nunca jugado";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Nunca jugado";
  return `Jugado el ${date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;
}

function InstanceRow({ instance }: { instance: InstalledInstance }) {
  const navigate = useNavigate();
  const deleteDialogState = useOverlayState();

  const handleRemove = () => {
    useInstanceStore.getState().remove(instance.id);
    deleteDialogState.close();
  };

  return (
    <div className="pr-3 flex items-center rounded-3xl bg-surface-secondary hover:bg-surface-hover">
      <Button
        variant="ghost"
        className="flex-1 min-w-0 h-auto p-3 justify-start gap-3 bg-transparent!"
        // onPress={() => navigate(`/instance/${instance.id}/options`)}
      >
        <Avatar size="lg">
          <Avatar.Image src={instance.icon} />
          <Avatar.Fallback>{instance.title.slice(0, 2)}</Avatar.Fallback>
        </Avatar>
        <div className="flex flex-col items-start min-w-0">
          <p className="text-sm 2xl:text-base font-semibold tracking-wide truncate max-w-full">
            {instance.title}
          </p>
          <p className="text-xs text-muted tracking-wide">
            {formatedLoaderType[instance.loader_type]} ·{" "}
            {instance.minecraft_version}
          </p>
          <p className="text-xs text-muted">
            {formatLastPlayed(instance.last_played)}
          </p>
        </div>
      </Button>

      <Dropdown>
        <Button
          variant="ghost"
          size="lg"
          isIconOnly
          aria-label={`Opciones de ${instance.title}`}
        >
          <EllipsisVerticalIcon className="size-5" />
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu>
            <Dropdown.Item
              id="launch"
              onAction={() => navigate(`/instance/${instance.id}`)}
            >
              <Label>Lanzar</Label>
            </Dropdown.Item>
            <Dropdown.Item
              id="options"
              isDisabled
              onAction={() => navigate(`/instance/${instance.id}/options`)}
            >
              <Label>Opciones</Label>
            </Dropdown.Item>
            <Dropdown.Item
              id="remove"
              variant="danger"
              onAction={() => deleteDialogState.open()}
            >
              <Label>Eliminar</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>

      <AlertDialog.Backdrop
        isOpen={deleteDialogState.isOpen}
        onOpenChange={deleteDialogState.setOpen}
      >
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            <AlertDialog.Icon status="danger" />
            <AlertDialog.Header>
              <AlertDialog.Heading>Eliminar instancia</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm text-muted">
                ¿Seguro que quieres eliminar{" "}
                <span className="font-semibold text-foreground">
                  {instance.title}
                </span>
                ? Se borrarán sus archivos del disco y esta acción no se puede
                deshacer.
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="ghost">
                Cancelar
              </Button>
              <Button variant="danger" onPress={handleRemove}>
                Eliminar
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}

export default function Biblioteca() {
  const installedInstances = useInstanceStore((state) => state.installed);
  const provider = useInstanceStore((state) => state.provider);
  const loading = useInstanceStore((state) => state.loading);

  const instances = useMemo(
    () => [...installedInstances.values()],
    [installedInstances],
  );

  useEffect(() => {
    useInstanceStore.getState().init();
    if (useInstanceStore.getState().installed.size === 0) {
      useInstanceStore.getState().reload(provider);
    }
  }, []);

  return (
    <main className="flex-1">
      <div className="p-4 flex justify-between items-center">
        <h1 className="text-accent text-2xl font-brand font-bold uppercase">
          Biblioteca
        </h1>
        <p className="sr-only">Biblioteca: instancias instaladas</p>
      </div>
      <div className="p-4">
        {loading && instances.length === 0 ? null : instances.length === 0 ? (
          <Card className="w-max mx-auto pr-8">
            <Card.Content className="flex-row justify-center items-center">
              <img src="/images/mascot/crys/zzz.png" width="250" height="250" />
              <p className="text-sm text-muted font-semibold">
                Aún no tienes instancias instaladas
              </p>
            </Card.Content>
          </Card>
        ) : (
          <ul className="flex flex-col gap-1">
            {instances.map((instance) => (
              <li key={instance.id}>
                <InstanceRow instance={instance} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
