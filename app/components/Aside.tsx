import { useLocation, useNavigate } from "react-router";
import { Avatar, Button, cn, Tooltip } from "@heroui/react";
import GetByCode from "./GetByCode";
import DLProgress from "./DLProgress";
import MainMenu from "./MainMenu";
import { HouseIcon, Icon, LibraryIcon } from "lucide-react";
import ShirtIcon from "./icons/ShirtIcon";
import { useInstanceStore } from "~/stores/instanceStore";
import { useMemo } from "react";

const NAV_ITEMS = [
  {
    path: "/",
    name: "Inicio",
    Icon: HouseIcon,
  },
  {
    path: "/biblioteca",
    name: "Biblioteca",
    Icon: LibraryIcon,
  },
  {
    path: "/skins",
    name: "Skins",
    Icon: ShirtIcon,
  },
];

export default function Aside() {
  const location = useLocation();
  const navigate = useNavigate();

  // const installed = useInstanceStore((state) => state.installed);
  // const current = useMemo(
  //   () => installed.get(location.pathname.split("/")[2]),
  //   [installed, location],
  // );

  return (
    <aside className="sticky z-50 top-0 w-18 h-dvh bg-background border-r p-4 flex flex-col gap-4">
      <div className="w-full">
        <img src="/images/icon.png" className="w-full h-auto" />
      </div>
      <nav className="flex-1 flex flex-col justify-between">
        <div className="space-y-1">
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
            {/* {current && (
              <li>
                <Tooltip delay={900}>
                  <Button
                    variant="ghost"
                    size="lg"
                    isIconOnly
                    className="ring-2 ring-surface-tertiary"
                  >
                    <Avatar>
                      <Avatar.Image src={current.icon} />
                      <Avatar.Fallback>
                        {current.title.slice(0, 2)}
                      </Avatar.Fallback>
                    </Avatar>
                  </Button>
                  <Tooltip.Content
                    placement="right"
                    offset={8}
                    className="bg-default"
                  >
                    <p className="text-sm">{current.title}</p>
                  </Tooltip.Content>
                </Tooltip>
              </li>
            )} */}
            <hr className="my-2" />
            <GetByCode />
          </ul>
          <InstalledList />
        </div>
        <div className="flex flex-col items-center gap-2">
          <DLProgress />
          <MainMenu />
        </div>
      </nav>
    </aside>
  );
}

function InstalledList() {
  const location = useLocation();
  const navigate = useNavigate();

  const installed = useInstanceStore((state) => state.installed);
  const installedList = useMemo(() => [...installed.values()], [installed]);

  return (
    <ol className="group space-y-1">
      {installedList.map((i, idx) => {
        const path = `/instance/${i.id}`;
        const isCurrent = location.pathname === path;

        return (
          <li key={i.id}>
            <Tooltip delay={900}>
              <Button
                variant={isCurrent ? "secondary" : "ghost"}
                size="lg"
                isIconOnly
                className="instance-btn group-hover:translate-y-0! transition-transform"
                data-current={isCurrent}
                style={{
                  translate: `0 -${idx * 20}px`,
                }}
                onPress={() => navigate(path)}
              >
                <Avatar
                  className={cn(
                    "transition-transform duration-150",
                    isCurrent && "scale-75",
                  )}
                >
                  <Avatar.Image src={i.icon} />
                  <Avatar.Fallback>{i.title.slice(0, 2)}</Avatar.Fallback>
                </Avatar>
              </Button>
              <Tooltip.Content
                placement="right"
                offset={8}
                className="bg-default"
              >
                <p className="text-sm">{i.title}</p>
              </Tooltip.Content>
            </Tooltip>
          </li>
        );
      })}
      {installedList.length > 3 && (
        <Avatar className="ring-2 ring-background">
          <Avatar.Fallback className="text-xs">
            +{installedList.length - 3}
          </Avatar.Fallback>
        </Avatar>
      )}
    </ol>
  );
}
