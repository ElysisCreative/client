import { useEffect } from "react";
import { Outlet } from "react-router";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { Toast } from "@heroui/react";
import { useInstanceStore } from "./stores/instanceStore";
import { useAuthStore } from "./stores/authStore";
import Aside from "./components/Aside";
import DeviceCodeModal from "./components/DeviceCodeModal";
import FirstTimeModal from "./components/FirstTimeModal";
import { UpdateProvider } from "./context/updateContext";
import { UpdateNotification } from "./components/UpdateNotification";

export default function Layout() {
  const provider = useInstanceStore((state) => state.provider);

  const preventContextMenu = async (e: PointerEvent) => {
    if (location.origin === "file://") e.preventDefault();
  };

  useEffect(() => {
    getCurrentWindow().show();

    useAuthStore.getState().init();

    window.addEventListener("contextmenu", preventContextMenu);
    return () => {
      window.removeEventListener("contextmenu", preventContextMenu);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-provider", provider);
  }, [provider]);

  return (
    <UpdateProvider>
      <Toast.Provider placement="top" maxVisibleToasts={5} />
      <div className="flex-1 flex min-h-0">
        <Aside />
        <Outlet />
      </div>
      <DeviceCodeModal />
      <FirstTimeModal />
      <UpdateNotification />
    </UpdateProvider>
  );
}
