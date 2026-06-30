import { useEffect, useRef } from "react";
import { SkinViewerGLTF } from "~/utils/SkinViewerGLTF";
import type { ArmStyle } from "~/stores/skinStore";

const toModel = (armStyle: ArmStyle) =>
  armStyle === "slim" ? "slim" : "classic";

/**
 * React wrapper alrededor de la clase imperativa `SkinViewerGLTF`.
 * Crea el visor una vez, recarga la textura/modelo cuando cambian, y libera
 * los recursos de WebGL al desmontar.
 */
export default function SkinViewer({
  dataUrl,
  armStyle,
  className,
}: {
  dataUrl?: string;
  armStyle: ArmStyle;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewerGLTF | null>(null);

  // Crear el visor una sola vez (y disponerlo al desmontar).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;

    const viewer = new SkinViewerGLTF({
      canvas,
      width: parent?.clientWidth || 300,
      height: parent?.clientHeight || 400,
      model: toModel(armStyle),
      skin: dataUrl,
      autoRotate: false,
      initialRotation: 0.4,
    });
    viewerRef.current = viewer;
    if (dataUrl) viewer.loadSkin(dataUrl, toModel(armStyle));

    const ro = parent
      ? new ResizeObserver(() => {
          viewer.setSize(parent.clientWidth, parent.clientHeight);
        })
      : null;
    if (parent && ro) ro.observe(parent);

    return () => {
      ro?.disconnect();
      viewer.dispose();
      viewerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recargar cuando cambia la skin o el estilo de brazo.
  useEffect(() => {
    if (viewerRef.current && dataUrl) {
      viewerRef.current.loadSkin(dataUrl, toModel(armStyle));
    }
  }, [dataUrl, armStyle]);

  return (
    <div className={className}>
      <canvas ref={canvasRef} className="size-full" />
    </div>
  );
}
