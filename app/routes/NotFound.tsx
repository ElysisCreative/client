import { useNavigate } from "react-router";
import { Button } from "@heroui/react";
import { EmptyState } from "~/components/brand";

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <main className="flex flex-1">
      <EmptyState
        error
        title="Acá no hay nada"
        action={<Button onPress={() => navigate("/")}>Volver al inicio</Button>}
      >
        La pantalla que buscás no existe.
      </EmptyState>
    </main>
  );
}
