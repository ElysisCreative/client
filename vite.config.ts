import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  // Prebundle imports that are only reached through route/component modules.
  // Otherwise Vite can invalidate the graph after Tauri has loaded the WebView
  // and the embedded HMR client may miss the resulting full reload.
  optimizeDeps: {
    include: [
      "@heroui/react",
      "@hostmylauncher/tauri",
      "@tanstack/react-virtual",
      "@tauri-apps/api/app",
      "@tauri-apps/api/core",
      "@tauri-apps/api/event",
      "@tauri-apps/api/window",
      "@tauri-apps/plugin-dialog",
      "@tauri-apps/plugin-notification",
      "@tauri-apps/plugin-process",
      "@tauri-apps/plugin-updater",
      "lucide-react",
      "qrcode.react",
      "three",
      "three/examples/jsm/loaders/GLTFLoader.js",
      "zustand",
    ],
  },
  resolve: {
    tsconfigPaths: true,
  },
});
