import CrysisIsotipo from "~/components/icons/Isotipo";
import BannedIcon from "~/components/icons/providers/BannedIcon";

export const PROVIDERS_LIST = [
  {
    id: "crysis-launcher",
    name: "Crysis Studio",
    icon: CrysisIsotipo,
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
