import ElysisIsotipo from "~/components/icons/Isotipo";
import BannedIcon from "~/components/icons/providers/BannedIcon";

export const PROVIDERS_LIST = [
  {
    id: "elysis-creative",
    name: "Elysis Creative",
    icon: ElysisIsotipo,
  },
  {
    id: "ban-game-launcher",
    name: "Banned Studios",
    icon: BannedIcon,
  },
] as const;

export type ProviderId = (typeof PROVIDERS_LIST)[number]["id"];

export const PROVIDERS: Map<ProviderId, Provider> = new Map(
  PROVIDERS_LIST.map((p) => [p.id, p]),
);

/**
 * El selector de proveedor está oculto: cada estudio tiene su propio launcher.
 * Con `false` se usa siempre el primero de la lista y se ignora el guardado.
 * Volver a `true` alcanza para mostrarlo otra vez en Ajustes.
 */
export const PROVIDER_PICKER = false;
