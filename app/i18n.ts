// Idiomas del client. El texto en español es la clave: `t("Jugar")`.
// Si falta una traducción se muestra el español, nunca un hueco.
// Cambiar de idioma recarga la ventana, así nada queda a medio traducir.
import { EN } from "./i18n.en";

export type Locale = "es" | "en";

export const LOCALES: { id: Locale; name: string }[] = [
  { id: "es", name: "Español" },
  { id: "en", name: "English" },
];

/** Para el script de `root.tsx`, que corre antes de pintar. */
export const LOCALE_KEY = "locale";

function readLocale(): Locale {
  try {
    return localStorage.getItem(LOCALE_KEY) === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

export const locale: Locale =
  typeof window === "undefined" ? "es" : readLocale();

/** Para `toLocaleDateString` y compañía. */
export const dateLocale = locale === "en" ? "en" : "es";

/** Traduce un texto. `{name}` se reemplaza por `vars.name`. */
export function t(text: string, vars?: Record<string, string | number>) {
  const translated = (locale === "en" && EN[text]) || text;
  return vars
    ? translated.replace(/\{(\w+)\}/g, (match, key: string) =>
        key in vars ? String(vars[key]) : match,
      )
    : translated;
}

/** Elige `one` u `other` según `count` (en ambos idiomas alcanza). */
export const plural = (count: number, one: string, other: string) =>
  t(count === 1 ? one : other, { count });

export function setLocale(next: Locale) {
  if (next === locale) return;
  try {
    localStorage.setItem(LOCALE_KEY, next);
  } catch {
    return;
  }
  window.location.reload();
}
