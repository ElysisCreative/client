import { useEffect } from "react";
import { Outlet } from "react-router";
import { Toast } from "@heroui/react";
import { useAuthStore } from "./stores/authStore";
import { useInstanceStore } from "./stores/instanceStore";
import Aside from "./components/Aside";

export default function Layout() {
  useEffect(() => {
    useAuthStore.getState().init();
    useInstanceStore.getState().init();
  }, []);

  return (
    <>
      <Toast.Provider placement="top" maxVisibleToasts={5} />
      <div className="flex-1 flex min-h-0">
        <Aside />
        <Outlet />
      </div>
    </>
  );
}
