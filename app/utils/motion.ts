import { invoke } from "@tauri-apps/api/core";
import { getPreference } from "./preferences";

/** WebGL drawn by the CPU (or no WebGL at all). WebKit hides its renderer. */
function hasSoftwareWebGL(): boolean {
  const gl = document.createElement("canvas").getContext("webgl");
  if (!gl) return true;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(
    String(renderer),
  );
}

let withoutGpu = false;
let resolveReady: (lite: boolean) => void = () => {};

/** Resolves once the GPU check is done: `true` when motion is lite. */
export const motionReady = new Promise<boolean>((resolve) => {
  resolveReady = resolve;
});

/**
 * Lite motion (`<html data-motion="lite">`) turns the `full-motion:` variant
 * off (app.css): sweeps and zooms stay still while small feedback (progress
 * bars, spinners, color changes) keeps working. "Reducir animaciones" also
 * sets `data-reduce-motion`, which stops every animation and transition.
 */
export function applyMotion() {
  const reduce = getPreference("reduceMotion");
  const root = document.documentElement;
  root.toggleAttribute("data-reduce-motion", reduce);
  if (withoutGpu || reduce) root.setAttribute("data-motion", "lite");
  else root.removeAttribute("data-motion");
}

export async function initMotion() {
  const accelerated = await invoke<boolean>("has_hardware_acceleration").catch(
    () => true,
  );
  withoutGpu = !accelerated || hasSoftwareWebGL();
  applyMotion();
  resolveReady(document.documentElement.dataset.motion === "lite");
}
