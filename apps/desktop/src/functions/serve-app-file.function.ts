// Academorix file contract:
// Purpose: maps an app://console request to a file of the bundled console, refusing traversal, with the SPA fallback.
// Boundary: pure path logic; the protocol handler reads the file and sets the headers (boot/register-app-protocol).
// Runtime: Electron main process.
// Governing contract: ADR 0251 (files from the asar through protocol.handle; file:// never loaded); apps/desktop/README.md.

import { posix, sep } from "node:path";

import { APP_HOST, APP_PROTOCOL } from "../constants/origin.constant.ts";
import { hasControlOrBackslash } from "./classify-link.function.ts";

export type AppFile = { kind: "file"; relative: string } | { kind: "refused" };

/**
 * The file under the console's dist for `requestUrl`. A path with no extension in its last
 * segment is a console route and gets `index.html`. `..`, an encoded traversal, a backslash, a
 * control character, an absolute or protocol-relative path, another host or scheme: refused.
 */
export function appFileFor(requestUrl: string): AppFile {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return { kind: "refused" };
  }
  if (url.protocol !== `${APP_PROTOCOL}:` || url.host !== APP_HOST) return { kind: "refused" };
  let path: string;
  try {
    path = decodeURIComponent(url.pathname || "/");
  } catch {
    return { kind: "refused" };
  }
  if (!path.startsWith("/") || path.startsWith("//") || hasControlOrBackslash(path))
    return { kind: "refused" };
  const segments = path.split("/").filter(Boolean);
  if (segments.some((s) => s === ".." || s === ".")) return { kind: "refused" };
  const relative = posix.normalize(segments.join("/"));
  if (relative.startsWith("..") || posix.isAbsolute(relative)) return { kind: "refused" };
  const last = segments.at(-1) ?? "";
  if (!last || !last.includes(".")) return { kind: "file", relative: "index.html" };
  return { kind: "file", relative };
}

/** Whether `absolute` (a resolved file path) is inside `root`; the handler's last check. */
export const insideRoot = (absolute: string, root: string): boolean =>
  absolute.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);

const TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  mp3: "audio/mpeg",
  wasm: "application/wasm",
  txt: "text/plain; charset=utf-8",
  map: "application/json; charset=utf-8",
};

/** The Content-Type for a bundled file (octet-stream for anything unknown, never sniffed). */
export function contentTypeOf(relative: string): string {
  const ext = relative.split(".").at(-1)?.toLowerCase() ?? "";
  return Object.hasOwn(TYPES, ext)
    ? (TYPES[ext] ?? "application/octet-stream")
    : "application/octet-stream";
}
