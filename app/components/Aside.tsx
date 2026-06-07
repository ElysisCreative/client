import { useLocation, useNavigate } from "react-router";
import { Button, Tooltip } from "@heroui/react";
import GetByCode from "./GetByCode";
import DLProgress from "./DLProgress";
import MainMenu from "./MainMenu";
import { HouseIcon, Icon, LibraryIcon } from "lucide-react";

const NAV_ITEMS = [
  {
    path: "/",
    name: "Inicio",
    Icon: HouseIcon,
  },
  {
    path: "/xd",
    name: "Biblioteca",
    Icon: LibraryIcon,
  },
];

export default function Aside() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <aside className="sticky z-9999 top-0 w-18 h-dvh bg-background border-r p-4 flex flex-col gap-4">
      <div className="w-full">
        <img src="/images/icon.png" className="w-full h-auto" />
      </div>
      <nav className="flex-1 flex flex-col justify-between">
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ path, name, Icon }) => (
            <li key={path}>
              <Tooltip delay={0}>
                <Button
                  variant={location.pathname === path ? "secondary" : "ghost"}
                  size="lg"
                  isIconOnly
                  onPress={() => navigate(path)}
                >
                  <Icon className="size-5" />
                </Button>
                <Tooltip.Content
                  placement="right"
                  offset={8}
                  className="bg-default"
                >
                  <p className="text-sm">{name}</p>
                </Tooltip.Content>
              </Tooltip>
            </li>
          ))}
          <hr className="my-2" />
          <GetByCode />
        </ul>
        <div className="flex flex-col items-center gap-2">
          <DLProgress />
          <MainMenu />
        </div>
      </nav>
    </aside>
  );
}
