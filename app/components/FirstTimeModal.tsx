import { useEffect, useState } from "react";
import { Button, Link, Modal, useOverlayState } from "@heroui/react";
import { useAuthStore } from "~/stores/authStore";
import { useElysisSessionStore } from "~/stores/elysisSessionStore";
import Isotipo from "./icons/Isotipo";
import MicrosoftIcon from "./icons/MicrosoftIcon";

export default function FirstTimeModal() {
  const [isFirstTime, setFirstTime] = useState(false);
  const modalState = useOverlayState({ defaultOpen: true });

  useEffect(() => {
    if (!localStorage.getItem("first-time-welcome-message")) setFirstTime(true);
    localStorage.setItem("first-time-welcome-message", "yes");
  }, []);

  if (!isFirstTime) return null;

  return (
    <Modal.Backdrop
      isOpen={modalState.isOpen}
      onOpenChange={modalState.setOpen}
    >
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
            <Modal.Heading className="text-2xl leading-tight text-balance">
              Te damos la bienvenida a Elysis Client
            </Modal.Heading>
            <p className="mt-3 text-pretty">
              Desde acá instalás y jugás los eventos de Elysis Creative, sin
              buscar enlaces ni configurar nada a mano. Elegí con qué cuenta vas
              a jugar:
            </p>
            <div className="mt-5 flex flex-col gap-1.5">
              <Button
                fullWidth
                className="button--marca h-12 justify-start px-5"
                onPress={() => {
                  modalState.close();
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
                  modalState.close();
                  void useElysisSessionStore.getState().login();
                }}
              >
                <Isotipo />
                Cuenta Elysis
              </Button>
              <Button slot="close" variant="ghost" fullWidth>
                Ahora no, quiero mirar
              </Button>
            </div>
            <p className="mt-5 pr-6 text-xs">
              Al usar Elysis Client aceptás nuestra{" "}
              <Link
                href="https://elysiscreative.com/client/policies"
                className="inline text-xs"
              >
                política de privacidad y recolección de datos
                <Link.Icon />
              </Link>
            </p>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
