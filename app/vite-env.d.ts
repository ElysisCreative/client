/// <reference types='vite/client' />

// Mirrors the Rust `default_config()` in src-tauri/src/commands/config.rs.
// `memory_min`/`memory_max` are JVM heap strings like "512M" / "2048M".
interface GameDefaultConfig {
  width: number;
  height: number;
  fullscreen: boolean;
  memory_min: string;
  memory_max: string;
}

interface AppConfig {
  hide_on_launch: boolean;
  installation_directory: string;
  cloudflare_dns: boolean;
  force_ipv4: boolean;
  download_concurrency: number;
}

interface Config {
  game_default: GameDefaultConfig;
  app: AppConfig;
}

interface AuthCodeData {
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
}

interface MinecraftSkin {
  id?: string;
  state?: string;
  url?: string;
  variant?: string;
  alias?: string;
  base64?: string;
}

interface Account {
  type: "microsoft" | "offline";
  minecraft: {
    // Tokens de Microsoft: viven en el llavero del sistema (Rust los lee por
    // uuid). Solo aparecen aquí si el llavero falló; ver `legacyTokens`.
    access_token?: string;
    client_token?: string;
    uuid: string;
    name: string;
    refresh_token?: string;
    access_token_expires_at?: number;
    user_properties?: "{}";
    xboxAccount?: {
      xuid: string;
      gamertag: string;
      ageGroup: string;
    };
    profile?: {
      skins: MinecraftSkin[];
      capes: MinecraftSkin[];
      avatar?: string;
    };
  };
}

// Identidad de cuenta Elysis (handoff del launcher). Alcance reducido devuelto
// por GET /api/client/me. El bearer vive en el keychain (Rust), nunca acá.
// `accountUuid` lo agrega el backend Rust: uuid de la cuenta offline derivada
// (del nombre), para reconocerla en el listado de cuentas (no eliminable a mano).
// Cambia si se edita el nombre.
interface ElysisSession {
  username: string;
  displayName: string | null;
  photoURL: string | null;
  minecraft: {
    id: string;
    name: string;
    premium: boolean;
    verified: boolean;
  } | null;
  accountUuid: string;
}

type LoaderType = "fabric" | "forge" | "neoforge" | "quilt" | "legacyfabric";
type LoaderBuild = "latest" | (string & {});

/** Remote instance as the UI uses it; built from the bridge's InstanceDto. */
interface Instance {
  id: string;
  provider: string; // HostMyLauncher launcher ID
  slug: string;
  title: string;
  minecraft_version: string;
  server: string;
  loader: {
    type: LoaderType;
    build: LoaderBuild;
    enable: boolean;
  };
  locked: boolean;
  users: {
    noPremium: boolean;
  };
  java_version?: string | null;
  sugested_ram?: number | null; // MB
  icon: string;
  landscape: string;
  poster: string;
  animation: string;
  /**
   * Instalada pero fuera del catálogo del proveedor (privada o retirada), sin
   * sus datos remotos todavía: armada con lo que guarda la instalación.
   */
  offCatalog?: boolean;
}

interface InstalledInstance {
  id: string;
  launcher_id?: string | null; // null for installs made before the bridge
  slug: string;
  title: string;
  minecraft_version: string;
  loader_type: LoaderType;
  loader_build: LoaderBuild;
  icon?: string;
  landscape?: string;
  path: string;
  java_version?: string | null;
  sugested_ram?: number | null; // MB
  width?: number | null;
  height?: number | null;
  fullscreen?: boolean | null;
  memory_min?: string | null;
  memory_max?: string | null;
  created_at?: string | null; // RFC 3339
  last_played?: string | null; // RFC 3339
  /** Segundos con el juego abierto (solo desde que se mide). */
  play_time_secs?: number;
}

interface Provider {
  id: string;
  name: string;
  icon?: ((props: React.SVGProps<SVGSVGElement>) => JSX.Element) | null;
  color?: string;
}

interface DownloadSpeedPayload {
  bps: number;
  instanceId?: string;
}

interface ProgressPayload {
  values: [number, number];
  method: "download" | "extract" | "check" | "patch";
  indeterminate: boolean;
  data?: {
    instanceId?: string;
    mcVersion?: string;
    kind?: string;
  };
}

interface InstanceLogPayload {
  instanceId: string;
  type: "info" | "debug" | "warn" | "error" | "fatal";
  content: string;
}

interface InstalledMod {
  id: string;
  name: string;
  author: string;
  version: string;
  filename: string;
  icon_url?: string | null;
  enabled: boolean;
}
