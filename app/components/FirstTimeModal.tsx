import { useEffect, useState } from "react";
import { Button, Link, Modal, useOverlayState } from "@heroui/react";

export default function FirstTimeModal() {
  const [isFirstTime, setFirstTime] = useState(false);
  const modalState = useOverlayState({ defaultOpen: true });

  useEffect(() => {
    if (!localStorage.getItem("firstTime")) setFirstTime(true);
    localStorage.setItem("firstTime", "yes");
  }, []);

  if (!isFirstTime) return null;

  return (
    <Modal.Backdrop
      isOpen={modalState.isOpen}
      onOpenChange={modalState.setOpen}
    >
      <Modal.Container size="cover" className="ml-18 h-max lg:max-w-4xl">
        <Modal.Dialog className="flex-row">
          <Modal.Header className="p-0!">
            <img src="/images/mascot/crys/zzz.png" width="250" height="250" />
          </Modal.Header>
          <Modal.Body className="pb-0! flex flex-col">
            <Modal.Heading className="mb-2 text-foreground text-2xl font-semibold">
              ¡Crys te da la bienvenida!
            </Modal.Heading>
            <div className="space-y-1">
              <p className="text-base text-foreground">
                Crysis Client te dará acceso a nuestros eventos con facilidad.
              </p>
              <p>
                - Inicia sesión con Microsoft o tu cuenta Crysis y comienza a
                jugar.
              </p>
              <p>- Cambia tu skin desde la app.</p>
            </div>
            <div className="flex-1 py-3 space-y-2 flex flex-col justify-end">
              <p className="text-xs">
                Al usar Crysis Client acepta nuestra{" "}
                <Link
                  href="http://crysistudio.xyz/client/policies"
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
