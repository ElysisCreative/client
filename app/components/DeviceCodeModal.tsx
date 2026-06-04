import { useEffect } from "react";
import { useAuthStore } from "~/stores/authStore";
import { Button, Link, Modal, useOverlayState } from "@heroui/react";

export default function DeviceCodeModal() {
  const deviceCodeData = useAuthStore((state) => state.deviceCodeData);
  const modalState = useOverlayState();

  useEffect(() => {
    if (deviceCodeData) modalState.open();
    else modalState.close();
  }, [deviceCodeData]);

  return (
    <Modal.Backdrop
      isOpen={modalState.isOpen}
      onOpenChange={modalState.setOpen}
    >
      <Modal.Container>
        <Modal.Dialog className="">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Iniciar sesión Microsoft</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <p>
              Para iniciar sesión, abra la página{" "}
              <Link href={deviceCodeData?.verification_uri}>
                {deviceCodeData?.verification_uri}
              </Link>{" "}
              e introduzca el código{" "}
              <span className="select-text!">{deviceCodeData?.user_code}</span>{" "}
              para autenticarse.
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary">
              Cancelar
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
