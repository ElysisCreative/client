import { useEffect } from "react";
import { useAuthStore } from "~/stores/authStore";
import { Button, Link, Modal, useOverlayState } from "@heroui/react";
import { QRCodeSVG } from "qrcode.react";

export default function DeviceCodeModal() {
  const deviceCodeData = useAuthStore((state) => state.deviceCodeData);
  const cancelDeviceCode = useAuthStore((state) => state.cancelDeviceCode);
  const modalState = useOverlayState();

  useEffect(() => {
    if (deviceCodeData) modalState.open();
    else modalState.close();
  }, [deviceCodeData]);

  return (
    <Modal.Backdrop
      isOpen={modalState.isOpen}
      onOpenChange={(isOpen) => {
        if (!isOpen) cancelDeviceCode();
        modalState.setOpen(isOpen);
      }}
    >
      <Modal.Container size="cover" className="ml-18">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Iniciar sesión con device code</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="grid grid-cols-2">
            {deviceCodeData ? (
              <>
                <div>
                  <p className="text-base">
                    Para iniciar sesión, abra la siguiente página en un
                    navegador donde pueda iniciar con su cuenta de Microsoft, e
                    introduzca el código para autenticarse.
                  </p>
                  <Link
                    href={deviceCodeData.verification_uri}
                    className="my-2 text-base"
                  >
                    {deviceCodeData.verification_uri}
                  </Link>
                  <p className="select-text! text-xl font-mono tracking-wider text-center font-bold">
                    {deviceCodeData.user_code}
                  </p>
                </div>
                <div className="">
                  <QRCodeSVG
                    value={deviceCodeData.verification_uri}
                    className="w-auto h-full mx-auto p-4 bg-white rounded-lg"
                  />
                </div>
              </>
            ) : (
              <p className="text-center">
                No se han encontrado datos de autenticación
              </p>
            )}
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
