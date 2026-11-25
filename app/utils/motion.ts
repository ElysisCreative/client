import { invoke } from "@tauri-apps/api/core";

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

/**
 * Without a GPU, marks `<html data-motion="lite">`: the `full-motion:` variant
 * (app.css) stops applying, so sweeps and zooms stay off. Small feedback
 * (progress bars, spinners, color changes) keeps working.
 */
export async function initMotion() {
  const accelerated = await invoke<boolean>("has_hardware_acceleration").catch(
    () => true,
  );
  if (!accelerated || hasSoftwareWebGL())
    document.documentElement.setAttribute("data-motion", "lite");
}
