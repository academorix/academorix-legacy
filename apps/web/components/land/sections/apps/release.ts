/**
 * What `/download` knows about the desktop app and the phone apps, on the server. The links come
 * from the one source (`lib/marketing/site.ts`, `lib/marketing/desktop-release.ts`); this adds the
 * release date (`publishedAt` of `/release.json`, the same cached request), each file's size when
 * the manifest lists one (`installers[].size`, bytes) and names each file.
 */
import { getDesktopRelease, type DesktopInstaller } from "@/lib/marketing/desktop-release";
import { intlTag, type Locale } from "@/lib/i18n/locale";
import { DESKTOP_DOWNLOADS } from "@/lib/marketing/site";

export interface ReleaseInfo {
  version: string;
  /** ISO time the release was published, when the manifest says. */
  publishedAt?: string;
  installers: DesktopInstaller[];
  /** File name → size in bytes, for the files the manifest gives a size. */
  sizes: Record<string, number>;
}

/** The newest production release with its date, or `undefined` while there is none. */
export async function getReleaseInfo(): Promise<ReleaseInfo | undefined> {
  const release = await getDesktopRelease();
  if (!release) return undefined;
  let publishedAt: string | undefined;
  const sizes: Record<string, number> = {};
  try {
    // Same address and cache options as `getDesktopRelease`: Next answers it from the same fetch.
    const res = await fetch(DESKTOP_DOWNLOADS.manifest, {
      next: { revalidate: 3600, tags: ["desktop-release"] },
      headers: { accept: "application/json" },
    });
    const json = res.ok
      ? ((await res.json()) as { publishedAt?: unknown; installers?: unknown })
      : {};
    if (typeof json.publishedAt === "string" && !Number.isNaN(Date.parse(json.publishedAt)))
      publishedAt = json.publishedAt;
    if (Array.isArray(json.installers))
      for (const raw of json.installers as unknown[]) {
        const f = (raw ?? {}) as { name?: unknown; size?: unknown };
        if (typeof f.name === "string" && typeof f.size === "number" && f.size > 0)
          sizes[f.name] = f.size;
      }
  } catch {
    publishedAt = undefined;
  }
  return { ...release, publishedAt, sizes };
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

const DATE_LOCALE: Partial<Record<Locale, string>> = {
  en: "en-GB",
  ar: "ar-AE-u-nu-latn",
  ru: "ru-RU",
};

/** "12 Nov 2026" in the page's language, on the UAE calendar day. */
export function releaseDate(iso: string | undefined, locale: Locale): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? intlTag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Dubai",
  }).format(new Date(iso));
}

/** "98.4 MB" in the page's language (decimal megabytes, as the operating systems show them). */
export function fileSize(bytes: number | undefined, locale: Locale): string {
  if (!bytes) return "";
  return new Intl.NumberFormat(DATE_LOCALE[locale] ?? intlTag(locale), {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);
}

/** The first 12 and last 6 characters of a checksum, as the table prints it. */
export const shortSha = (sha: string) => `${sha.slice(0, 12)}…${sha.slice(-6)}`;
