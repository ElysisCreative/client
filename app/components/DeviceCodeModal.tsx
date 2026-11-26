import { t } from "~/i18n";
import { useEffect } from "react";
import { Button, Link, Modal, toast, useOverlayState } from "@heroui/react";
import { QRCodeSVG } from "qrcode.react";
import { CopyIcon } from "lucide-react";
import { useAuthStore } from "~/stores/authStore";

export default function DeviceCodeModal() {
  const deviceCodeData = useAuthStore((state) => state.deviceCodeData);
  const cancelDeviceCode = useAuthStore((state) => state.cancelDeviceCode);
  const modalState = useOverlayState();

  useEffect(() => {
    if (deviceCodeData) {
      modalState.open();
      navigator.clipboard.writeText(deviceCodeData.user_code).catch(() => {
        // Ignore clipboard errors
      });
    } else modalState.close();
  }, [deviceCodeData]);

  const copy = () =>
    navigator.clipboard
      .writeText(deviceCodeData?.user_code ?? "")
      .then(() => toast(t("Código copiado")))
      .catch(() => {
        // Ignore clipboard errors
      });

  return (
    <Modal.Backdrop
      isOpen={modalState.isOpen}
      onOpenChange={(isOpen) => {
        if (!isOpen) cancelDeviceCode();
        modalState.setOpen(isOpen);
      }}
    >
      <Modal.Container size="lg">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("Entrar con un código")}</Modal.Heading>
          </Modal.Header>
          {deviceCodeData ? (
            <Modal.Body className="flex items-stretch gap-6">
              <div className="flex min-w-0 flex-1 flex-col">
                <p>
                  {t("Escanea el QR o abre")}{" "}
                  <Link
                    href={deviceCodeData.verification_uri}
                    className="inline break-words"
                  >
                    {deviceCodeData.verification_uri.replace(/^https?:\/\/(www\.)?/, "")}
                  </Link>{" "}
                  {t(
                    "en cualquier dispositivo, inicia sesión con Microsoft e ingresa este código:",
                  )}
                </p>
                <button
                  type="button"
                  aria-label={t("Copiar el código {code}", { code: deviceCodeData.user_code })}
                  onClick={() => void copy()}
                  className="focus-inset mt-5 flex cursor-pointer items-center justify-between gap-3 bg-default px-4 py-4 text-foreground transition-colors hover:bg-segment"
                >
                  <span className="font-mono text-2xl tracking-[.15em]">
                    {deviceCodeData.user_code}
                  </span>
                  <CopyIcon className="size-4 text-muted" />
                </button>
                <p className="mt-2 text-xs">
                  {t("Ya está copiado. Esta ventana se cierra sola cuando entres.")}
                </p>
              </div>
              <QRCodeSVG
                value={deviceCodeData.verification_uri}
                className="size-44 shrink-0 bg-white p-3"
              />
            </Modal.Body>
          ) : null}
          <Modal.Footer>
            <Button slot="close" variant="ghost">
              {t("Cancelar")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
