import { t } from "~/i18n";
import { useNavigate } from "react-router";
import { Button } from "@heroui/react";
import { EmptyState } from "~/components/brand";

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <main className="screen-in flex flex-1">
      <EmptyState
        error
        title={t("Aquí no hay nada")}
        action={
          <Button onPress={() => navigate("/")}>{t("Volver al inicio")}</Button>
        }
      >
        {t("La pantalla que buscas no existe.")}
      </EmptyState>
    </main>
  );
}
