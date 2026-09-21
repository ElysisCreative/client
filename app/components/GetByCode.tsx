import { useNavigate } from "react-router";
import { useInstanceStore, getRemote } from "~/stores/instanceStore";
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

export default function GetByCode() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [isLaunchRequest, setIsLaunchRequest] = useState(false);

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

  const handleCode = async (value: string) => {
    if (!value) return;
    setCode("");

    if (isLaunchRequest) {
      resolveInstanceCode(value);
      setIsLaunchRequest(false);
      return;
    }

    const instance = (await getRemote({ code: value }))[0];
    if (!instance) {
      toast.danger("Código incorrecto", {
        description: "El código no coincidio con ninguna instancia existente",
      });
      return;
    }
    sessionStorage.setItem(instance.id, value);
    navigate(`instance/${instance.id}`);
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
                            handleCode(code);
                            renderProps.close();
                          }
                        }}
                        className="tracking-widest"
                      />
                    </TextField>
                    <Button slot="close" onPress={() => handleCode(code)}>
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
