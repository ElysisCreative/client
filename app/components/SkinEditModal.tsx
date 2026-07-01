import {
  useSkinStore,
  type ArmStyle,
  type SavedSkin,
} from "~/stores/skinStore";
import {
  Button,
  Label,
  Modal,
  Radio,
  RadioGroup,
  useOverlayState,
} from "@heroui/react";
import { EditIcon } from "lucide-react";
import SkinViewer from "./SkinViewer";
import { useEffect, useState } from "react";

export default function SkinEditModal({ skin }: { skin: SavedSkin }) {
  const [armStyle, setArmStyle] = useState<ArmStyle>("slim");
  const modalState = useOverlayState();

  const handleSave = () => {
    useSkinStore.getState().update(skin.id, { armStyle: armStyle });
  };

  useEffect(() => {
    setArmStyle(skin.armStyle);
  }, [skin, modalState.isOpen]);

  useEffect(() => {
    if (skin.newest) modalState.open();
  }, [skin.newest]);

  return (
    <>
      <Modal isOpen={modalState.isOpen} onOpenChange={modalState.setOpen}>
        <Button variant="secondary" size="sm" className="flex-1">
          <EditIcon />
          Editar
        </Button>
        <Modal.Backdrop>
          <Modal.Container size="cover" className="max-w-170 max-h-150">
            <Modal.Dialog>
              <Modal.CloseTrigger />
              <Modal.Header>
                <Modal.Heading className="font-semibold">
                  Editar skin
                </Modal.Heading>
              </Modal.Header>
              <Modal.Body className="flex gap-4">
                <div className="w-60 h-full">
                  <SkinViewer
                    dataUrl={skin.dataUrl}
                    armStyle={armStyle}
                    className="size-full"
                  />
                </div>
                <div className="flex flex-col justify-between">
                  <div className="space-y-3 overflow-hidden">
                    <RadioGroup
                      defaultValue="premium"
                      name="plan"
                      value={armStyle}
                      onChange={(key) => setArmStyle(key as ArmStyle)}
                    >
                      <Label>Tipo de brazos</Label>
                      <Radio value="wide">
                        <Radio.Content>
                          <Radio.Control>
                            <Radio.Indicator />
                          </Radio.Control>
                          Classic
                        </Radio.Content>
                      </Radio>
                      <Radio value="slim">
                        <Radio.Content>
                          <Radio.Control>
                            <Radio.Indicator />
                          </Radio.Control>
                          Slim
                        </Radio.Content>
                      </Radio>
                    </RadioGroup>
                    <div className="opacity-40">
                      <Label>Capa</Label>
                      <div className="mt-3 flex gap-3 overflow-hidden">
                        {Array.from([1, 2, 3]).map(() => (
                          <div className="w-20 h-auto aspect-7/10 bg-surface rounded" />
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end items-end gap-2">
                    <Button slot="close" variant="tertiary" size="sm">
                      Cerrar
                    </Button>
                    <Button slot="close" size="sm" onPress={handleSave}>
                      Guardar
                    </Button>
                  </div>
                </div>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </>
  );
}
