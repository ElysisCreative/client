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
          const provider = localStorage.getItem("selectedProvider") || "";
          document.documentElement.setAttribute("data-provider", provider);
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
  let title = "Algo se rompió";
  let details = "Ocurrió un error inesperado. Reiniciá el client para seguir.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    title = error.status === 404 ? "No encontramos esa pantalla" : "Error";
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
            Volver al inicio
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
