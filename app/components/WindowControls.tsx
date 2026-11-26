import { t } from "~/i18n";
import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { cn } from "@heroui/react";
import { CopyIcon, MinusIcon, SquareIcon, XIcon } from "lucide-react";
import { getPreference } from "~/utils/preferences";

const BUTTON =
  "focus-inset flex h-full w-12 cursor-pointer items-center justify-center text-muted transition-colors duration-150 hover:text-foreground";

/** La barra del sistema, o la propia, según «Marco del sistema» en Ajustes. */
export function applyWindowFrame() {
  void getCurrentWindow()
    .setDecorations(getPreference("nativeFrame"))
    .catch(() => {});
}

/** Botones de la ventana cuando la barra del sistema está oculta. */
export default function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    const sync = () =>
      win
        .isMaximized()
        .then((value) => !cancelled && setMaximized(value))
        .catch(() => {});
    void sync();
    win
      .onResized(sync)
      .then((fn) => (cancelled ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  return (
    <div role="group" aria-label={t("Ventana")} className="flex items-stretch">
      <button
        type="button"
        aria-label={t("Minimizar")}
        onClick={() => void getCurrentWindow().minimize()}
        className={cn(BUTTON, "hover:bg-surface-secondary")}
      >
        <MinusIcon className="size-4" />
      </button>
      {/* A 12px y con el trazo engrosado: el cuadrado mide lo mismo que el guion y la X. */}
      <button
        type="button"
        aria-label={maximized ? t("Restaurar") : t("Maximizar")}
        onClick={() => void getCurrentWindow().toggleMaximize()}
        className={cn(BUTTON, "hover:bg-surface-secondary")}
      >
        {maximized ? (
          <CopyIcon className="size-3 -scale-x-100" strokeWidth={2.67} />
        ) : (
          <SquareIcon className="size-3" strokeWidth={2.67} />
        )}
      </button>
      <button
        type="button"
        aria-label={t("Cerrar")}
        onClick={() => void getCurrentWindow().close()}
        className={cn(BUTTON, "hover:bg-accent hover:text-accent-foreground")}
      >
        <XIcon className="size-4" />
      </button>
    </div>
  );
}
