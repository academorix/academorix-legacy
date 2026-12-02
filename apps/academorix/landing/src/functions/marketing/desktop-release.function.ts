/**
 * The desktop app's installers for `/download` (3D.13): what the newest production release on
 * our download host holds. `.github/workflows/desktop-release.yml` uploads the installers to
 * `downloads.academorix.com` and, last of all, writes `/release.json` there
 * (`apps/academorix/console/scripts/desktop-publish.mjs`): the version, each installer with its SHA-256, and
 * the stable addresses the buttons use. Staging builds live under `/staging/` and are never shown.
 */

import { APP_LINKS, DESKTOP_DOWNLOADS, DOWNLOADS_URL } from "./site.function";

export type DesktopOs = "macos" | "windows" | "linux";

export interface DesktopInstaller {
  os: DesktopOs;
  name: string;
  url: string;
  /** Lower-case hex SHA-256 of the file. */
  sha256?: string;
}

export interface DesktopRelease {
  version: string;
  installers: DesktopInstaller[];
}

const OS_ORDER: readonly DesktopOs[] = ["macos", "windows", "linux"];
const isOs = (v: unknown): v is DesktopOs => OS_ORDER.includes(v as DesktopOs);

/**
 * `/release.json` as the page uses it. Anything that is not the expected shape is dropped, and
 * so is any file that is not on our download host: the page never links anywhere else.
 */
export function parseRelease(
  json: unknown,
  host: string = DOWNLOADS_URL,
): DesktopRelease | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  const { version, installers } = json as { version?: unknown; installers?: unknown };
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+/.test(version)) return undefined;
  if (!Array.isArray(installers)) return undefined;
  const files: DesktopInstaller[] = [];
  for (const raw of installers as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue;
    const f = raw as { os?: unknown; name?: unknown; url?: unknown; sha256?: unknown };
    if (!isOs(f.os) || typeof f.name !== "string" || typeof f.url !== "string") continue;
    if (!f.url.startsWith(`${host}/`)) continue;
    const sha256 =
      typeof f.sha256 === "string" && /^[0-9a-f]{64}$/i.test(f.sha256)
        ? f.sha256.toLowerCase()
        : undefined;
    files.push({ os: f.os, name: f.name, url: f.url, sha256 });
  }
  files.sort((a, b) => OS_ORDER.indexOf(a.os) - OS_ORDER.indexOf(b.os));
  return files.length ? { version, installers: files } : undefined;
}

/**
 * The release manifest as the download host serves it, fetched at most hourly (ISR): the one
 * request every reader of `/release.json` shares (boundary crossing A3 of
 * `cbc6fc6270:docs/plans/landing-boundaries-2026-11-17.md`). Any failure answers `undefined`.
 */
export async function getReleaseManifest(): Promise<unknown> {
  try {
    const res = await fetch(DESKTOP_DOWNLOADS.manifest, {
      next: { revalidate: 3600, tags: ["desktop-release"] },
      headers: { accept: "application/json" },
    });
    return res.ok ? await res.json() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The manifest's date and file sizes: `publishedAt` when it is a date, and each installer's
 * `size` in bytes by file name when it is a positive number.
 */
export function parseReleaseExtras(json: unknown): {
  publishedAt?: string;
  sizes: Record<string, number>;
} {
  const sizes: Record<string, number> = {};
  if (typeof json !== "object" || json === null) return { sizes };
  const { publishedAt, installers } = json as { publishedAt?: unknown; installers?: unknown };
  if (Array.isArray(installers))
    for (const raw of installers as unknown[]) {
      const f = (raw ?? {}) as { name?: unknown; size?: unknown };
      if (typeof f.name === "string" && typeof f.size === "number" && f.size > 0)
        sizes[f.name] = f.size;
    }
  return {
    publishedAt:
      typeof publishedAt === "string" && !Number.isNaN(Date.parse(publishedAt))
        ? publishedAt
        : undefined,
    sizes,
  };
}

/**
 * One file's size from `parseReleaseExtras().sizes`, own keys only: the manifest is a plain object
 * and a file named `toString` or `constructor` must not read an inherited function (it would print
 * "NaN MB").
 */
export function installerSize(
  sizes: Readonly<Record<string, number>> | undefined,
  name: string,
): number | undefined {
  return sizes && Object.hasOwn(sizes, name) ? sizes[name] : undefined;
}

/**
 * The newest production release. Any failure (no release yet, the host unreachable) answers
 * `undefined` and the page shows its "coming soon" copy instead of failing to render.
 */
export async function getDesktopRelease(): Promise<DesktopRelease | undefined> {
  return parseRelease(await getReleaseManifest());
}

/** The four places Academorix installs from. */
export type AppPlatform = "mac" | "windows" | "ios" | "android";
export const APP_PLATFORMS: readonly AppPlatform[] = ["mac", "windows", "ios", "android"];

/** One link per platform; `undefined` = nothing to download yet (the button says so). */
export type DownloadLinks = Partial<Record<AppPlatform, string>>;

/**
 * The installer a "Download for Mac / Windows" button opens: the stable address, once the
 * release has that platform (the universal `.dmg`; a Windows x64 installer, which also runs on
 * Arm). Until then there is nothing to link, and the button says "Coming soon".
 */
export function primaryInstallers(release: DesktopRelease | undefined): {
  mac?: string;
  windows?: string;
} {
  const files = release?.installers ?? [];
  const has = (os: DesktopOs, test: (name: string) => boolean) =>
    files.some((f) => f.os === os && test(f.name));
  return {
    mac: has("macos", (n) => n.endsWith(".dmg")) ? DESKTOP_DOWNLOADS.mac : undefined,
    windows: has("windows", (n) => n.endsWith("-setup.exe") && !/arm64/i.test(n))
      ? DESKTOP_DOWNLOADS.windows
      : undefined,
  };
}

/** Every download link the site shows, from `APP_LINKS` and the newest desktop release. */
export async function getDownloadLinks(): Promise<DownloadLinks> {
  const { mac, windows } = APP_LINKS.desktop;
  const release = mac && windows ? undefined : primaryInstallers(await getDesktopRelease());
  return {
    mac: mac ?? release?.mac,
    windows: windows ?? release?.windows,
    ios: APP_LINKS.appStore,
    android: APP_LINKS.googlePlay,
  };
}
