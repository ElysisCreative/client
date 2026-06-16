import { useState, useMemo, useCallback, useEffect } from "react";
import { useAuthStore } from "~/stores/authStore";
import {
  Button,
  TextField,
  Label,
  useOverlayState,
  Drawer,
  Avatar,
  Description,
  Popover,
  InputGroup,
  IconChevronDown,
  Tooltip,
} from "@heroui/react";
import {
  ArrowRightIcon,
  LogInIcon,
  PlusCircleIcon,
  Trash2Icon,
  UserRoundIcon,
} from "lucide-react";
import MicrosoftIcon from "./icons/MicrosoftIcon";
import SettingsModal from "./SettingsModal";

export default function MainMenu() {
  const selectedUUID = useAuthStore((state) => state.selected);
  const selectedAcc = useMemo(() => {
    return useAuthStore.getState().getSelected();
  }, [selectedUUID]);
  const accountList = [...useAuthStore((state) => state.accounts).values()];

  const selectPopoverState = useOverlayState();
  const loginPopoverState = useOverlayState();
  const [offlineUsername, setOfflineUsername] = useState("");

  const getUserType = (type: string) => {
    switch (type) {
      case "microsoft":
        return "Microsoft";
      case "offline":
        return "Offline";
      default:
        return "";
    }
  };

  const handleLogin = async (type: "msa" | "msa_devicecode") => {
    useAuthStore.getState().login(type);
    loginPopoverState.close();
  };

  const handleLoginOffline = () => {
    useAuthStore.getState().login("offline", offlineUsername);
    setOfflineUsername("");
    loginPopoverState.close();
  };

  const handleLogout = (uuid: string) => {
    useAuthStore.getState().logout(uuid);
  };

  return (
    <Drawer>
      <Tooltip delay={0}>
        <Button
          variant={selectedAcc ? "ghost" : "tertiary"}
          size="lg"
          isIconOnly
          className="ring-2 ring-accent hover:ring-surface-tertiary"
        >
          {selectedAcc ? (
            <Avatar size="sm">
              <Avatar.Image
                src={
                  selectedAcc.minecraft.profile?.avatar
                    ? `data:image/png;base64,${selectedAcc.minecraft.profile.avatar}`
                    : undefined
                }
              />
              <Avatar.Fallback>
                {selectedAcc.minecraft.name.slice(0, 2)}
              </Avatar.Fallback>
            </Avatar>
          ) : (
            <UserRoundIcon className="size-5" />
          )}
        </Button>
        <Tooltip.Content placement="right" offset={8} className="bg-default">
          <p className="text-sm">Cuenta y configuración</p>
        </Tooltip.Content>
      </Tooltip>
      <Drawer.Backdrop className="z-49">
        <Drawer.Content placement="left" className="ml-18">
          <Drawer.Dialog>
            <Drawer.Header>
              <Drawer.Heading>Crysis Client</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="flex flex-col gap-y-3">
              {selectedAcc && (
                <Popover
                  isOpen={selectPopoverState.isOpen}
                  onOpenChange={selectPopoverState.setOpen}
                >
                  <Button
                    fullWidth
                    className="group h-auto py-2 pl-3 pr-2.5 justify-between bg-field rounded-field data-[pressed=true]:transform-none"
                  >
                    <div className="flex items-center gap-2">
                      <Avatar size="sm">
                        <Avatar.Image
                          src={
                            selectedAcc.minecraft.profile?.avatar
                              ? `data:image/png;base64,${selectedAcc.minecraft.profile.avatar}`
                              : undefined
                          }
                        />
                        <Avatar.Fallback>
                          {selectedAcc.minecraft.name.slice(0, 2)}
                        </Avatar.Fallback>
                      </Avatar>
                      <div className="flex flex-col items-start">
                        <Label>{selectedAcc.minecraft.name}</Label>
                        <Description>
                          {getUserType(selectedAcc.type)}
                        </Description>
                      </div>
                    </div>
                    <IconChevronDown className="text-muted group-data-[pressed=true]:rotate-180 transition-transform duratin-100" />
                  </Button>
                  <Popover.Content>
                    <Popover.Dialog className="w-83.5 p-1.5">
                      <ul>
                        {accountList.map((acc, i) => (
                          <li
                            key={i}
                            className="button button--ghost w-full h-auto py-0.75 px-1.5 justify-between gap-1 rounded-field"
                          >
                            <Button
                              key={acc.minecraft.uuid}
                              fullWidth
                              className="flex-1 h-auto p-0 justify-start bg-transparent"
                              onPress={() => {
                                useAuthStore
                                  .getState()
                                  .select(acc.minecraft.uuid);
                                selectPopoverState.close();
                              }}
                            >
                              <Avatar size="sm">
                                <Avatar.Image
                                  src={
                                    acc.minecraft.profile?.avatar
                                      ? `data:image/png;base64,${acc.minecraft.profile.avatar}`
                                      : undefined
                                  }
                                />
                                <Avatar.Fallback>
                                  {acc.minecraft.name.slice(0, 2)}
                                </Avatar.Fallback>
                              </Avatar>
                              <div className="flex flex-col items-start">
                                <Label>{acc.minecraft.name}</Label>
                                <Description>
                                  {acc.minecraft.uuid ===
                                  selectedAcc.minecraft.uuid
                                    ? "Seleccionada"
                                    : getUserType(acc.type)}
                                </Description>
                              </div>
                            </Button>
                            <Button
                              variant="tertiary"
                              isIconOnly
                              className="text-muted hover:text-danger-soft-foreground"
                              onPress={() => handleLogout(acc.minecraft.uuid)}
                            >
                              <Trash2Icon className="size-4" />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </Popover.Dialog>
                  </Popover.Content>
                </Popover>
              )}
              <Popover
                isOpen={loginPopoverState.isOpen}
                onOpenChange={loginPopoverState.setOpen}
              >
                <Button variant={selectedUUID ? "ghost" : "primary"} fullWidth>
                  {selectedUUID ? (
                    <>
                      <PlusCircleIcon />
                      Agregar cuenta
                    </>
                  ) : (
                    <>
                      <LogInIcon />
                      Iniciar sesión
                    </>
                  )}
                </Button>
                <Popover.Content>
                  <Popover.Dialog>
                    <Popover.Heading>Tipo de cuenta:</Popover.Heading>
                    <div className="mt-2 space-y-2">
                      <Button
                        variant="tertiary"
                        fullWidth
                        onPress={() => handleLogin("msa")}
                      >
                        <MicrosoftIcon />
                        Microsoft
                      </Button>
                      <Button
                        variant="tertiary"
                        fullWidth
                        onPress={() => handleLogin("msa_devicecode")}
                      >
                        <MicrosoftIcon />
                        Microsoft (Device Code)
                      </Button>
                      <TextField
                        minLength={3}
                        maxLength={16}
                        value={offlineUsername}
                        onChange={setOfflineUsername}
                      >
                        <InputGroup variant="secondary">
                          <InputGroup.Prefix className="pr-1">
                            <Label>Offline:</Label>
                          </InputGroup.Prefix>
                          <InputGroup.Input
                            placeholder="Nombre"
                            className="w-full"
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleLoginOffline();
                            }}
                          />
                          <InputGroup.Suffix className="px-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              isIconOnly
                              aria-label="Iniciar offline"
                              onPress={handleLoginOffline}
                            >
                              <ArrowRightIcon />
                            </Button>
                          </InputGroup.Suffix>
                        </InputGroup>
                      </TextField>
                    </div>
                  </Popover.Dialog>
                </Popover.Content>
              </Popover>
              <div className="mt-auto pt-4">
                <SettingsModal />
              </div>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
