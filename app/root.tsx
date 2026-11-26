import {
  isRouteErrorResponse,
  Links,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import { Button } from "@heroui/react";
import type { Route } from "./+types/root";
import { EmptyState } from "./components/brand";
import { PROVIDER_PICKER } from "./data/providers.data";
import { REDUCE_MOTION_KEY } from "./utils/preferences";
import { LOCALE_KEY, t } from "./i18n";
import "./app.css";

export default function App() {
  return (
    <html suppressHydrationWarning lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Elysis Client</title>
        <Links />
        <script>
          {`if (localStorage.getItem("${LOCALE_KEY}") === "en") document.documentElement.lang = "en";`}
        </script>
        {/* Antes de pintar: sin esto la primera pantalla entra animada. */}
        <script>
          {`if (localStorage.getItem("${REDUCE_MOTION_KEY}") === "1") { document.documentElement.setAttribute("data-motion", "lite"); document.documentElement.setAttribute("data-reduce-motion", ""); }`}
        </script>
        <script>
          {PROVIDER_PICKER
            ? `document.documentElement.setAttribute("data-provider", localStorage.getItem("selectedProvider") || "");`
            : ""}
        </script>
      </head>
      <body className="h-full flex flex-col">
        <div className="flex-1 min-h-0 flex flex-col">
          <Outlet />
        </div>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = t("Algo se rompió");
  let details = t("Ocurrió un error inesperado. Reinicia el client para seguir.");
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    title = error.status === 404 ? t("No encontramos esa pantalla") : "Error";
    details = error.statusText || details;
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="flex h-full flex-1 flex-col overflow-y-auto">
      <EmptyState
        error
        title={title}
        action={
          <Button onPress={() => window.location.assign("/")}>
            {t("Volver al inicio")}
          </Button>
        }
      >
        {details}
      </EmptyState>
      {stack ? (
        <pre className="selectable overflow-x-auto p-6 font-mono text-xs text-muted">
          <code>{stack}</code>
        </pre>
      ) : null}
    </main>
  );
}
