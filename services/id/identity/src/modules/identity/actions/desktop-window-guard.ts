import type { BetterAuthPlugin } from "better-auth";

import { desktopWindowRefusalBody, desktopWindowRefused } from "./desktop-sign-in-rule";
import { authTrustedOrigins } from "../../sign_in/functions/sign-in-hosts.function";

/*
 * A desktop app's own window never signs in by posting to `/auth/*` (ACA-2854). The Electron
 * staging build did: its in-window form posted from `app://console`, which no environment trusts,
 * and the owner was told "wrong password". The app signs in through the system browser
 * (`desktop-sign-in.ts`); this guard makes the refusal say so.
 *
 * It runs as Better Auth's `onRequest`, before routing and before any body is read, so the answer
 * is the same for every content type Better Auth would otherwise parse (JSON,
 * `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`, none) and every
 * route, known or not. It never lets anything through that Better Auth's own origin check would
 * refuse: it only answers earlier, with the real cause (403, `SIGN_IN_WITH_BROWSER`). Safe
 * methods pass on to Better Auth as before.
 *
 * A request already signed in with `Authorization: Bearer` and no cookie passes on too: that is
 * the installed Tauri console and the Electron app doing account actions after signing in through
 * the browser (revoke a session, two-factor, passkeys, unlink, phone verify, sign-out). Better
 * Auth checks the origin of such a request only on its sign-in, sign-up, magic-link and email-code
 * routes, where it refuses a desktop window itself, so these pass exactly as they did before this
 * guard.
 *
 * It reads only the method, the `Origin` header, whether a `Cookie` header is present and the
 * `Authorization` scheme; nothing is kept or logged.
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
      const refused = desktopWindowRefused(
        request.method,
        request.headers.get("origin"),
        trusted(),
        {
          authorization: request.headers.get("authorization"),
          hasCookie: request.headers.has("cookie"),
        },
      );
      if (!refused) return;
      return { response: desktopWindowRefusal() };
    },
  };
}
