// Academorix file contract:
// Purpose: serves the bundled console on app://console: the file (or index.html for a route), its type and our CSP.
// Boundary: answers from the renderer folder inside the app only; a refused path answers 404, never a file outside it.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (privileged app:// scheme, protocol.handle, file:// never loaded); README "Hardening".

import { resolve } from "node:path";

import { appFileFor, contentTypeOf, insideRoot } from "../functions/serve-app-file.function.ts";

export interface FileReader {
  /** The file's bytes, or null when it does not exist. */
  read(absolute: string): Promise<Uint8Array | null>;
}

export interface AppResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array | null;
}

/** The answer to one app://console request (main wraps it in a Response). */
export async function answerAppRequest(
  requestUrl: string,
  root: string,
  csp: string,
  files: FileReader,
): Promise<AppResponse> {
  const notFound: AppResponse = {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
    body: null,
  };
  const file = appFileFor(requestUrl);
  if (file.kind === "refused") return notFound;
  const absolute = resolve(root, file.relative);
  if (!insideRoot(absolute, resolve(root))) return notFound;
  const body = await files.read(absolute);
  if (!body) return notFound;
  return {
    status: 200,
    headers: {
      "Content-Type": contentTypeOf(file.relative),
      "Content-Security-Policy": csp,
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
    },
    body,
  };
}
