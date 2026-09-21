import { useEffect, useState } from "react";
import { Button, Link, Modal, useOverlayState } from "@heroui/react";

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
      <Modal.Container size="cover" className="ml-18 h-max lg:max-w-4xl">
        <Modal.Dialog className="flex-row">
          <Modal.Header className="px-0! justify-center">
            <img
              src="/images/mascot/crys/saludo.png"
              className="w-60 h-60 object-contain"
            />
          </Modal.Header>
          <Modal.Body className="pb-0! flex flex-col">
            <Modal.Heading className="mb-2 text-foreground text-2xl font-semibold text-pretty">
              ¡Elysis te da la bienvenida a Elysis Client!
            </Modal.Heading>
            <div className="space-y-1">
              <p className="text-base text-foreground">
                Este te dará acceso a nuestras instancias y eventos con
                facilidad.
              </p>
              <p>
                  - Inicia sesión con Microsoft o tu cuenta Elysis y comienza a
                jugar.
              </p>
              <p>- Cambia tu skin desde el propio launcher.</p>
            </div>
            <div className="flex-1 py-3 space-y-2 flex flex-col justify-end">
              <p className="text-xs">
                Al usar Elysis Client aceptas nuestra{" "}
                <Link
                  href="https://elysiscreative.com/client/policies"
                  className="inline text-xs"
                >
                  política de privacidad y recolección de datos
                  <Link.Icon />
                </Link>
              </p>
              <Button slot="close" fullWidth>
                Aceptar
              </Button>
            </div>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
