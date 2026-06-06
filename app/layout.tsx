import { useEffect } from "react";
import { Outlet } from "react-router";
import { Toast } from "@heroui/react";
import { useAuthStore } from "./stores/authStore";
import Aside from "./components/Aside";
import DeviceCodeModal from "./components/DeviceCodeModal";

export default function Layout() {
  const preventContextMenu = async (e: PointerEvent) => {
    if (location.origin === "file://") e.preventDefault();
  };

  useEffect(() => {
    useAuthStore.getState().init();

    window.addEventListener("contextmenu", preventContextMenu);
    return () => {
      window.removeEventListener("contextmenu", preventContextMenu);
    };
  }, []);

  return (
    <>
      <Toast.Provider placement="top" maxVisibleToasts={5} />
      <div className="flex-1 flex min-h-0">
        <Aside />
        <Outlet />
      </div>
      <DeviceCodeModal />
    </>
  );
}
