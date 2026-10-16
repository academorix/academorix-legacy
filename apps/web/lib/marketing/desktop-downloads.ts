/*
 * The desktop app's download list (docs/adr/0025, backlog 3D.13). The desktop release workflow
 * (`.github/workflows/desktop-release.yml`) publishes `downloads.json` next to the installers on
 * the release host (GitHub Releases) before it promotes a production release, so the landing reads
 * the latest one from `releases/latest/download/downloads.json` (`NEXT_PUBLIC_DESKTOP_DOWNLOADS_URL`
 * points a build somewhere else, e.g. the staging release). When the file is missing or malformed
 * the section simply isn't shown. Only https links on the release host's own origin are accepted,
 * so a tampered manifest can't point a download button elsewhere.
 */

/** The production channel's list: the release host and repository of ADR 0022. */
export const DEFAULT_DESKTOP_DOWNLOADS_URL =
  "https://github.com/figentra/academorix/releases/latest/download/downloads.json";

export interface DesktopFile {
  os: "macos" | "windows" | "linux";
  /** "Apple silicon + Intel (.dmg)", "x64 (.msi)" … — the file kind, written by the workflow. */
  kind: string;
  url: string;
  /** Lowercase hex SHA-256 of the file. */
  sha256: string;
  bytes: number;
  /** Detached GPG signature (`<file>.asc`) when the release has one (Linux files). */
  signature?: string;
}

export interface DesktopDownloads {
  version: string;
  files: readonly DesktopFile[];
}

const OS = new Set(["macos", "windows", "linux"]);
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** A parsed manifest, or null when anything about it is off. `origin` is the manifest's own origin. */
export function parseDesktopDownloads(
  raw: unknown,
  origins: readonly string[],
): DesktopDownloads | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as { version?: unknown; files?: unknown };
  if (typeof r.version !== "string" || !SEMVER.test(r.version) || !Array.isArray(r.files))
    return null;
  const files: DesktopFile[] = [];
  for (const f of r.files as unknown[]) {
    if (typeof f !== "object" || f === null) return null;
    const x = f as Record<string, unknown>;
    if (typeof x.os !== "string" || !OS.has(x.os)) return null;
    if (typeof x.kind !== "string" || x.kind.length > 60) return null;
    if (typeof x.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(x.sha256)) return null;
    if (typeof x.bytes !== "number" || !Number.isFinite(x.bytes) || x.bytes <= 0) return null;
    if (typeof x.url !== "string") return null;
    let u: URL;
    try {
      u = new URL(x.url);
    } catch {
      return null;
    }
    if (u.protocol !== "https:" || !origins.includes(u.origin)) return null;
    let signature: string | undefined;
    if (x.signature !== undefined) {
      if (typeof x.signature !== "string") return null;
      try {
        const sig = new URL(x.signature);
        if (sig.protocol !== "https:" || !origins.includes(sig.origin)) return null;
        signature = sig.toString();
      } catch {
        return null;
      }
    }
    files.push({
      os: x.os as DesktopFile["os"],
      kind: x.kind,
      url: u.toString(),
      sha256: x.sha256,
      bytes: x.bytes,
      ...(signature ? { signature } : {}),
    });
  }
  return files.length ? { version: r.version, files } : null;
}

/** The manifest from the build environment's URL (revalidated hourly), or null. */
export async function getDesktopDownloads(): Promise<DesktopDownloads | null> {
  const url = process.env.NEXT_PUBLIC_DESKTOP_DOWNLOADS_URL || DEFAULT_DESKTOP_DOWNLOADS_URL;
  if (!/^https:\/\/\S+$/.test(url)) return null;
  try {
    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (!res.ok) return null;
    // The installers live on the same host family as the manifest (github.com release assets
    // redirect to their own CDN, but the *links* in the manifest are github.com ones).
    return parseDesktopDownloads(await res.json(), [new URL(url).origin]);
  } catch {
    return null;
  }
}
