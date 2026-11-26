import { t } from "~/i18n";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button, Input, Label, Modal, TextField, toast } from "@heroui/react";
import { useInstanceStore, resolveCode } from "~/stores/instanceStore";
import { resolveInstanceCode } from "~/utils/instanceCodeRequest";
import { useLaunchTarget } from "~/stores/launchTargetStore";
import { bridgeErrorMessage } from "~/utils/hostmylauncher";

/**
 * Código de acceso a una instancia. Se abre con dos eventos: `open-instance-code`
 * (agregar una instancia oculta: se suma al carrusel de Inicio y queda elegida) y `request-instance-code` (una instalación en
 * curso lo necesita para seguir).
 */
export default function CodeModal() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [isLaunchRequest, setIsLaunchRequest] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const openWith = (launchRequest: boolean) => () => {
      setCode("");
      setIsLaunchRequest(launchRequest);
      setIsOpen(true);
    };
    const openForLaunch = openWith(true);
    const openForCode = openWith(false);
    window.addEventListener("request-instance-code", openForLaunch);
    window.addEventListener("open-instance-code", openForCode);
    return () => {
      window.removeEventListener("request-instance-code", openForLaunch);
      window.removeEventListener("open-instance-code", openForCode);
    };
  }, []);

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open && isLaunchRequest) {
      resolveInstanceCode(null);
      setIsLaunchRequest(false);
    }
  };

  const submit = async () => {
    const value = code.trim();
    if (!value || checking) return;

    if (isLaunchRequest) {
      resolveInstanceCode(value);
      setIsLaunchRequest(false);
      setIsOpen(false);
      return;
    }

    setChecking(true);
    try {
      // resolveCode also saves the code for this instance's installs.
      const instance = await resolveCode(value);
      if (!instance) {
        toast.danger(t("Código incorrecto"), {
          description: t("El código no coincide con ninguna instancia."),
        });
        return;
      }
      // Se suma al carrusel de Inicio y queda elegida (también para JUGAR).
      useInstanceStore.getState().addRemote(instance);
      useLaunchTarget.getState().select(instance.id);
      setIsOpen(false);
      navigate("/");
      // Si Inicio ya estaba abierto con un filtro, la instancia quedaría oculta.
      window.dispatchEvent(new CustomEvent("show-instance", { detail: instance.id }));
    } catch (err) {
      console.error(err);
      toast.danger(t("No se pudo comprobar el código"), {
        description: bridgeErrorMessage(err),
      });
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={handleOpenChange}>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("Código de acceso")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <p>
              {isLaunchRequest
                ? t("Esta instancia es privada. Ingresa el código para instalarla.")
                : t("Ingresa el código que te pasaron para ver una instancia privada.")}
            </p>
            <TextField className="mt-4" value={code} onChange={setCode}>
              <Label className="sr-only">{t("Código")}</Label>
              <Input
                type="password"
                placeholder="••••••••"
                autoFocus
                className="h-12 w-full text-center text-lg tracking-[.3em]"
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submit();
                }}
              />
            </TextField>
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="ghost">
              {t("Cancelar")}
            </Button>
            <Button
              isPending={checking}
              isDisabled={!code.trim()}
              onPress={() => void submit()}
            >
              {t("Continuar")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
