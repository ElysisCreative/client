import { useId } from "react";
import { cn } from "@heroui/react";
import { ISOTYPE_INNER, ISOTYPE_OUTER } from "./icons/Isotipo";

/**
 * El cubo de la marca trabajando: se abre por la grieta, con luz roja adentro,
 * y se vuelve a cerrar. Va en JUGAR mientras instala, inicia o se detiene.
 * Sin GPU (modo lite) queda quieto y cerrado.
 */
export default function BusyCube({ className }: { className?: string }) {
  // useId trae caracteres que no sirven dentro de url(#…).
  const id = `busy-cube-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <span
      aria-hidden="true"
      className={cn("busy-cube relative inline-block h-[25px] w-[22px]", className)}
    >
      <span className="busy-cube__crack absolute top-[30%] left-[calc(50%-1px)] h-[70%] w-0.5 bg-accent-bright opacity-0 shadow-[0_0_10px_rgb(255_44_44/.9)]" />
      <svg
        viewBox="0 0 351 406"
        className="absolute inset-0 size-full overflow-visible"
      >
        <defs>
          <clipPath id={`${id}-left`}>
            <rect x="-40" y="-40" width="215.5" height="490" />
          </clipPath>
          <clipPath id={`${id}-right`}>
            <rect x="175.5" y="-40" width="215.5" height="490" />
          </clipPath>
        </defs>
        {(["left", "right"] as const).map((side) => (
          <g
            key={side}
            className={`busy-cube__${side}`}
            clipPath={`url(#${id}-${side})`}
          >
            <path fill="currentColor" fillRule="evenodd" d={ISOTYPE_OUTER} />
            <path fill="currentColor" d={ISOTYPE_INNER} />
          </g>
        ))}
      </svg>
    </span>
  );
}
