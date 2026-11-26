import { t } from "~/i18n";
import type { ReactNode } from "react";
import { AlertDialog, Button, type UseOverlayStateReturn } from "@heroui/react";

/** Confirmación de una acción que no se puede deshacer. */
export default function ConfirmDialog({
  state,
  title,
  children,
  confirm = t("Eliminar"),
  onConfirm,
}: {
  state: UseOverlayStateReturn;
  title: string;
  children: ReactNode;
  confirm?: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog.Backdrop isOpen={state.isOpen} onOpenChange={state.setOpen}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-md">
          <AlertDialog.Header>
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>{children}</AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="ghost">
              {t("Cancelar")}
            </Button>
            <Button
              variant="danger"
              onPress={() => {
                state.close();
                onConfirm();
              }}
            >
              {confirm}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
