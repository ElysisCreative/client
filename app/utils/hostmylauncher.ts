import { t } from "~/i18n";
import {
  createClient,
  type BridgeError,
  type InstanceDto,
  type OperationKind,
  type OperationSnapshot,
} from "@hostmylauncher/tauri";
import { PROVIDERS_LIST, type ProviderId } from "~/data/providers.data";

/** HostMyLauncher API and provider-file operations, through the Rust bridge. */
export const hml = createClient();

export const PROVIDER_IDS: ProviderId[] = PROVIDERS_LIST.map((p) => p.id);

/** Bridge DTO → the `Instance` shape the UI uses. */
export function toInstance(dto: InstanceDto, launcherId?: string): Instance {
  return {
    id: dto.id,
    provider: dto.launcherId ?? launcherId ?? "",
    slug: dto.slug ?? dto.id,
    title: dto.title ?? dto.slug ?? dto.id,
    minecraft_version: dto.minecraftVersion ?? "",
    server: dto.server ?? "",
    loader: {
      type: (dto.loader?.kind ?? "") as LoaderType,
      build: (dto.loader?.build ?? "latest") as LoaderBuild,
      enable: dto.loader?.enabled ?? false,
    },
    locked: dto.locked,
    users: { noPremium: dto.noPremium },
    java_version: dto.javaVersion == null ? null : String(dto.javaVersion),
    sugested_ram: dto.suggestedRam,
    icon: dto.icon ?? "",
    landscape: dto.landscape ?? "",
    poster: dto.poster ?? "",
    animation: dto.animation ?? "",
  };
}

/**
 * Access codes for hidden/locked instances, per provider instance. Kept in
 * localStorage so the player does not retype them on every update.
 */
export const instanceCodes = {
  key: (launcherId: string, instanceId: string) =>
    `instance-code:${launcherId}:${instanceId}`,
  get(launcherId: string, instanceId: string): string | null {
    try {
      const code = localStorage.getItem(this.key(launcherId, instanceId));
      if (code !== null) return code;
      // Instance IDs are unique across HostMyLauncher: a code saved under a
      // launcher this client no longer knows (renamed by the provider) moves
      // to the current one instead of being asked again.
      const suffix = `:${instanceId}`;
      const orphan = Object.keys(localStorage).find(
        (key) =>
          key.startsWith("instance-code:") &&
          key.endsWith(suffix) &&
          !PROVIDER_IDS.includes(
            key.slice("instance-code:".length, -suffix.length) as ProviderId,
          ),
      );
      if (!orphan) return null;
      const moved = localStorage.getItem(orphan);
      localStorage.removeItem(orphan);
      if (moved !== null)
        localStorage.setItem(this.key(launcherId, instanceId), moved);
      return moved;
    } catch {
      return null;
    }
  },
  set(launcherId: string, instanceId: string, code: string) {
    try {
      localStorage.setItem(this.key(launcherId, instanceId), code);
    } catch {
      // Without storage the code is simply asked again next time.
    }
  },
  delete(launcherId: string, instanceId: string) {
    try {
      localStorage.removeItem(this.key(launcherId, instanceId));
    } catch {
      // Nothing stored.
    }
  },
};

export function isBridgeError(error: unknown): error is BridgeError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as BridgeError).code === "string"
  );
}

/** Spanish message for a bridge error, ready for a toast. */
export function bridgeErrorMessage(error: unknown): string {
  if (!isBridgeError(error)) return t("Error inesperado.");
  switch (error.code) {
    case "not_found":
      return t("No se encontró la instancia.");
    case "unauthorized":
      return t("El código de acceso no es válido para esta instancia.");
    case "network":
      return t("No se pudo conectar. Revisa tu conexión y vuelve a intentarlo.");
    case "operation_conflict":
      return t("La instancia está en uso. Espera a que termine y vuelve a intentarlo.");
    case "filesystem":
      return t("No se pudieron escribir los archivos de la instancia.");
    case "api":
      return error.context?.httpStatus === 429
        ? t("Demasiados intentos. Espera un minuto y vuelve a intentarlo.")
        : t("El servidor no pudo responder. Vuelve a intentarlo más tarde.");
    default:
      return t("Error inesperado durante la operación.");
  }
}

/**
 * Starts a provider-file operation and resolves with its terminal snapshot
 * (`succeeded` or `failed`). Rejects only if the operation is not accepted or
 * its state cannot be followed.
 */
export async function runOperation(
  launcherId: string,
  instanceId: string,
  kind: OperationKind,
  code: string | null,
): Promise<OperationSnapshot> {
  const accepted = await hml.startOperation({
    launcherId,
    instanceId,
    kind,
    code,
  });
  return new Promise((resolve, reject) => {
    let done = false;
    let cleanup: (() => void) | undefined;
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      cleanup?.();
      settle();
    };
    cleanup = hml.watchOperation(
      accepted.operationId,
      (snapshot) => {
        if (snapshot.status === "succeeded" || snapshot.status === "failed") {
          finish(() => resolve(snapshot));
        }
      },
      (error) => finish(() => reject(error)),
    );
    // A terminal snapshot delivered during setup could not clean up yet.
    if (done) cleanup();
  });
}
