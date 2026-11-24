import { useNavigate } from "react-router";
import { useInstanceStore, resolveCode } from "~/stores/instanceStore";
import {
  Button,
  Input,
  Label,
  Modal,
  TextField,
  toast,
  Tooltip,
} from "@heroui/react";
import { ArrowRightIcon, PlusCircleIcon } from "lucide-react";
import { useState } from "react";
import { useEffect } from "react";
import { resolveInstanceCode } from "~/utils/instanceCodeRequest";
import { bridgeErrorMessage } from "~/utils/hostmylauncher";

export default function GetByCode() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [isLaunchRequest, setIsLaunchRequest] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const openForLaunch = () => {
      setCode("");
      setIsLaunchRequest(true);
      setIsOpen(true);
    };
    const openForCode = () => {
      setCode("");
      setIsLaunchRequest(false);
      setIsOpen(true);
    };
    window.addEventListener("request-instance-code", openForLaunch);
    window.addEventListener("open-instance-code", openForCode);
    return () => {
      window.removeEventListener("request-instance-code", openForLaunch);
      window.removeEventListener("open-instance-code", openForCode);
    };
  }, []);

  /** Returns whether the modal can close (the code was accepted or handed over). */
  const handleCode = async (value: string): Promise<boolean> => {
    if (!value || checking) return false;

    if (isLaunchRequest) {
      setCode("");
      resolveInstanceCode(value);
      setIsLaunchRequest(false);
      return true;
    }

    setChecking(true);
    try {
      // resolveCode also saves the code for this instance's installs.
      const instance = await resolveCode(value);
      if (!instance) {
        toast.danger("Código incorrecto", {
          description: "El código no coincidio con ninguna instancia existente",
        });
        return false;
      }
      setCode("");
      useInstanceStore.getState().addRemote(instance);
      navigate(`instance/${instance.id}`);
      return true;
    } catch (err) {
      console.error(err);
      toast.danger("No se pudo comprobar el código", {
        description: bridgeErrorMessage(err),
      });
      return false;
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <Tooltip delay={0}>
        <Button
          variant="ghost"
          size="lg"
          isIconOnly
          onPress={() => {
            setIsLaunchRequest(false);
            setIsOpen(true);
          }}
        >
          <PlusCircleIcon className="size-5" />
        </Button>
        <Tooltip.Content placement="right" offset={8} className="bg-default">
          <p className="text-sm">Colocar código</p>
        </Tooltip.Content>
      </Tooltip>
      <Modal.Backdrop
        isOpen={isOpen}
        onOpenChange={(open) => {
          setIsOpen(open);
          if (!open && isLaunchRequest) {
            resolveInstanceCode(null);
            setIsLaunchRequest(false);
          }
        }}
      >
        <Modal.Container>
          <Modal.Dialog>
            {(renderProps) => (
              <>
                <Modal.CloseTrigger />
                <Modal.Header>
                  <Modal.Heading>Colocar código</Modal.Heading>
                </Modal.Header>
                <Modal.Body>
                  <div className="flex gap-2">
                    <TextField className="flex-1">
                      <Input
                        type="password"
                        placeholder="••••••••"
                        autoFocus
                        value={code}
                        onChange={(e) => setCode(e.currentTarget.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            void handleCode(code).then(
                              (ok) => ok && renderProps.close(),
                            );
                          }
                        }}
                        className="tracking-widest"
                      />
                    </TextField>
                    <Button
                      isPending={checking}
                      onPress={() =>
                        void handleCode(code).then(
                          (ok) => ok && renderProps.close(),
                        )
                      }
                    >
                      Listo
                      <ArrowRightIcon />
                    </Button>
                  </div>
                </Modal.Body>
              </>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
