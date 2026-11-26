import { t } from "~/i18n";
import { cn } from "@heroui/react";
import { KeyRoundIcon, TriangleAlertIcon, UserRoundIcon } from "lucide-react";
import { useAuthStore } from "~/stores/authStore";
import { instanceCodes } from "~/utils/hostmylauncher";

/**
 * Lo que hace falta para entrar, dicho antes de instalar: el código de acceso
 * y el tipo de cuenta que acepta la instancia.
 */
export default function InstanceRequirements({
  instance,
  className,
}: {
  instance: Instance;
  className?: string;
}) {
  const account = useAuthStore((s) => s.accounts.get(s.selected ?? ""));
  const needsCode =
    instance.locked && !instanceCodes.get(instance.provider, instance.id);
  const microsoftOnly = !instance.users.noPremium;
  const wrongAccount = microsoftOnly && account?.type === "offline";

  if (!needsCode && !microsoftOnly) return null;

  return (
    <ul className={cn("flex flex-wrap gap-x-5 gap-y-1.5 text-sm", className)}>
      {needsCode ? (
        <li className="flex items-center gap-2">
          <KeyRoundIcon className="size-4 shrink-0" />
          {t("Pide un código de acceso")}
        </li>
      ) : null}
      {wrongAccount ? (
        <li className="flex items-center gap-2 text-warning">
          <TriangleAlertIcon className="size-4 shrink-0" />
          {t("{name} es offline: esta instancia pide Microsoft", {
            name: account.minecraft.name,
          })}
        </li>
      ) : microsoftOnly ? (
        <li className="flex items-center gap-2">
          <UserRoundIcon className="size-4 shrink-0" />
          {t("Solo cuentas de Microsoft")}
        </li>
      ) : null}
    </ul>
  );
}
