import { cn } from "@heroui/react";
import { useState } from "react";
import Isotipo from "./icons/Isotipo";

/** Portada de una instancia; sin imagen (o si falla) quedan las franjas. */
export default function InstanceMedia({
  src,
  className,
}: {
  src?: string | null;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "franjas grid place-items-center bg-surface-secondary",
          className,
        )}
      >
        <Isotipo className="h-2/5 max-h-24 w-auto text-accent" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailed(src)}
      className={cn("object-cover", className)}
    />
  );
}
