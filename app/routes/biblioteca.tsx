import { useDeferredValue, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  cn,
  Dropdown,
  Input,
  Label,
  TextField,
  toast,
  useOverlayState,
} from "@heroui/react";
import { EllipsisVerticalIcon, KeyRoundIcon, SearchIcon } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useInstanceStore } from "~/stores/instanceStore";
import { EmptyState, PageHeader, WindowMark } from "~/components/brand";
import ConfirmDialog from "~/components/ConfirmDialog";
import InstanceAction from "~/components/InstanceAction";
import InstanceMedia from "~/components/InstanceMedia";
import {
  formatLastPlayed,
  loaderLabel,
  STATUS_LABELS,
  useActivity,
  useInstanceStatus,
} from "~/utils/instanceStatus";

const SEARCH_FROM = 6;

function InstanceRow({ instance }: { instance: InstalledInstance }) {
  const navigate = useNavigate();
  const deleteDialog = useOverlayState();
  const status = useInstanceStatus(instance.id);
  const activity = useActivity(instance.id);
  // La portada del catálogo es más nueva que la guardada al instalar.
  const landscape = useInstanceStore(
    (s) => s.remote.find((i) => i.id === instance.id)?.landscape,
  );
  const idle = status === "installed";

  const openFolder = () =>
    invoke("open_instance_folder", { id: instance.id }).catch((err) => {
      console.error(err);
      toast.danger("No se pudo abrir la carpeta");
    });

  return (
    <div className="corte group flex items-center gap-3 bg-surface pr-5 transition-colors hover:bg-surface-secondary">
      <button
        type="button"
        onClick={() => navigate(`/instance/${instance.id}`)}
        className="focus-inset flex min-w-0 flex-1 cursor-pointer items-center gap-5 text-left"
      >
        <span className="block h-20 w-36 shrink-0 overflow-hidden max-[60rem]:w-24">
          <InstanceMedia
            src={landscape || instance.landscape || instance.icon}
            className="size-full full-motion:transition-[scale] full-motion:duration-300 full-motion:ease-brand full-motion:group-hover:scale-105"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-brand text-lg leading-tight">
            {instance.title}
          </span>
          <span className="mt-1 block truncate text-sm text-muted">
            {loaderLabel(instance.loader_type)} {instance.minecraft_version}
          </span>
        </span>
        <span className="flex w-52 shrink-0 items-center gap-2 text-sm text-muted max-[60rem]:hidden">
          {idle ? (
            formatLastPlayed(instance.last_played)
          ) : (
            <>
              <WindowMark
                className={cn(
                  "w-1.5 shrink-0",
                  status === "running" ? "text-success" : "text-accent-bright",
                )}
              />
              <span className="truncate text-foreground">
                {activity?.label ?? STATUS_LABELS[status]}
              </span>
            </>
          )}
        </span>
      </button>

      <InstanceAction id={instance.id} title={instance.title} quiet />
      <Dropdown>
        <Button
          variant="ghost"
          isIconOnly
          aria-label={`Más acciones para ${instance.title}`}
        >
          <EllipsisVerticalIcon />
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu>
            <Dropdown.Item
              id="manage"
              onAction={() => navigate(`/instance/${instance.id}`)}
            >
              <Label>Administrar</Label>
            </Dropdown.Item>
            <Dropdown.Item id="folder" onAction={() => void openFolder()}>
              <Label>Abrir carpeta</Label>
            </Dropdown.Item>
            <Dropdown.Item
              id="verify"
              isDisabled={!idle}
              onAction={() =>
                void useInstanceStore
                  .getState()
                  .checkAndOnlyInstall("instance", instance.id)
              }
            >
              <Label>Verificar archivos</Label>
            </Dropdown.Item>
            <Dropdown.Item
              id="remove"
              variant="danger"
              onAction={deleteDialog.open}
            >
              <Label>Eliminar</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <ConfirmDialog
        state={deleteDialog}
        title={`¿Eliminar ${instance.title}?`}
        confirm="Eliminar instancia"
        onConfirm={() => void useInstanceStore.getState().remove(instance.id)}
      >
        Se borran del disco la instancia y todos sus datos, incluidos los mundos.
        Esta acción no se puede deshacer.
      </ConfirmDialog>
    </div>
  );
}

export default function Biblioteca() {
  const navigate = useNavigate();
  const installed = useInstanceStore((s) => s.installed);
  const loading = useInstanceStore((s) => s.loading);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase());

  useEffect(() => {
    const { reload, provider } = useInstanceStore.getState();
    void reload(provider);
  }, []);

  const playedAt = (i: InstalledInstance) =>
    i.last_played ? new Date(i.last_played).getTime() : 0;
  const list = [...installed.values()]
    .filter((i) => i.title.toLocaleLowerCase().includes(deferredQuery))
    .sort((a, b) => playedAt(b) - playedAt(a));

  const openCode = () => window.dispatchEvent(new Event("open-instance-code"));

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        title="Biblioteca"
        detail={
          installed.size > 0
            ? `${installed.size} ${installed.size === 1 ? "instalada" : "instaladas"}`
            : undefined
        }
      >
        {installed.size >= SEARCH_FROM ? (
          <TextField
            aria-label="Buscar en la biblioteca"
            value={query}
            onChange={setQuery}
            className="relative w-56"
          >
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted" />
            <Input placeholder="Buscar" className="w-full pl-9" />
          </TextField>
        ) : null}
        {installed.size > 0 ? (
          <Button variant="tertiary" onPress={openCode}>
            <KeyRoundIcon />
            Ingresar código
          </Button>
        ) : null}
      </PageHeader>

      {installed.size === 0 ? (
        loading ? null : (
          <EmptyState
            title="Todavía no instalaste nada"
            action={
              <>
                <Button onPress={() => navigate("/")}>Ver la cartelera</Button>
                <Button variant="tertiary" onPress={openCode}>
                  <KeyRoundIcon />
                  Ingresar código
                </Button>
              </>
            }
          >
            Elegí una instancia de la cartelera. Cuando la instales, la jugás y
            la administrás desde acá.
          </EmptyState>
        )
      ) : list.length === 0 ? (
        <p className="p-8 text-center text-sm text-muted">
          No hay resultados para “{query.trim()}”.
        </p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-8 pb-8 max-[60rem]:px-5">
          {list.map((instance) => (
            <li key={instance.id}>
              <InstanceRow instance={instance} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
