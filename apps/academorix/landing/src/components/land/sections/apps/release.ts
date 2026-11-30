/**
 * What `/download` knows about the desktop app and the phone apps, on the server. The links come
 * from the one source (`src/functions/marketing/site.function.ts`, `src/functions/marketing/desktop-release.function.ts`); this adds the
 * release date (`publishedAt` of `/release.json`, the same cached request), each file's size when
 * the manifest lists one (`installers[].size`, bytes) and names each file.
 */
import {
  getDesktopRelease,
  getReleaseManifest,
  parseReleaseExtras,
  type DesktopInstaller,
} from "@/src/functions/marketing/desktop-release.function";
import { intlTag, type Locale } from "@/src/functions/i18n/locale.function";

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
  const { publishedAt, sizes } = parseReleaseExtras(await getReleaseManifest());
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
