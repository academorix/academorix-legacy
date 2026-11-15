/**
 * What `/download` knows about the desktop app and the phone apps, on the server. The links come
 * from the one source (`lib/marketing/site.ts`, `lib/marketing/desktop-release.ts`); this adds the
 * release date (`publishedAt` of `/release.json`, the same cached request) and names each file.
 */
import { getDesktopRelease, type DesktopInstaller } from "@/lib/marketing/desktop-release";
import type { Locale } from "@/lib/i18n/locale";
import { DESKTOP_DOWNLOADS } from "@/lib/marketing/site";

export interface ReleaseInfo {
  version: string;
  /** ISO time the release was published, when the manifest says. */
  publishedAt?: string;
  installers: DesktopInstaller[];
}

/** The newest production release with its date, or `undefined` while there is none. */
export async function getReleaseInfo(): Promise<ReleaseInfo | undefined> {
  const release = await getDesktopRelease();
  if (!release) return undefined;
  let publishedAt: string | undefined;
  try {
    // Same address and cache options as `getDesktopRelease`: Next answers it from the same fetch.
    const res = await fetch(DESKTOP_DOWNLOADS.manifest, {
      next: { revalidate: 3600, tags: ["desktop-release"] },
      headers: { accept: "application/json" },
    });
    const json = res.ok ? ((await res.json()) as { publishedAt?: unknown }) : {};
    if (typeof json.publishedAt === "string" && !Number.isNaN(Date.parse(json.publishedAt)))
      publishedAt = json.publishedAt;
  } catch {
    publishedAt = undefined;
  }
  return { ...release, publishedAt };
}

/** What a file is, from its name: picks its "For" words. */
export type FileKind =
  | "dmg"
  | "windowsX64"
  | "windowsArm"
  | "appImage"
  | "deb"
  | "mac"
  | "windows"
  | "linux";

export function fileKind(file: DesktopInstaller): FileKind {
  const n = file.name.toLowerCase();
  if (n.endsWith(".dmg")) return "dmg";
  if (n.endsWith(".appimage")) return "appImage";
  if (n.endsWith(".deb")) return "deb";
  if (file.os === "windows" && /\.(exe|msi)$/.test(n))
    return /arm64/.test(n) ? "windowsArm" : "windowsX64";
  return file.os === "macos" ? "mac" : file.os;
}

const DATE_LOCALE: Record<Locale, string> = { en: "en-GB", ar: "ar-AE-u-nu-latn", ru: "ru-RU" };

/** "12 Nov 2026" in the page's language, on the UAE calendar day. */
export function releaseDate(iso: string | undefined, locale: Locale): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Dubai",
  }).format(new Date(iso));
}

/** The first 12 and last 6 characters of a checksum, as the table prints it. */
export const shortSha = (sha: string) => `${sha.slice(0, 12)}…${sha.slice(-6)}`;
