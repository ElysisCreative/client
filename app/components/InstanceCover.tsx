import { useState } from "react";
import { cn } from "@heroui/react";
import BrandScene from "./BrandScene";

/**
 * Portada a pantalla completa, por detrás de la barra superior y la inferior
 * (el layout es el contenedor). Sin imagen, o si no carga, queda el escenario.
 */
export default function InstanceCover({
  id,
  src,
  video,
  dim = false,
  darken = false,
}: {
  /** Cambia con la instancia: la portada nueva entra con un fundido. */
  id?: string;
  src?: string | null;
  video?: string | null;
  /** Más oscura, para pantallas con texto encima. */
  dim?: boolean;
  /** Oscurece aún más, con un fundido (p. ej. al abrir "Ver detalles"). */
  darken?: boolean;
}) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const art = src && !failed.has(src) ? src : null;
  const media = "absolute inset-0 size-full object-cover object-[center_35%] full-motion:animate-cover-in";

  return (
    <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden bg-background">
      {!art ? (
        <BrandScene />
      ) : video ? (
        <video key={id} src={video} poster={art} autoPlay loop muted playsInline className={media} />
      ) : (
        <img
          key={id}
          src={art}
          alt=""
          onError={() => setFailed((prev) => new Set(prev).add(art))}
          className={media}
        />
      )}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_75%_at_50%_34%,transparent_0%,rgb(11_11_12/.5)_65%,rgb(11_11_12/.95)_100%)]" />
      {dim ? (
        <div className="absolute inset-x-0 top-0 h-2/5 bg-linear-to-b from-background/75 to-transparent" />
      ) : null}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 bg-linear-to-t from-background to-transparent",
          dim ? "h-[82%] via-background via-45%" : "h-[62%] via-background/85",
        )}
      />
      <div
        className={cn(
          "absolute inset-0 bg-background/60 full-motion:transition-opacity full-motion:duration-300 full-motion:ease-brand",
          darken ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}
