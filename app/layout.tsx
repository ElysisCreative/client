import { useEffect } from "react";
import { Outlet } from "react-router";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { Toast } from "@heroui/react";
import { useInstanceStore } from "./stores/instanceStore";
import { useAuthStore } from "./stores/authStore";
import { useElysisSessionStore } from "./stores/elysisSessionStore";
import { useActivityStore } from "./stores/activityStore";
import { useLogStore } from "./stores/logStore";
import CodeModal from "./components/CodeModal";
import DeviceCodeModal from "./components/DeviceCodeModal";
import FirstTimeModal from "./components/FirstTimeModal";
import LaunchBar from "./components/LaunchBar";
import Intro from "./components/intro/Intro";
import TopBar from "./components/TopBar";
import { UpdateProvider } from "./context/updateContext";
import { initMotion } from "./utils/motion";
import { applyWindowFrame } from "./components/WindowControls";

export default function Layout() {
  const provider = useInstanceStore((state) => state.provider);

  const preventContextMenu = async (e: PointerEvent) => {
    if (import.meta.env.DEV) return;
    e.preventDefault();
  };

  useEffect(() => {
    getCurrentWindow().show();

    useAuthStore.getState().init();
    useElysisSessionStore.getState().init();
    useInstanceStore.getState().init();
    useActivityStore.getState().init();
    useLogStore.getState().init();
    void initMotion();
    applyWindowFrame();

    window.addEventListener("contextmenu", preventContextMenu);
    return () => {
      window.removeEventListener("contextmenu", preventContextMenu);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-provider", provider);
  }, [provider]);

  // Dev-only: Ctrl+Shift+P captures a clean, frameless PNG of the window. The
  // backend handles everything (decorations off, square corners, crop, save,
  // reveal). The `dev_screenshot` command only exists with the `dev-screenshot`
  // Cargo feature, so this whole block is stripped from production by Vite.
  useEffect(() => {
    if (!import.meta.env.DEV) return;

    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.shiftKey && e.code === "KeyP")) return;
      e.preventDefault();
      invoke("dev_screenshot").catch((err) =>
        console.error("dev_screenshot failed", err),
      );
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <UpdateProvider>
      <Toast.Provider placement="top end" maxVisibleToasts={5} />
      {/* Las pantallas pueden pintar su portada detrás de las dos barras. */}
      <div className="relative isolate flex min-h-0 flex-1 flex-col overflow-hidden">
        <TopBar />
        <div className="flex min-h-0 min-w-0 flex-1">
          <Outlet />
        </div>
        <LaunchBar />
      </div>
      <Intro />
      <CodeModal />
      <DeviceCodeModal />
      <FirstTimeModal />
    </UpdateProvider>
  );
}
