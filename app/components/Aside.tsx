import { useLocation, useNavigate } from "react-router";
import { Button, Tooltip } from "@heroui/react";
import SettingsModal from "./SettingsModal";
import DLProgress from "./DLProgress";
import Isotipo from "./icons/Isotipo";
import { HouseIcon, LibraryIcon } from "lucide-react";

const NAV_ITEMS = [
  {
    path: "/",
    name: "Home",
    Icon: HouseIcon,
  },
  {
    path: "/xd",
    name: "Library",
    Icon: LibraryIcon,
  },
];

export default function Aside() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <aside className="sticky top-0 h-dvh bg-default-100/70 border-r p-4 flex flex-col gap-4">
      <div className="p-1.5 flex justify-center items-center gap-1 bg-linear-to-r from-accent/10 to-accent/20 rounded-3xl group-hover:absolute group-hover:w-36 ">
        <Isotipo className="size-7" />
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
          <hr />
        </ul>
        <div className="flex flex-col items-center gap-2">
          <DLProgress />
          <SettingsModal />
        </div>
      </nav>
    </aside>
  );
}
