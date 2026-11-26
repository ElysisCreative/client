import { cn } from "@heroui/react";
import Isotipo from "./icons/Isotipo";

const BARS = [
  { x: 355, y: 145, h: 315 },
  { x: 430, y: 105, h: 355 },
];
const WINDOW = { x: 205, y: 190, w: 46, h: 74 };

/**
 * El escenario de la intro, quieto y tenue: haz de luz, barras, ventanas, el
 * suelo en rombos y el cubo. Es la portada de las instancias sin imagen; no se
 * mueve nunca, así que no gasta nada mientras está en pantalla.
 */
export default function BrandScene({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("absolute inset-0 overflow-hidden bg-background", className)}
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_50%_38%,color-mix(in_srgb,var(--accent-deep)_45%,transparent),transparent_70%)]" />
      <svg
        viewBox="0 0 1150 720"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full"
      >
        <defs>
          <linearGradient id="brand-scene-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFD9D8" stopOpacity="0.22" />
            <stop offset="1" stopColor="#FF2C2C" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points="530,0 620,0 720,430 430,430" fill="url(#brand-scene-beam)" />
        <g opacity="0.55">
          {[1, -1].flatMap((side) =>
            BARS.map((bar, i) => (
              <rect
                key={`${side}-${i}`}
                x={side === 1 ? bar.x : 1150 - bar.x - 3}
                y={bar.y}
                width="3"
                height={bar.h}
                className="fill-accent-bright stroke-accent"
                strokeOpacity="0.2"
                strokeWidth="9"
                paintOrder="stroke"
              />
            )),
          )}
          {[1, -1].map((side) => {
            const x = side === 1 ? WINDOW.x : 1150 - WINDOW.x - WINDOW.w;
            const skew = WINDOW.h * 0.35 * side;
            return (
              <path
                key={side}
                d={`M${x} ${WINDOW.y} L${x + WINDOW.w} ${WINDOW.y + skew} L${x + WINDOW.w} ${WINDOW.y + WINDOW.h + skew} L${x} ${WINDOW.y + WINDOW.h} Z`}
                className="fill-accent"
                fillOpacity="0.6"
              />
            );
          })}
          <g fill="none" className="stroke-accent-bright" strokeWidth="1.6">
            <path d="M575 425 L1060 495 L575 580 L90 495 Z" strokeOpacity="0.5" />
            <path d="M575 445 L880 490 L575 544 L270 490 Z" strokeOpacity="0.35" />
            <path
              d="M575 462 L720 484 L575 510 L430 484 Z"
              className="fill-accent-bright"
              fillOpacity="0.1"
              strokeOpacity="0.3"
            />
          </g>
        </g>
      </svg>
      <div className="absolute top-[30%] left-1/2 h-[136px] w-[118px] -translate-1/2">
        <div className="absolute -inset-16 bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--accent)_35%,transparent),transparent_75%)]" />
        <Isotipo className="relative size-full text-accent opacity-80" />
      </div>
    </div>
  );
}
