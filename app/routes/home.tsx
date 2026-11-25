import {
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useNavigate } from "react-router";
import {
  Button,
  cn,
  Input,
  Label,
  ListBox,
  Select,
  Spinner,
  TextField,
  type Key,
} from "@heroui/react";
import {
  KeyRoundIcon,
  MegaphoneIcon,
  SearchIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { useInstanceStore } from "~/stores/instanceStore";
import {
  PROVIDERS,
  PROVIDERS_LIST,
  type ProviderId,
} from "~/data/providers.data";
import { Chevron, EmptyState, Plate, WindowMark } from "~/components/brand";
import InstanceAction from "~/components/InstanceAction";
import InstanceMedia from "~/components/InstanceMedia";
import InstanceRequirements from "~/components/InstanceRequirements";
import {
  formatLastPlayed,
  loaderLabel,
  STATUS_LABELS,
  useInstanceStatus,
} from "~/utils/instanceStatus";

/** Con pocas instancias se ven todas: el buscador solo estorba. */
const SEARCH_FROM = 6;

/** La última jugada; si no, la primera instalada; si no, la primera. */
function getFeatured(
  instances: Instance[],
  installed: Map<string, InstalledInstance>,
) {
  let latest: Instance | undefined;
  let latestTime = -1;
  for (const instance of instances) {
    const local = installed.get(instance.id);
    if (!local) continue;
    const playedAt = local.last_played
      ? new Date(local.last_played).getTime()
      : -1;
    if (!latest || playedAt > latestTime) {
      latest = instance;
      latestTime = playedAt;
    }
  }
  return latest ?? instances[0];
}

/** La instancia elegida, a toda la pantalla. */
function Stage({ instance }: { instance: Instance }) {
  const navigate = useNavigate();
  const status = useInstanceStatus(instance.id);
  const local = useInstanceStore((s) => s.installed.get(instance.id));

  return (
    <section
      aria-labelledby="stage-title"
      className="relative isolate flex min-w-0 flex-1 overflow-hidden bg-background"
    >
      <div
        key={instance.id}
        aria-hidden="true"
        className="absolute inset-0 -z-20 full-motion:animate-sweep"
      >
        {instance.animation ? (
          <video
            src={instance.animation}
            poster={instance.landscape || undefined}
            autoPlay
            loop
            muted
            playsInline
            className="size-full object-cover"
          />
        ) : (
          <InstanceMedia src={instance.landscape} className="size-full" />
        )}
      </div>
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgb(11_11_12/.94)_0%,rgb(11_11_12/.66)_34%,transparent_72%),linear-gradient(90deg,rgb(11_11_12/.6),transparent_60%)]" />

      <div className="flex max-w-3xl min-w-0 flex-col justify-end gap-4 p-10 max-[60rem]:p-6 [@media(max-height:40rem)]:gap-3">
        <h1
          id="stage-title"
          className="line-clamp-2 font-brand text-[length:clamp(2rem,4.6vw,4rem)] leading-[1.02] text-balance text-white"
        >
          {instance.title}
        </h1>
        <Plate lead={STATUS_LABELS[status]} quiet={status === "available" || status === "installed"}>
          Minecraft {instance.minecraft_version} ·{" "}
          {loaderLabel(instance.loader.enable ? instance.loader.type : null)}
        </Plate>
        {local && status !== "installing" ? (
          <p className="text-sm text-white/80">
            {formatLastPlayed(local.last_played)}
          </p>
        ) : null}
        <InstanceRequirements instance={instance} className="text-white/90" />
        <div className="mt-2 flex items-center gap-2">
          <InstanceAction id={instance.id} title={instance.title} size="lg" />
          {local ? (
            <Button
              variant="secondary"
              isIconOnly
              aria-label={`Administrar ${instance.title}`}
              className="size-14"
              onPress={() => navigate(`/instance/${instance.id}`)}
            >
              <SlidersHorizontalIcon className="size-5" />
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function PosterStatus({ id }: { id: string }) {
  const status = useInstanceStatus(id);
  if (status === "available") return null;
  return (
    <span className="flex items-center gap-1.5 text-xs text-white/85">
      <WindowMark
        className={cn(
          "w-1.5 shrink-0",
          status === "running"
            ? "text-success"
            : status === "installed"
              ? "text-white/60"
              : "text-accent-bright",
        )}
      />
      {STATUS_LABELS[status]}
    </span>
  );
}

function Poster({
  instance,
  isSelected,
  onSelect,
}: {
  instance: Instance;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      className="corte focus-inset group relative block h-24 w-full cursor-pointer overflow-hidden bg-surface-secondary text-left"
    >
      <InstanceMedia
        src={instance.landscape}
        className={cn(
          "absolute inset-0 size-full full-motion:transition-[opacity,scale] full-motion:duration-300 full-motion:ease-brand",
          isSelected
            ? "opacity-100"
            : "opacity-60 group-hover:opacity-80 full-motion:group-hover:scale-[1.03]",
        )}
      />
      <span className="absolute inset-0 bg-[linear-gradient(90deg,rgb(11_11_12/.85),rgb(11_11_12/.25)_85%)]" />
      <span className="absolute inset-0 flex flex-col justify-end gap-1 py-3 pr-10 pl-4">
        <span className="line-clamp-2 font-brand text-[15px] leading-tight text-white">
          {instance.title}
        </span>
        <PosterStatus id={instance.id} />
      </span>
      {isSelected ? (
        <span
          aria-hidden="true"
          className="corte-placa absolute top-0 right-0 bg-accent py-2 pr-4 pl-3 text-accent-foreground"
        >
          <Chevron left />
        </span>
      ) : null}
    </button>
  );
}

export default function Home() {
  const listRef = useRef<HTMLUListElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase());

  const instances = useInstanceStore((s) => s.remote);
  const installed = useInstanceStore((s) => s.installed);
  const provider = useInstanceStore((s) => s.provider);
  const loading = useInstanceStore((s) => s.loading);

  useEffect(() => {
    const { reload, provider } = useInstanceStore.getState();
    void reload(provider);
  }, []);

  const featured =
    instances.find((i) => i.id === selectedId) ??
    getFeatured(instances, installed);
  const filtered = deferredQuery
    ? instances.filter((i) =>
        i.title.toLocaleLowerCase().includes(deferredQuery),
      )
    : instances;

  const handleProviderChange = (value: Key | null) => {
    if (value === "stackedhost-promo") {
      window.open("https://stackedhost.com", "_blank", "noopener,noreferrer");
      return;
    }
    if (PROVIDERS.has((value as ProviderId) || "")) {
      setSelectedId(null);
      setQuery("");
      void useInstanceStore.getState().reload(value as ProviderId);
    }
  };

  // Flechas arriba/abajo recorren la cartelera.
  const handleListKeys = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const posters = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ];
    const at = posters.indexOf(document.activeElement as HTMLButtonElement);
    const next = posters[at + (e.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
    next.click();
  };

  return (
    <main className="flex min-w-0 flex-1">
      {featured ? (
        <Stage instance={featured} />
      ) : (
        <section className="flex min-w-0 flex-1 bg-surface">
          {loading ? (
            <p
              role="status"
              className="m-auto flex items-center gap-3 text-muted"
            >
              <Spinner size="sm" color="current" />
              Buscando instancias…
            </p>
          ) : (
            <EmptyState title="Todo tranqui por acá">
              {PROVIDERS.get(provider)?.name} no tiene instancias públicas en
              este momento. Si te pasaron un código, ingresalo desde la
              cartelera.
            </EmptyState>
          )}
        </section>
      )}

      <aside
        aria-label="Cartelera de instancias"
        className="flex w-[clamp(15rem,27vw,21rem)] shrink-0 flex-col bg-background"
      >
        <div className="flex flex-col gap-1.5 p-3 pb-1.5">
          <Select
            aria-label="Proveedor de instancias"
            value={provider}
            onChange={handleProviderChange}
            fullWidth
          >
            <Select.Trigger className="h-11 items-center">
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {PROVIDERS_LIST.map((item) => (
                  <ListBox.Item
                    key={item.id}
                    id={item.id}
                    textValue={item.name}
                  >
                    <div className="flex items-center gap-2.5">
                      <item.icon className="size-4" />
                      <Label>{item.name}</Label>
                    </div>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
                <ListBox.Item
                  id="stackedhost-promo"
                  textValue="StackedHost"
                  className="border-t border-separator data-[selected=true]:hidden"
                >
                  <div className="flex items-center gap-2.5">
                    <MegaphoneIcon className="size-4 text-warning" />
                    <Label className="text-xs text-muted">
                      ¿Querés tu propio proveedor?
                    </Label>
                  </div>
                </ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
          {instances.length >= SEARCH_FROM ? (
            <TextField
              aria-label="Buscar instancias"
              value={query}
              onChange={setQuery}
              className="relative"
            >
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted" />
              <Input placeholder="Buscar" className="w-full pl-9" />
            </TextField>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {filtered.length > 0 ? (
            <ul
              ref={listRef}
              onKeyDown={handleListKeys}
              className="flex flex-col gap-1.5"
            >
              {filtered.map((instance) => (
                <li key={instance.id}>
                  <Poster
                    instance={instance}
                    isSelected={instance.id === featured?.id}
                    onSelect={() => setSelectedId(instance.id)}
                  />
                </li>
              ))}
            </ul>
          ) : deferredQuery ? (
            <p className="px-1 py-6 text-center text-sm text-muted">
              No hay resultados para “{query.trim()}”.
            </p>
          ) : null}
        </div>

        <div className="p-3 pt-0">
          <Button
            variant="tertiary"
            fullWidth
            className="h-11"
            onPress={() =>
              window.dispatchEvent(new Event("open-instance-code"))
            }
          >
            <KeyRoundIcon />
            Ingresar código
          </Button>
        </div>
      </aside>
    </main>
  );
}
