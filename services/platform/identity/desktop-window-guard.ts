import type { BetterAuthPlugin } from "better-auth";

import { desktopWindowRefusalBody, desktopWindowRefused } from "./desktop-sign-in-rule";
import { authTrustedOrigins } from "./sign-in-hosts";

/*
 * A desktop app's own window never signs in by posting to `/auth/*` (ACA-1201). The Electron
 * staging build did: its in-window form posted from `app://console`, which no environment trusts,
 * and the owner was told "wrong password". The app signs in through the system browser
 * (`desktop-sign-in.ts`); this guard makes the refusal say so.
 *
 * It runs as Better Auth's `onRequest`, before routing and before any body is read, so the answer
 * is the same for every content type Better Auth would otherwise parse (JSON,
 * `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`, none) and every
 * route, known or not. It never lets anything through that Better Auth's own origin check would
 * refuse: it only answers earlier, with the real cause (403, `SIGN_IN_WITH_BROWSER`). Safe
 * methods pass on to Better Auth as before. It reads only the method and the `Origin` header;
 * nothing is logged.
 */

/** The 403 a desktop window gets from `/auth/*` (exported for tests). */
export function desktopWindowRefusal(): Response {
  return new Response(JSON.stringify(desktopWindowRefusalBody()), {
    status: 403,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** Better Auth plugin: a desktop window's sign-in attempt is told to use the browser. */
export function desktopWindowGuardPlugin(
  trusted: () => readonly string[] = authTrustedOrigins,
): BetterAuthPlugin {
  return {
    id: "academorix-desktop-window-guard",
    onRequest: async (request) => {
      if (!desktopWindowRefused(request.method, request.headers.get("origin"), trusted())) return;
      return { response: desktopWindowRefusal() };
    },
  };
}
