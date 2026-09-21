import { useState, useMemo, useEffect } from "react";
import { Link as LinkTo } from "react-router";
import { useAuthStore } from "~/stores/authStore";
import { useElysisSessionStore } from "~/stores/elysisSessionStore";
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
  toast,
  Modal,
  type UseOverlayStateReturn,
  Input,
  Link,
} from "@heroui/react";
import {
  ArrowRightIcon,
  LogInIcon,
  LogOutIcon,
  PencilIcon,
  PlusCircleIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UserRoundIcon,
} from "lucide-react";
import MicrosoftIcon from "./icons/MicrosoftIcon";
import Isotipo from "./icons/Isotipo";
import SettingsModal from "./SettingsModal";

// Editor del nombre en juego de la cuenta offline ligada a Elysis.
// Editable solo si la cuenta no es premium.
function ElysisNameEditorModal({
  session,
  state,
}: {
  session: ElysisSession;
  state: UseOverlayStateReturn;
}) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  const currentName = session.minecraft?.name || session.username;

  const save = async () => {
    const name = value.trim();
    if (!name || name === currentName) {
      state.close();
      return;
    }
    setSaving(true);
    try {
      await useElysisSessionStore.getState().setMinecraftName(name);
      state.close();
    } catch (e) {
      toast.danger("No se pudo actualizar el nombre", {
        description: String(e),
      });
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    setValue(currentName);
  }, [currentName, state.isOpen]);

  return (
    <Modal.Backdrop isOpen={state.isOpen} onOpenChange={state.setOpen}>
      <Modal.Container>
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Cambiar nombre</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <TextField
              minLength={3}
              maxLength={16}
              value={value}
              onChange={setValue}
              isDisabled={saving}
            >
              <Input
                className="w-full"
                placeholder="Nombre"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") save();
                  if (e.key === "Escape") state.close();
                }}
              />
              <Description>
                <p className="flex items-start gap-1 text-xs text-warning leading-snug">
                  <TriangleAlertIcon className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    Cambiar tu nombre genera una identidad distinta en el
                    servidor y puede dejarte fuera de la whitelist de algunos
                    eventos.
                  </span>
                </p>
              </Description>
            </TextField>
          </Modal.Body>
          <Modal.Footer className="pt-0!">
            <Button
              slot="close"
              isDisabled={saving}
              onPress={save}
              className="w-full"
            >
              Guardar cambio
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

export default function MainMenu() {
  const selectedUUID = useAuthStore((state) => state.selected);
  const selectedAcc = useMemo(() => {
    return useAuthStore.getState().getSelected();
  }, [selectedUUID]);
  const accountList = [...useAuthStore((state) => state.accounts).values()];

  const elysisSession = useElysisSessionStore((state) => state.session);

  const menuDrawerState = useOverlayState();

  const selectPopoverState = useOverlayState();
  const loginPopoverState = useOverlayState();
  const [offlineUsername, setOfflineUsername] = useState("");

  const nameEditorModalState = useOverlayState();

  useEffect(() => {
    const openMenu = () => menuDrawerState.open();
    window.addEventListener("open-main-menu", openMenu);
    return () => window.removeEventListener("open-main-menu", openMenu);
  }, [menuDrawerState]);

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

  const handleLoginElysis = () => {
    useElysisSessionStore.getState().login();
    loginPopoverState.close();
  };

  return (
    <Drawer
      isOpen={menuDrawerState.isOpen}
      onOpenChange={menuDrawerState.setOpen}
    >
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
              <Drawer.Heading>Elysis Client</Drawer.Heading>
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
                    <IconChevronDown className="text-muted group-data-[pressed=true]:rotate-180 transition-transform duration-100" />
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
                                  {acc.minecraft.uuid ===
                                    elysisSession?.accountUuid &&
                                    " - Cuenta Elysis"}
                                </Description>
                              </div>
                            </Button>
                            {acc.minecraft.uuid ===
                            elysisSession?.accountUuid ? (
                              <Button
                                variant="tertiary"
                                size="sm"
                                isIconOnly
                                isDisabled={elysisSession.minecraft?.premium}
                                aria-label="Editar nombre"
                                className="text-muted"
                                onPress={() => {
                                  selectPopoverState.close();
                                  nameEditorModalState.open();
                                }}
                              >
                                <PencilIcon className="size-4" />
                              </Button>
                            ) : (
                              <Button
                                variant="tertiary"
                                isIconOnly
                                className="text-muted hover:text-danger-soft-foreground"
                                onPress={() => handleLogout(acc.minecraft.uuid)}
                              >
                                <Trash2Icon className="size-4" />
                              </Button>
                            )}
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
                  <Popover.Dialog className="w-83.5">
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
                      <Button
                        variant="tertiary"
                        fullWidth
                        onPress={handleLoginElysis}
                      >
                        <Isotipo className="size-4" />
                        Cuenta Elysis (offline)
                      </Button>
                      {/* Login offline manual: solo en dev (en release la cuenta
                          offline llega por el handoff de Elysis). */}
                      {import.meta.env.DEV && (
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
                      )}
                    </div>
                  </Popover.Dialog>
                </Popover.Content>
              </Popover>
              <div className="mt-auto pt-4 space-y-3">
                {elysisSession && (
                  <div className="rounded-field bg-field p-2.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar size="sm">
                          <Avatar.Image
                            src={elysisSession.photoURL ?? undefined}
                          />
                          <Avatar.Fallback>
                            {(
                              elysisSession.displayName ||
                              elysisSession.username
                            )
                              .slice(0, 2)
                              .toUpperCase()}
                          </Avatar.Fallback>
                        </Avatar>
                        <div className="flex flex-col items-start min-w-0">
                          <Label className="truncate">
                            {elysisSession.displayName ||
                              elysisSession.username}
                          </Label>
                          <Description>Cuenta Elysis</Description>
                        </div>
                      </div>
                      <Tooltip delay={0}>
                        <Button
                          variant="tertiary"
                          isIconOnly
                          className="text-muted hover:text-danger-soft-foreground"
                          onPress={() =>
                            useElysisSessionStore.getState().logout()
                          }
                        >
                          <LogOutIcon className="size-4" />
                        </Button>
                        <Tooltip.Content placement="top" className="bg-default">
                          <p className="text-sm">Cerrar sesión Elysis</p>
                        </Tooltip.Content>
                      </Tooltip>
                    </div>
                    <ElysisNameEditorModal
                      session={elysisSession}
                      state={nameEditorModalState}
                    />
                  </div>
                )}
                <SettingsModal />
              </div>
              <div className="flex justify-center items-center gap-x-1.5">
                <Link
                  className="text-xs leading-none"
                  // @ts-expect-error
                  render={(props) => <LinkTo {...props} to="/credits" />}
                  onPress={() => menuDrawerState.close()}
                >
                  Créditos
                </Link>
                <span className="leading-none text-accent text-xs">•</span>
                <Link
                  href="https://elysiscreative.com/client/policies"
                  className="text-xs leading-none"
                >
                  Privacidad y datos
                  <Link.Icon />
                </Link>
              </div>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
