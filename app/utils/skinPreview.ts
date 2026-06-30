import { SkinViewerGLTF, type SkinViewerOptions } from "./SkinViewerGLTF";

export interface GenerateSkinPreviewOptions {
  width?: number;
  height?: number;
  frontRotation?: number;
  capeUrl?: string | null;
  /** Inclinación vertical de la cámara en radianes (positivo = mira hacia arriba desde abajo). */
  cameraTilt?: number;
}

const DEFAULTS = {
  width: 256,
  height: 512,
  frontRotation: 0.4,
  cameraTilt: 0.12,
};

export async function generateSkinPreview(
  dataUrl: string,
  model: "classic" | "slim" = "classic",
  opts: GenerateSkinPreviewOptions = {},
): Promise<string> {
  const width = opts.width ?? DEFAULTS.width;
  const height = opts.height ?? DEFAULTS.height;
  const frontRotation = opts.frontRotation ?? DEFAULTS.frontRotation;
  const cameraTilt = opts.cameraTilt ?? DEFAULTS.cameraTilt;

  const container = document.createElement("div");
  container.style.position = "fixed";
  container.style.left = "-99999px";
  container.style.top = "0";
  container.style.width = `${width}px`;
  container.style.height = `${height}px`;
  container.style.pointerEvents = "none";
  document.body.appendChild(container);

  const canvas = document.createElement("canvas");
  container.appendChild(canvas);

  const options: SkinViewerOptions = {
    canvas,
    width,
    height,
    skin: dataUrl,
    model,
    autoRotate: false,
    preserveDrawingBuffer: true,
    initialRotation: frontRotation,
    cameraTilt,
  };
  if (opts.capeUrl) options.cape = opts.capeUrl;

  const viewer = new SkinViewerGLTF(options);

  try {
    await viewer.loadSkin(dataUrl, model);

    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    viewer.renderer.render(viewer.scene, viewer.camera);
    return viewer.canvas.toDataURL("image/png");
  } finally {
    viewer.dispose();
    container.remove();
  }
}
