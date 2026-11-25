import { NavLink } from "react-router";
import { cn } from "@heroui/react";
import { SettingsIcon } from "lucide-react";
import AccountMenu from "./AccountMenu";
import Isotipo from "./icons/Isotipo";
import Wordmark from "./icons/Wordmark";

const NAV_ITEMS = [
  { path: "/", name: "Inicio" },
  { path: "/biblioteca", name: "Biblioteca" },
  { path: "/skins", name: "Skins" },
];

/** La sección actual lleva la línea roja sobre el borde de la barra. */
const navLink =
  (className: string) =>
  ({ isActive }: { isActive: boolean }) =>
    cn(
      "focus-inset relative flex items-center transition-colors",
      "after:absolute after:-bottom-px after:h-[3px] after:origin-left after:bg-accent after:transition-transform after:duration-200",
      isActive
        ? "text-foreground after:scale-x-100"
        : "text-muted after:scale-x-0 hover:text-foreground",
      className,
    );

/** Barra de la marca (56px): firma, secciones, ajustes y cuenta. */
export default function TopBar() {
  return (
    <header className="relative z-40 flex h-14 shrink-0 items-stretch gap-8 border-b border-surface-secondary bg-background pl-5 max-[60rem]:gap-4">
      <NavLink
        to="/"
        aria-label="Elysis Client, inicio"
        className="flex items-center gap-2.5 transition-opacity hover:opacity-80"
      >
        <Isotipo className="h-8 w-7 text-accent" />
        <Wordmark />
      </NavLink>

      <nav aria-label="Principal" className="flex min-w-0 flex-1">
        <ul className="flex items-stretch">
          {NAV_ITEMS.map(({ path, name }) => (
            <li key={path} className="flex">
              <NavLink
                to={path}
                end
                className={navLink(
                  "px-4 font-brand text-[13px] tracking-[.08em] uppercase after:inset-x-4 max-[60rem]:px-3 max-[60rem]:after:inset-x-3",
                )}
              >
                {name}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex items-stretch">
        <NavLink
          to="/settings"
          aria-label="Ajustes"
          title="Ajustes"
          className={navLink("w-14 justify-center after:inset-x-4")}
        >
          <SettingsIcon className="size-5" />
        </NavLink>
        <AccountMenu />
      </div>
    </header>
  );
}
