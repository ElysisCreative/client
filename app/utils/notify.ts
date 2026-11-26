import { toast } from "@heroui/react";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";

/**
 * Avisa que algo terminó. Con la ventana enfocada alcanza un aviso dentro del
 * client; si el usuario está en otra cosa, una notificación del sistema.
 */
export async function notifyDone(title: string, body: string) {
  if (document.hasFocus()) {
    toast.success(title, { description: body });
    return;
  }
  try {
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (granted) sendNotification({ title, body });
    else toast.success(title, { description: body });
  } catch (err) {
    // Sin servicio de notificaciones (algunos escritorios Linux): queda el aviso.
    console.warn("notification failed", err);
    toast.success(title, { description: body });
  }
}
