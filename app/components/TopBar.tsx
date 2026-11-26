import { t } from "~/i18n";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { NavLink, useLocation } from "react-router";
import { cn } from "@heroui/react";
import { SettingsIcon } from "lucide-react";
import AccountMenu from "./AccountMenu";
import { ActiveMark } from "./brand";
import Isotipo from "./icons/Isotipo";
import WindowControls from "./WindowControls";
import { useNativeFrame } from "~/utils/preferences";

const NAV_ITEMS = [
  { path: "/", name: t("Inicio") },
  { path: "/biblioteca", name: t("Biblioteca") },
  { path: "/skins", name: "Skins" },
];

const navLink =
  (className: string) =>
  ({ isActive }: { isActive: boolean }) =>
    cn(
      "focus-inset relative flex items-center transition-colors",
      isActive ? "text-foreground" : "text-muted hover:text-foreground",
      className,
    );

/** La sección de la navegación a la que pertenece una ruta, si pertenece. */
function sectionOf(pathname: string) {
  if (pathname === "/") return "/";
  return ["/biblioteca", "/skins", "/settings"].find((path) =>
    pathname.startsWith(path),
  );
}

/**
 * Fuera de la navegación (una instancia, Créditos, 404) la placa se queda en
 * la última sección visitada.
 */
function useSection() {
  const current = sectionOf(useLocation().pathname);
  const last = useRef(current);
  if (current) last.current = current;
  return current ?? last.current;
}

/**
 * La placa roja bajo la sección actual. Vive dentro del enlace activo, así que
 * siempre está centrada y fija (al redimensionar, con o sin marco nativo); al
 * cambiar de sección se desliza desde donde está ahora el enlace anterior.
 */
function SectionMark() {
  return (
    <span
      aria-hidden="true"
      data-section-mark
      className="pointer-events-none absolute -bottom-px left-1/2 -translate-x-1/2"
    >
      <ActiveMark className="block w-8 rotate-180 text-accent-bright" />
    </span>
  );
}

/** Desliza la placa nueva desde el centro del enlace de la sección anterior. */
function useSectionSlide(
  header: RefObject<HTMLElement | null>,
  section: string | undefined,
) {
  const previous = useRef(section);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = section;
    const bar = header.current;
    if (!bar || !from || !section || from === section) return;
    if (document.documentElement.dataset.motion === "lite") return;
    const mark = bar.querySelector<HTMLElement>("[data-section-mark]");
    const fromLink = bar.querySelector<HTMLElement>(`[data-section="${from}"]`);
    const toLink = bar.querySelector<HTMLElement>(`[data-section="${section}"]`);
    if (!mark || !fromLink || !toLink) return;
    const center = (el: HTMLElement) => {
      const box = el.getBoundingClientRect();
      return box.left + box.width / 2;
    };
    mark.animate(
      [
        { transform: `translateX(${center(fromLink) - center(toLink)}px)` },
        { transform: "none" },
      ],
      { duration: 300, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
    );
  }, [header, section]);
}

/** Separador corto entre grupos de la derecha, igual a ambos lados de la cuenta. */
function Divider() {
  return <span aria-hidden="true" className="my-4 w-px shrink-0 bg-separator" />;
}

/**
 * Barra de la ventana (56px): firma, secciones centradas, ajustes, cuenta y
 * los botones de la ventana. Se arrastra desde cualquier parte vacía.
 */
export default function TopBar() {
  const nativeFrame = useNativeFrame();
  const headerRef = useRef<HTMLElement>(null);
  const section = useSection();
  useSectionSlide(headerRef, section);
  return (
    <header
      ref={headerRef}
      data-tauri-drag-region
      className="relative z-40 grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch border-b border-foreground/[.06] bg-linear-to-b from-background/95 to-background/60"
    >
      <div data-tauri-drag-region className="flex min-w-0 items-center pl-5">
        <NavLink
          to="/"
          aria-label={t("Elysis Client, inicio")}
          className="focus-inset flex h-8 items-center gap-3 transition-opacity hover:opacity-80"
        >
          <Isotipo className="h-7 w-6 shrink-0 text-accent" />
          <span className="font-display text-sm leading-none tracking-[.1em] whitespace-nowrap">
            ELYSIS CLIENT
          </span>
        </NavLink>
      </div>

      <nav aria-label={t("Principal")} className="flex">
        <ul className="flex items-stretch">
          {NAV_ITEMS.map(({ path, name }) => (
            <li key={path} className="flex">
              <NavLink
                to={path}
                end
                data-section={path}
                className={navLink(
                  "px-4 font-brand text-[13px] tracking-[.08em] uppercase max-[60rem]:px-3",
                )}
              >
                {name}
                {section === path ? <SectionMark /> : null}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div data-tauri-drag-region className="flex min-w-0 items-stretch justify-end">
        <NavLink
          to="/settings"
          aria-label={t("Ajustes")}
          title={t("Ajustes")}
          data-section="/settings"
          className={navLink("w-12 shrink-0 justify-center")}
        >
          <SettingsIcon className="size-5" />
          {section === "/settings" ? <SectionMark /> : null}
        </NavLink>
        <Divider />
        <AccountMenu />
        {nativeFrame ? null : (
          <>
            <Divider />
            <WindowControls />
          </>
        )}
      </div>
    </header>
  );
}
