import type { ReactNode } from "react";
import { cn } from "@heroui/react";

/* Piezas del manual de marca, las mismas que usa la web. */

/** Ventana del isotipo: el marcador de listas y estados. */
export function WindowMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 60 95" aria-hidden="true" className={className}>
      <path fill="currentColor" d="M0 0 L60 40 L60 95 L0 55 Z" />
    </svg>
  );
}

/** Placa trapezoidal que señala la tarjeta elegida. */
export function ActiveMark({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 120 14"
      aria-hidden="true"
      className={cn("h-1 w-7", className)}
      style={style}
    >
      <path fill="currentColor" d="M0 0 L120 0 L100 14 L20 14 Z" />
    </svg>
  );
}

/** Chevron del isotipo, apuntando a la derecha (o a la izquierda). */
export function Chevron({
  className,
  left = false,
}: {
  className?: string;
  left?: boolean;
}) {
  return (
    <svg
      viewBox="154 185 482 207"
      aria-hidden="true"
      className={cn("w-3", left ? "-rotate-90" : "rotate-90", className)}
    >
      <path
        fill="currentColor"
        d="M154.5 348.5 L395 185 L635.5 348.5 L563.5 392 L395 278 L226.5 392 Z"
      />
    </svg>
  );
}

/** Retícula isométrica: líneas a ±34° y verticales, donde encaja el cubo. */
export function IsoGrid({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} width="100%" height="100%">
      <defs>
        <pattern
          id="iso-grid"
          width="118"
          height="80"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 0 L118 80 M0 80 L118 0 M0 0 V80"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#iso-grid)" />
    </svg>
  );
}

/** Placa doble: el dato principal sobre el acento y el resto con corte. */
export function Plate({
  lead,
  children,
  quiet = false,
  className,
}: {
  lead: ReactNode;
  children?: ReactNode;
  /** Sin acento: para estados que no piden atención. */
  quiet?: boolean;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex w-fit max-w-full font-brand text-[11px] leading-none tracking-[.1em] whitespace-nowrap uppercase",
        className,
      )}
    >
      <span
        className={cn(
          "px-3 py-2",
          quiet ? "bg-foreground text-background" : "bg-accent text-accent-foreground",
          !children && "corte-placa pr-5",
        )}
      >
        {lead}
      </span>
      {children ? (
        <span className="corte-placa truncate bg-default py-2 pr-6 pl-3 text-foreground">
          {children}
        </span>
      ) : null}
    </p>
  );
}

/** Encabezado de las pantallas internas (Biblioteca, Skins, Ajustes…). */
export function PageHeader({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-3 px-8 pt-7 pb-5 max-[60rem]:px-5">
      <div className="flex min-w-0 items-baseline gap-3">
        <h1 className="font-brand text-[2rem] leading-none">{title}</h1>
        {detail ? <p className="text-sm text-muted">{detail}</p> : null}
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </header>
  );
}

/**
 * CrysBot con un mensaje y, si hay, la salida: con su plano cuando todavía no
 * hay nada, y sin batería cuando algo falló (`error`).
 */
export function EmptyState({
  title,
  children,
  action,
  error = false,
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  error?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-1 items-center justify-center gap-8 p-8 max-[52rem]:gap-5",
        className,
      )}
    >
      <img
        src={`/images/mascot/crys/${error ? "zzz.png" : "blueprint.webp"}`}
        alt=""
        className="h-40 w-auto shrink-0 object-contain"
      />
      <div className="max-w-sm">
        <p className="font-brand text-xl text-balance">{title}</p>
        {children ? (
          <p className="mt-2 text-sm text-pretty text-muted">{children}</p>
        ) : null}
        {action ? <div className="mt-5 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
