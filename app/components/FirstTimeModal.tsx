import { t } from "~/i18n";
import { useEffect, useState } from "react";
import { Button, Link, Modal, useOverlayState } from "@heroui/react";
import { useAuthStore } from "~/stores/authStore";
import { useElysisSessionStore } from "~/stores/elysisSessionStore";
import Isotipo from "./icons/Isotipo";
import MicrosoftIcon from "./icons/MicrosoftIcon";
import LanguagePicker from "./LanguagePicker";

const SEEN_KEY = "first-time-welcome-message";

export default function FirstTimeModal() {
  const [isFirstTime, setFirstTime] = useState(false);
  const modalState = useOverlayState({ defaultOpen: true });

  useEffect(() => {
    if (!localStorage.getItem(SEEN_KEY)) setFirstTime(true);
  }, []);

  if (!isFirstTime) return null;

  // Se marca como vista al cerrarla: elegir idioma recarga y debe volver a salir.
  const handleOpenChange = (open: boolean) => {
    if (!open) localStorage.setItem(SEEN_KEY, "yes");
    modalState.setOpen(open);
  };

  return (
    <Modal.Backdrop isOpen={modalState.isOpen} onOpenChange={handleOpenChange}>
      <Modal.Container size="lg" className="sm:max-w-3xl">
        <Modal.Dialog className="max-w-none flex-row overflow-hidden p-0">
          <div className="franjas flex w-72 shrink-0 items-center justify-center bg-surface">
            <img
              src="/images/mascot/crys/saludo.webp"
              alt=""
              className="w-full object-contain p-5"
            />
          </div>
          <Modal.Body className="m-0 flex flex-col p-8">
            <LanguagePicker className="mb-5 self-end" />
            <Modal.Heading className="text-2xl leading-tight text-balance">
              {t("Te damos la bienvenida a Elysis Client")}
            </Modal.Heading>
            <p className="mt-3 text-pretty">
              {t(
                "Desde aquí instalas y juegas los eventos de Elysis Creative, sin buscar enlaces ni configurar nada a mano. Elige con qué cuenta vas a jugar:",
              )}
            </p>
            <div className="mt-5 flex flex-col gap-1.5">
              <Button
                fullWidth
                className="button--marca h-12 justify-start px-5"
                onPress={() => {
                  handleOpenChange(false);
                  void useAuthStore.getState().login("msa");
                }}
              >
                <MicrosoftIcon />
                Microsoft
              </Button>
              <Button
                variant="secondary"
                fullWidth
                className="button--marca h-12 justify-start px-5"
                onPress={() => {
                  handleOpenChange(false);
                  void useElysisSessionStore.getState().login();
                }}
              >
                <Isotipo />
                {t("Cuenta Elysis")}
              </Button>
              <Button slot="close" variant="ghost" fullWidth>
                {t("Ahora no, quiero mirar")}
              </Button>
            </div>
            <p className="mt-5 pr-6 text-xs">
              {t("Al usar Elysis Client aceptas nuestra")}{" "}
              <Link
                href="https://elysiscreative.com/client/policies"
                className="inline text-xs"
              >
                {t("política de privacidad y recolección de datos")}
                <Link.Icon />
              </Link>
            </p>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
