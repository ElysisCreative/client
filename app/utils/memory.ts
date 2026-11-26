import { dateLocale } from "~/i18n";
/** JVM heap string ("512M", "2G", plain bytes…) to MB. */
export function mbFromString(
  value: string | null | undefined,
  fallback: number,
): number {
  const match = value?.trim().match(/^(\d+)([kmg]?)$/i);
  if (!match) return fallback;

  const amount = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  if (unit === "g") return amount * 1024;
  if (unit === "k") return Math.max(1, Math.ceil(amount / 1024));
  if (!unit) return Math.max(1, Math.ceil(amount / 1024 / 1024));
  return amount;
}

/** 4096 → "4 GB", 1536 → "1,5 GB", 512 → "512 MB". */
export function formatMb(mb: number): string {
  if (mb < 1024) return `${mb} MB`;
  return `${(mb / 1024).toLocaleString(dateLocale, { maximumFractionDigits: 2 })} GB`;
}
