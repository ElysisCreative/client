import { t } from "~/i18n";
import { useEffect, useState } from "react";
import {
  Avatar,
  Button,
  cn,
  InputGroup,
  Label,
  Popover,
  TextField,
  useOverlayState,
} from "@heroui/react";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  LogInIcon,
  LogOutIcon,
  PencilIcon,
  QrCodeIcon,
  Trash2Icon,
} from "lucide-react";
import { useAuthStore } from "~/stores/authStore";
import { useElysisSessionStore } from "~/stores/elysisSessionStore";
import ConfirmDialog from "./ConfirmDialog";
import ElysisNameModal from "./ElysisNameModal";
import Isotipo from "./icons/Isotipo";
import MicrosoftIcon from "./icons/MicrosoftIcon";

function AccountAvatar({ account }: { account: Account }) {
  const avatar = account.minecraft.profile?.avatar;
  return (
    <Avatar size="sm" className="shrink-0">
      <Avatar.Image
        className="pixelated"
        src={
          avatar
            ? `data:image/png;base64,${avatar}`
            : "/images/steve-helm.png"
        }
      />
      <Avatar.Fallback>{account.minecraft.name.slice(0, 2)}</Avatar.Fallback>
    </Avatar>
  );
}

/**
 * Cuentas: con cuál se juega, cómo agregar otra y la sesión de Elysis.
 * Se abre también con el evento `open-main-menu` (p. ej. desde un aviso).
 */
export default function AccountMenu() {
  const accounts = useAuthStore((s) => s.accounts);
  const selected = useAuthStore((s) => s.accounts.get(s.selected ?? ""));
  const session = useElysisSessionStore((s) => s.session);

  const menu = useOverlayState();
  const nameModal = useOverlayState();
  const removeDialog = useOverlayState();
  const [removing, setRemoving] = useState<Account | null>(null);
  const [adding, setAdding] = useState(false);
  const [offlineName, setOfflineName] = useState("");

  useEffect(() => {
    window.addEventListener("open-main-menu", menu.open);
    return () => window.removeEventListener("open-main-menu", menu.open);
  }, [menu.open]);

  useEffect(() => {
    if (!menu.isOpen) setAdding(false);
  }, [menu.isOpen]);

  const list = [...accounts.values()];
  const showLogin = adding || list.length === 0;

  const typeLabel = (account: Account) => {
    if (account.minecraft.uuid === session?.accountUuid) return "Elysis";
    return account.type === "microsoft" ? "Microsoft" : "Offline";
  };

  const loginMicrosoft = (type: "msa" | "msa_devicecode") => {
    void useAuthStore.getState().login(type);
    menu.close();
  };
  const loginElysis = () => {
    void useElysisSessionStore.getState().login();
    menu.close();
  };
  const loginOffline = () => {
    if (offlineName.trim().length < 3) return;
    void useAuthStore.getState().login("offline", offlineName.trim());
    setOfflineName("");
    menu.close();
  };

  return (
    <>
      <Popover isOpen={menu.isOpen} onOpenChange={menu.setOpen}>
        {selected ? (
          <Button
            variant="ghost"
            aria-label={t("Cuenta: {name}", { name: selected.minecraft.name })}
            className="focus-inset group h-full max-w-56 justify-start gap-3 px-4 max-[68rem]:px-3"
          >
            <AccountAvatar account={selected} />
            {/* Nombre y tipo como un bloque centrado con el avatar, con el
                mismo interlineado que las filas del menú. */}
            <span className="flex min-w-0 flex-col items-start max-[68rem]:hidden">
              <span className="max-w-full truncate text-sm">
                {selected.minecraft.name}
              </span>
              <span className="text-xs font-normal text-muted">
                {typeLabel(selected)}
              </span>
            </span>
            {/* HeroUI corre los íconos 2px hacia afuera: sin esto el borde derecho queda más angosto. */}
            <ChevronDownIcon className="mx-0 text-muted transition-transform group-aria-expanded:rotate-180 max-[68rem]:hidden" />
          </Button>
        ) : (
          <div className="flex items-center px-3">
            <Button className="button--marca">
              <LogInIcon />
              {list.length ? t("Elegir cuenta") : t("Iniciar sesión")}
            </Button>
          </div>
        )}
        <Popover.Content placement="bottom end" offset={6}>
          <Popover.Dialog className="w-84 p-0">
            {list.length > 0 ? (
              <section aria-labelledby="accounts-title" className="p-2">
                <Popover.Heading
                  id="accounts-title"
                  className="px-2 pt-1.5 pb-2 text-sm text-muted"
                >
                  {t("Jugar con")}
                </Popover.Heading>
                <ul className="max-h-60 overflow-y-auto">
                  {list.map((account) => {
                    const { uuid, name } = account.minecraft;
                    const isSelected = uuid === selected?.minecraft.uuid;
                    const isElysis = uuid === session?.accountUuid;
                    return (
                      <li key={uuid} className="group/row flex items-center">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            void useAuthStore.getState().select(uuid);
                            menu.close();
                          }}
                          className={cn(
                            "focus-inset flex min-w-0 flex-1 cursor-pointer items-center gap-3 p-2 text-left transition-colors",
                            isSelected
                              ? "bg-default"
                              : "hover:bg-surface-tertiary",
                          )}
                        >
                          <AccountAvatar account={account} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm">
                              {name}
                            </span>
                            <span className="block text-xs text-muted">
                              {typeLabel(account)}
                            </span>
                          </span>
                          {isSelected ? (
                            <CheckIcon className="size-4 text-accent-bright" />
                          ) : null}
                        </button>
                        {isElysis ? (
                          // El nombre de una cuenta premium viene de Mojang.
                          session.minecraft?.premium ? null : (
                            <Button
                              variant="ghost"
                              isIconOnly
                              aria-label={t("Cambiar el nombre de {name}", { name })}
                              className="h-12 w-11 text-muted hover:text-foreground"
                              onPress={() => {
                                menu.close();
                                nameModal.open();
                              }}
                            >
                              <PencilIcon />
                            </Button>
                          )
                        ) : (
                          <Button
                            variant="ghost"
                            isIconOnly
                            aria-label={t("Quitar la cuenta {name}", { name })}
                            className="h-12 w-11 text-muted hover:text-danger-soft-foreground"
                            onPress={() => {
                              setRemoving(account);
                              menu.close();
                              removeDialog.open();
                            }}
                          >
                            <Trash2Icon />
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : (
              <div className="px-4 pt-4">
                <Popover.Heading className="font-brand text-lg">
                  {t("Inicia sesión para jugar")}
                </Popover.Heading>
                <p className="mt-1 text-sm text-muted">
                  {t("Se abre el navegador: el client nunca ve tu contraseña.")}
                </p>
              </div>
            )}

            {showLogin ? (
              <section
                aria-label={t("Agregar una cuenta")}
                className={cn(
                  "flex flex-col gap-1.5 p-4",
                  list.length > 0 && "border-t border-separator",
                )}
              >
                <Button
                  variant="tertiary"
                  fullWidth
                  className="h-11 justify-start"
                  onPress={() => loginMicrosoft("msa")}
                >
                  <MicrosoftIcon />
                  Microsoft
                </Button>
                {session ? null : (
                  <Button
                    variant="tertiary"
                    fullWidth
                    className="h-11 justify-start"
                    onPress={loginElysis}
                  >
                    <Isotipo />
                    {t("Cuenta Elysis (offline)")}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  fullWidth
                  className="justify-start text-muted"
                  onPress={() => loginMicrosoft("msa_devicecode")}
                >
                  <QrCodeIcon />
                  {t("Microsoft, desde otro dispositivo")}
                </Button>
                {/* Login offline manual: solo en dev (en release la cuenta
                    offline llega por el handoff de Elysis). */}
                {import.meta.env.DEV ? (
                  <TextField
                    aria-label={t("Nombre offline")}
                    minLength={3}
                    maxLength={16}
                    value={offlineName}
                    onChange={setOfflineName}
                  >
                    <InputGroup variant="secondary">
                      <InputGroup.Prefix className="pr-1">
                        <Label>Offline:</Label>
                      </InputGroup.Prefix>
                      <InputGroup.Input
                        placeholder={t("Nombre")}
                        className="w-full"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") loginOffline();
                        }}
                      />
                      <InputGroup.Suffix className="px-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          isIconOnly
                          aria-label={t("Iniciar offline")}
                          onPress={loginOffline}
                        >
                          <ArrowRightIcon />
                        </Button>
                      </InputGroup.Suffix>
                    </InputGroup>
                  </TextField>
                ) : null}
              </section>
            ) : (
              <div className="px-4 pb-3">
                <Button
                  variant="tertiary"
                  fullWidth
                  onPress={() => setAdding(true)}
                >
                  {t("Agregar otra cuenta")}
                </Button>
              </div>
            )}

            {session ? (
              <div className="flex items-center gap-3 border-t border-separator bg-surface py-2 pr-2 pl-4">
                <Isotipo className="h-5 w-4 shrink-0 text-accent" />
                <p className="min-w-0 flex-1 truncate text-xs text-muted">
                  {t("Sesión de Elysis:")}{" "}
                  <span className="text-foreground">
                    {session.displayName || session.username}
                  </span>
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  onPress={() => void useElysisSessionStore.getState().logout()}
                >
                  <LogOutIcon />
                  {t("Salir")}
                </Button>
              </div>
            ) : null}
          </Popover.Dialog>
        </Popover.Content>
      </Popover>

      {session ? <ElysisNameModal session={session} state={nameModal} /> : null}
      <ConfirmDialog
        state={removeDialog}
        title={t("¿Quitar a {name}?", { name: removing?.minecraft.name ?? "" })}
        confirm={t("Quitar cuenta")}
        onConfirm={() =>
          removing && useAuthStore.getState().logout(removing.minecraft.uuid)
        }
      >
        {t(
          "Para volver a jugar con esta cuenta tendrás que iniciar sesión de nuevo. Tus instancias y mundos no se tocan.",
        )}
      </ConfirmDialog>
    </>
  );
}
