import { cn } from "@heroui/react";
import { LOCALES, locale, setLocale, t } from "~/i18n";

/** Español / English. Cambiar recarga la ventana en el otro idioma. */
export default function LanguagePicker({ className }: { className?: string }) {
  return (
    <div
      role="radiogroup"
      aria-label={t("Idioma")}
      className={cn("flex h-9 w-fit bg-default p-[3px]", className)}
    >
      {LOCALES.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          role="radio"
          lang={id}
          aria-checked={locale === id}
          onClick={() => setLocale(id)}
          className={cn(
            "focus-inset cursor-pointer px-3 text-sm transition-colors",
            locale === id
              ? "bg-foreground text-background"
              : "text-muted hover:text-foreground",
          )}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
