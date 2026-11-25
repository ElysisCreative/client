import { useEffect } from "react";
import { Outlet } from "react-router";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { Toast } from "@heroui/react";
import { useInstanceStore } from "./stores/instanceStore";
import { useAuthStore } from "./stores/authStore";
import { useElysisSessionStore } from "./stores/elysisSessionStore";
import { useActivityStore } from "./stores/activityStore";
import ActivityBar from "./components/ActivityBar";
import CodeModal from "./components/CodeModal";
import DeviceCodeModal from "./components/DeviceCodeModal";
import FirstTimeModal from "./components/FirstTimeModal";
import TopBar from "./components/TopBar";
import { UpdateProvider } from "./context/updateContext";
import { initMotion } from "./utils/motion";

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
    void initMotion();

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
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Outlet />
      </div>
      <ActivityBar />
      <CodeModal />
      <DeviceCodeModal />
      <FirstTimeModal />
    </UpdateProvider>
  );
}
