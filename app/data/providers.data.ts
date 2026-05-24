import CrysisIsotipo from "~/components/icons/Isotipo";

export const PROVIDERS_LIST: Provider[] = [
  {
    id: "crysis-launcher",
    name: "Crysis Studio",
    icon: CrysisIsotipo,
  },
  {
    id: "ban-game-launcher",
    name: "Ban Game Studio",
  },
] as const;

export const PROVIDERS: Map<string, Provider> = new Map(
  PROVIDERS_LIST.map((p) => [p.id, p]),
);
