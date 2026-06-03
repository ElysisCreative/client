import { useState, useMemo } from "react";
import { useAuthStore } from "~/stores/authStore";
import {
  Dropdown,
  Modal,
  Button,
  TextField,
  Label,
  Input,
  useOverlayState,
  Tooltip,
  Drawer,
  SwitchIcon,
  Select,
  Avatar,
  ListBox,
  Description,
  Popover,
  InputGroup,
} from "@heroui/react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  LogInIcon,
  LogOutIcon,
  PlusCircleIcon,
  UserRoundIcon,
} from "lucide-react";
import MicrosoftIcon from "./icons/MicrosoftIcon";

export default function Accounts() {
  const selectedUUID = useAuthStore((state) => state.selected);
  // const selected = useMemo(
  //   () => useAuthStore.getState().getSelected(),
  //   [selectedUUID],
  // );
  const accountList = [...useAuthStore((state) => state.accounts).values()];

  const [offlineUsername, setOfflineUsername] = useState("");

  const skinHelmURL = (name: string) =>
    `https://mineskin.eu/helm/${name}/40.png`;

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

  const handleLogin = async (type: "msa" | "offline", username?: string) => {
    useAuthStore.getState().login(type, username);
  };

  const handleLogout = () => {};

  return (
    <Drawer>
      <Button variant="tertiary" size="lg" isIconOnly>
        <UserRoundIcon className="size-5" />
      </Button>
      <Drawer.Backdrop>
        <Drawer.Content placement="left" className="ml-18">
          <Drawer.Dialog>
            <Drawer.Header>
              <Drawer.Heading>Cuentas</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body>
              {selectedUUID && (
                <Select
                  value={selectedUUID}
                  onChange={(key) =>
                    key && useAuthStore.getState().select(key.toString())
                  }
                >
                  <Select.Trigger>
                    <Select.Value>
                      {({ selectedItems }) => {
                        const selected = (
                          Array.isArray(selectedItems)
                            ? selectedItems[0]
                            : selectedItems
                        ) as Account | null;

                        return (
                          <>
                            <Avatar
                              size="sm"
                              // classNames={{
                              //   base: 'outline-2 outline-solid outline-primary'
                              // }}
                            >
                              <Avatar.Image
                                src={`https://mc-heads.net/avatar/${selected?.minecraft?.name}`}
                              />
                              <Avatar.Fallback>
                                {selected?.minecraft.name.charAt(2)}
                              </Avatar.Fallback>
                            </Avatar>
                            <div className="flex-1 flex flex-col items-start ml-2">
                              <span className="text-sm">
                                {selected?.minecraft?.name}
                              </span>
                              <span className="text-xs text-foreground-500">
                                {selected && getUserType(selected?.type)}
                              </span>
                            </div>
                          </>
                        );
                      }}
                    </Select.Value>
                    <Select.Indicator className="size-3">
                      <SwitchIcon />
                    </Select.Indicator>
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {accountList.map((acc) => (
                        <ListBox.Item
                          key={acc.minecraft.uuid}
                          id={acc.minecraft.uuid}
                        >
                          <Avatar size="sm">
                            <Avatar.Image
                              src={`https://mc-heads.net/avatar/${acc?.minecraft?.name}`}
                            />
                            <Avatar.Fallback>
                              {acc.minecraft.name.charAt(2)}
                            </Avatar.Fallback>
                          </Avatar>
                          <div className="flex flex-col">
                            <Label>{acc.minecraft.name}</Label>
                            <Description>{getUserType(acc.type)}</Description>
                          </div>
                          <ListBox.ItemIndicator />
                          <Button
                            size="sm"
                            isIconOnly
                            onPress={() => {
                              // setIsMenuOpen(true)
                              // logout(storedUser)
                            }}
                          >
                            <LogOutIcon width={18} height={18} />
                          </Button>
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              )}
              <Popover>
                <Button
                  variant={selectedUUID ? "secondary" : "primary"}
                  fullWidth
                >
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
                      <Button variant="tertiary" fullWidth>
                        <MicrosoftIcon />
                        Microsoft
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
                          />
                          <InputGroup.Suffix className="px-1">
                            <Button
                              variant="tertiary"
                              size="sm"
                              isIconOnly
                              aria-label="Iniciar offline"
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
              {/* <Dropdown>
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full justify-start gap-1 aria-expanded:scale-100"
                >
                  <Avatar
                    size="sm"
                    // classNames={{
                    //   base: 'outline-2 outline-solid outline-primary'
                    // }}
                  >
                    <Avatar.Image
                      alt="John Doe"
                      src={`https://mc-heads.net/avatar/${selected?.minecraft?.name}`}
                    />
                    <Avatar.Fallback>JD</Avatar.Fallback>
                  </Avatar>
                  <div className="flex-1 flex flex-col items-start ml-2">
                    <span className="text-sm">{selected?.minecraft?.name}</span>
                    <span className="text-xs text-foreground-500">
                      {selected && getUserType(selected?.type)}
                    </span>
                  </div>
                  <SwitchIcon className="mr-1 text-foreground-700" />
                </Button>
                <Dropdown.Popover>
                  <Dropdown.Menu
                    // className="max-h-[50vh] overflow-auto"
                    onAction={(key) => {
                      if (key.toString().startsWith("select-")) {
                        useAuthStore
                          .getState()
                          .select(key.toString().split("select-")[1]);
                        return;
                      }
                      if (key === "add") {
                        // onModalOpen()
                        return;
                      }
                    }}
                  >
                    {accountList.length > 0 &&
                      accountList.map((acc) => {
                        const isSelected =
                          acc.minecraft.uuid === selected?.minecraft.uuid;
                        return (
                          <Dropdown.Item
                            key={acc.minecraft.uuid}
                            id={`select-${acc.minecraft.uuid}`}
                            // className={cn('p-0', isSelected && 'bg-primary/20')}
                          >
                            <div className="pr-2 flex items-center gap-2">
                              <button className="pl-2 py-1.5 flex-1 flex items-center gap-2 cursor-pointer">
                                {/* <Avatar
                                    showFallback={!storedUser}
                                    src={
                                      `https://crafthead.net/avatar/${storedUser.minecraft?.name}` ||
                                      './steve-helm.png'
                                    }
                                    size="sm"
                                    color="primary"
                                    classNames={{
                                      base: cn(
                                        'outline-2 outline-solid outline-default-500',
                                        isSelected && 'outline-primary'
                                      )
                                    }}
                                <div className="flex flex-col">
                                  <span className="text-sm">
                                    {acc.minecraft.name}
                                  </span>
                                  <span className="text-xs text-foreground-500">
                                    {isSelected
                                      ? "Selected"
                                      : getUserType(acc.type)}
                                  </span>
                                </div>
                              </button>
                            </div>
                          </Dropdown.Item>
                    <Dropdown.Item key="add">
                      <PlusCircleIcon className="size-5" />
                      Agregar
                    </Dropdown.Item>
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown> */}
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );

  // return (
  //   <>
  //     <Dropdown>
  //       <Tooltip delay={0}>
  //         <Button variant="tertiary" size="lg" isIconOnly className="p-1">
  //           <img
  //             src={
  //               user?.minecraft?.name
  //                 ? skinHelmURL(user.minecraft.name)
  //                 : "./steve-helm.png"
  //             }
  //             alt={user?.minecraft?.name || "Steve"}
  //             className="size-full rounded"
  //           />
  //         </Button>
  //         <Tooltip.Content placement="right" offset={8} className="text-sm font-semibold">
  //           <p>{user?.minecraft?.name || "Not logged in"}</p>
  //         </Tooltip.Content>
  //       </Tooltip>

  //       <Dropdown.Popover className="min-w-60">
  //         <Dropdown.Menu>
  //           {!user ? (
  //             <>
  //               <Dropdown.Item onPress={handleLoginMicrosoft}>
  //                 <div className="flex items-center gap-2">
  //                   <Ms className="w-4 h-4" />
  //                   <span>Sign in with Microsoft</span>
  //                 </div>
  //               </Dropdown.Item>

  //               <Dropdown.Item onPress={handleOpenOfflineModal}>
  //                 <div className="flex items-center gap-2">
  //                   <IconLogin className="w-4 h-4" />
  //                   <span>Play offline</span>
  //                 </div>
  //               </Dropdown.Item>
  //             </>
  //           ) : (
  //             <>
  //               <Dropdown.Item className="cursor-default">
  //                 <div className="flex flex-col gap-1 pointer-events-none">
  //                   <p className="font-semibold">
  //                     {user?.minecraft?.name}
  //                   </p>
  //                   <p className="text-xs text-muted">
  //                     {getUserType(user)}
  //                   </p>
  //                 </div>
  //               </Dropdown.Item>

  //               <Dropdown.Item
  //                 variant="danger"
  //                 className="data-[hover=true]:bg-danger/40"
  //                 onPress={handleLogout}
  //               >
  //                 <div className="flex items-center gap-2">
  //                   <IconLogout className="w-4 h-4" />
  //                   <span>Sign out</span>
  //                 </div>
  //               </Dropdown.Item>
  //             </>
  //           )}
  //         </Dropdown.Menu>
  //       </Dropdown.Popover>
  //     </Dropdown>

  //     <Modal.Backdrop
  //       isDismissable={false}
  //       isKeyboardDismissDisabled={isWaiting}
  //       isOpen={modalState.isOpen}
  //       onOpenChange={modalState.setOpen}
  //     >
  //       <Modal.Container>
  //         <Modal.Dialog>
  //           <Modal.Header>
  //             <Modal.Heading>
  //               {isWaiting ? "Signing in..." : "Play offline"}
  //             </Modal.Heading>
  //           </Modal.Header>

  //           <Modal.Body className="p-2 gap-4">
  //             {!isWaiting ? (
  //               <form
  //                 onSubmit={handleOfflineSubmit}
  //                 onReset={handleOfflineCancel}
  //                 className="flex flex-col gap-4"
  //               >
  //                 <TextField
  //                   variant="secondary"
  //                   name="username"
  //                   isRequired
  //                   value={offlineUsername}
  //                   onChange={setOfflineUsername}
  //                   autoFocus
  //                 >
  //                   <Label>Username</Label>
  //                   <Input
  //                     placeholder="Between 3 and 16 characters"
  //                     minLength={3}
  //                     maxLength={16}
  //                   />
  //                 </TextField>

  //                 <div className="flex gap-2 justify-end">
  //                   <Button
  //                     type="reset"
  //                     variant="secondary"
  //                     size="sm"
  //                     fullWidth
  //                   >
  //                     Cancel
  //                   </Button>

  //                   <Button
  //                     type="submit"
  //                     size="sm"
  //                     fullWidth
  //                     isDisabled={
  //                       offlineUsername.length < 3 ||
  //                       offlineUsername.length > 16
  //                     }
  //                   >
  //                     Confirm
  //                   </Button>
  //                 </div>

  //                 <hr className="border-border/40" />

  //                 <Button
  //                   variant="secondary"
  //                   size="sm"
  //                   fullWidth
  //                   onPress={() => open("https://www.minecraft.net/store")}
  //                   className="text-blue-400 border-blue-900 bg-blue-950/40 hover:bg-blue-900/40"
  //                 >
  //                   <IconShoppingCart className="w-4 h-4" />
  //                   Buy Minecraft
  //                 </Button>
  //               </form>
  //             ) : (
  //               <p className="text-center text-sm text-muted">
  //                 Please wait...
  //               </p>
  //             )}
  //           </Modal.Body>
  //         </Modal.Dialog>
  //       </Modal.Container>
  //     </Modal.Backdrop>
  //   </>
  // );
}
