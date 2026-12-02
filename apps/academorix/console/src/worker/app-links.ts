// The Academorix phone app's link files on the sign-in host (ACA-2726). An outside assistant sends
// the person to the OAuth consent page, `https://auth.<apex>/oauth/authorize?…`; on a phone with
// the app these files let iOS and Android open that one path in the app, whose "Connect an outside
// assistant" sheet is the consent screen (apps/academorix/mobile src/app/ai/connect.tsx, src/functions/oauth-connect.function.ts).
// Without the app, or where the files can't be verified, the browser shows the web consent page
// as before (apps/academorix/console/src/routes/oauth-authorize.tsx). Nothing else on this host opens the app.
//
//   GET /.well-known/apple-app-site-association   team X9L33G82W3, bundle app.academorix.mobile
//   GET /.well-known/assetlinks.json              app.academorix.mobile, the signing certificates
//                                                 from ANDROID_CERT_SHA256 (public values, a Worker
//                                                 var); unset or no valid value = 404
//
// Served only on the sign-in host (`auth.<apex>`), as JSON with no redirect, as Apple requires;
// the same team, bundle and certificate source as the landing's files (apps/academorix/landing app/.well-known).

import { authHost } from "./hosts.ts";

export const APPLE_APP_ID = "X9L33G82W3.app.academorix.mobile";
export const ANDROID_PACKAGE = "app.academorix.mobile";
/** The one path on the sign-in host that opens the app. */
export const APP_LINK_PATH = "/oauth/authorize";

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const HEADERS = { "cache-control": "public, max-age=3600" };

/** The valid SHA-256 certificate fingerprints in a comma-separated `AB:CD:…` list. */
export function certFingerprints(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => FINGERPRINT.test(s));
}

/** The link file for this request on the sign-in host; null for any other host or path. */
export function appLinks(
  url: URL,
  apex: string,
  androidCerts: string | undefined,
): Response | null {
  if (!apex || url.hostname.toLowerCase() !== authHost(apex)) return null;
  if (url.pathname === "/.well-known/apple-app-site-association")
    return Response.json(
      {
        applinks: {
          details: [{ appIDs: [APPLE_APP_ID], components: [{ "/": APP_LINK_PATH }] }],
        },
      },
      { headers: HEADERS },
    );
  if (url.pathname === "/.well-known/assetlinks.json") {
    const certs = certFingerprints(androidCerts);
    if (certs.length === 0) return new Response("Not found", { status: 404 });
    return Response.json(
      [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: ANDROID_PACKAGE,
            sha256_cert_fingerprints: certs,
          },
        },
      ],
      { headers: HEADERS },
    );
  }
  return null;
}
