import { useSyncExternalStore } from "react";

/** Preferencias de interfaz de este equipo (no viajan con la cuenta). */
const DEFAULTS = {
  /** La intro de la marca al abrir el client. */
  intro: true,
  introSound: true,
  /** Quita la intro y los movimientos de la interfaz. */
  reduceMotion: false,
  /** La barra de título del sistema en lugar de la propia (útil en Linux). */
  nativeFrame: false,
};

export type Preference = keyof typeof DEFAULTS;

const storageKey = (name: Preference) => `preference:${name}`;

export function getPreference(name: Preference): boolean {
  try {
    const value = localStorage.getItem(storageKey(name));
    return value === null ? DEFAULTS[name] : value === "1";
  } catch {
    return DEFAULTS[name];
  }
}

export function setPreference(name: Preference, value: boolean) {
  try {
    localStorage.setItem(storageKey(name), value ? "1" : "0");
  } catch {
    // Sin almacenamiento: vale solo para esta sesión.
  }
  notifyPreferences();
}

/** Para el script de `root.tsx`, que corre antes de pintar. */
export const REDUCE_MOTION_KEY = storageKey("reduceMotion");

const listeners = new Set<() => void>();

/** Avisa a quien use `useNativeFrame` que la preferencia cambió. */
export function notifyPreferences() {
  listeners.forEach((listener) => listener());
}

/** «Marco del sistema», al día cuando se cambia desde Ajustes. */
export function useNativeFrame() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => getPreference("nativeFrame"),
    () => false,
  );
}
