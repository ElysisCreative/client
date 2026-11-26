import { t } from "~/i18n";
import { useEffect, useState } from "react";
import {
  Button,
  Input,
  Label,
  Modal,
  TextField,
  toast,
  type UseOverlayStateReturn,
} from "@heroui/react";
import { TriangleAlertIcon } from "lucide-react";
import { useElysisSessionStore } from "~/stores/elysisSessionStore";

// Editor del nombre en juego de la cuenta offline ligada a Elysis.
// Editable solo si la cuenta no es premium.
export default function ElysisNameModal({
  session,
  state,
}: {
  session: ElysisSession;
  state: UseOverlayStateReturn;
}) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  const currentName = session.minecraft?.name || session.username;
  const name = value.trim();

  const save = async () => {
    if (name.length < 3 || name === currentName) return;
    setSaving(true);
    try {
      await useElysisSessionStore.getState().setMinecraftName(name);
      state.close();
    } catch (e) {
      toast.danger(t("No se pudo actualizar el nombre"), {
        description: String(e),
      });
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    setValue(currentName);
  }, [currentName, state.isOpen]);

  return (
    <Modal.Backdrop isOpen={state.isOpen} onOpenChange={state.setOpen}>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("Nombre en el juego")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <TextField
              minLength={3}
              maxLength={16}
              value={value}
              onChange={setValue}
              isDisabled={saving}
            >
              <Label>{t("Nombre")}</Label>
              <Input
                className="w-full"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") void save();
                }}
              />
            </TextField>
            <p className="mt-4 flex items-start gap-2 text-warning">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {t(
                "Cambiar tu nombre genera una identidad distinta en el servidor y puede dejarte fuera de la whitelist de algunos eventos.",
              )}
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="ghost" isDisabled={saving}>
              {t("Cancelar")}
            </Button>
            <Button
              isPending={saving}
              isDisabled={name.length < 3 || name === currentName}
              onPress={() => void save()}
            >
              {t("Guardar nombre")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
