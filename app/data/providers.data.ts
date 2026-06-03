import CrysisIsotipo from "~/components/icons/Isotipo";

export const PROVIDERS_LIST = [
  {
    id: "crysis-launcher",
    name: "Crysis Studio",
    icon: CrysisIsotipo,
  },
  {
    id: "ban-game-launcher",
    name: "Ban Game Studio",
    icon: null,
  },
  {
    id: "prime-launcher",
    name: "Ban Game Studio",
    icon: null,
  },
] as const;

export type ProviderId = (typeof PROVIDERS_LIST)[number]["id"];

export const PROVIDERS: Map<ProviderId, Provider> = new Map(
  PROVIDERS_LIST.map((p) => [p.id, p]),
);
