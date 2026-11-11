/**
 * The desktop console's installers for `/download` (3D.13): the newest production release
 * `desktop-v<version>` that `.github/workflows/desktop-release.yml` publishes to GitHub Releases,
 * with the SHA-256 of each installer from the `SHA256SUMS-<os>.txt` files the same workflow uploads.
 * Staging builds are prereleases and never shown.
 */

import { APP_LINKS, DESKTOP_RELEASES_REPO } from "./site";

/** GitHub's releases API for the repository the desktop updater also reads (`tauri.conf.json`). */
export const DESKTOP_RELEASES_API = `https://api.github.com/repos/${DESKTOP_RELEASES_REPO}/releases`;

export type DesktopOs = "macos" | "windows" | "linux";

export interface DesktopInstaller {
  os: DesktopOs;
  name: string;
  url: string;
  /** Lower-case hex SHA-256, when the release has a checksum file listing it. */
  sha256?: string;
}

export interface DesktopRelease {
  version: string;
  installers: DesktopInstaller[];
}

interface GhAsset {
  name: string;
  browser_download_url: string;
}
export interface GhRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: GhAsset[];
}

/** Installer suffixes in the order shown; updater bundles (`.tar.gz`, `.sig`, `latest.json`) are left out. */
const INSTALLERS: readonly [DesktopOs, string][] = [
  ["macos", ".dmg"],
  ["windows", ".msi"],
  ["windows", "-setup.exe"],
  ["linux", ".AppImage"],
  ["linux", ".deb"],
  ["linux", ".rpm"],
];

/** `sha256sum` output (`<hex>  <name>`) → name → hex. */
export function parseSums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64}) [ *]?(.+)$/.exec(line.trim());
    if (m) out.set(m[2]!.trim(), m[1]!.toLowerCase());
  }
  return out;
}

/** The newest published production desktop release (GitHub lists newest first). */
export function pickRelease(releases: readonly GhRelease[]): GhRelease | undefined {
  return releases.find((r) => !r.draft && !r.prerelease && r.tag_name.startsWith("desktop-v"));
}

export function installersOf(
  release: GhRelease,
  sums: ReadonlyMap<string, string>,
): DesktopRelease {
  const installers: DesktopInstaller[] = [];
  for (const [os, suffix] of INSTALLERS) {
    for (const a of release.assets) {
      if (!a.name.endsWith(suffix)) continue;
      installers.push({ os, name: a.name, url: a.browser_download_url, sha256: sums.get(a.name) });
    }
  }
  return { version: release.tag_name.slice("desktop-v".length), installers };
}

/**
 * Fetched at most hourly (ISR). Any failure — no release yet, a private repository, rate limit —
 * answers `undefined` and the page shows its "coming soon" copy instead of failing to render.
 */
export async function getDesktopRelease(): Promise<DesktopRelease | undefined> {
  const opts = { next: { revalidate: 3600, tags: ["desktop-release"] } };
  try {
    const res = await fetch(`${DESKTOP_RELEASES_API}?per_page=30`, {
      ...opts,
      headers: { accept: "application/vnd.github+json" },
    });
    if (!res.ok) return undefined;
    const release = pickRelease((await res.json()) as GhRelease[]);
    if (!release) return undefined;
    const sums = new Map<string, string>();
    for (const a of release.assets) {
      if (!/^SHA256SUMS.*\.txt$/.test(a.name)) continue;
      const r = await fetch(a.browser_download_url, opts);
      if (r.ok) for (const [k, v] of parseSums(await r.text())) sums.set(k, v);
    }
    const out = installersOf(release, sums);
    return out.installers.length ? out : undefined;
  } catch {
    return undefined;
  }
}

/** The four places Academorix installs from. */
export type AppPlatform = "mac" | "windows" | "ios" | "android";
export const APP_PLATFORMS: readonly AppPlatform[] = ["mac", "windows", "ios", "android"];

/** One link per platform; `undefined` = nothing to download yet (the button says so). */
export type DownloadLinks = Partial<Record<AppPlatform, string>>;

/**
 * The installer a "Download for Mac / Windows" button opens: the universal `.dmg`; on Windows
 * the x64 setup program (it also runs on Arm), else the x64 `.msi`. Arm64 builds stay in the
 * full list with the checksums.
 */
export function primaryInstallers(release: DesktopRelease | undefined): {
  mac?: string;
  windows?: string;
} {
  const files = release?.installers ?? [];
  const x64 = files.filter((f) => f.os === "windows" && !/arm64/i.test(f.name));
  return {
    mac: files.find((f) => f.os === "macos")?.url,
    windows: (x64.find((f) => f.name.endsWith("-setup.exe")) ?? x64[0])?.url,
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
