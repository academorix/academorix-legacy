/**
 * `/.well-known/assetlinks.json` — Android's Digital Asset Links: lets the app
 * (app.academorix.mobile; apps/academorix/mobile app.json) open share links (`/s/*`), magic sign-in links
 * (`/auth/magic`) and join links as verified App Links, and share sign-in credentials with
 * academorix.com (passkeys, saved passwords).
 *
 * The fingerprints are the SHA-256 of the certificates that sign the app — the Play App Signing
 * key and the upload key — from `ANDROID_CERT_SHA256` (comma-separated `AB:CD:…`; public values,
 * a Worker var, not a secret). Unset or no valid value ⇒ 404: Android then simply doesn't verify
 * the links, which is better than publishing a wrong certificate.
 */
const PACKAGE = "app.academorix.mobile";
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

// Read per request, so setting the var on the Worker takes effect without a rebuild.
export const dynamic = "force-dynamic";

function fingerprints(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => FINGERPRINT.test(s));
}

export function GET(): Response {
  const certs = fingerprints(process.env.ANDROID_CERT_SHA256);
  if (certs.length === 0) return new Response("Not found", { status: 404 });
  const target = {
    namespace: "android_app",
    package_name: PACKAGE,
    sha256_cert_fingerprints: certs,
  };
  return Response.json(
    [
      {
        relation: [
          "delegate_permission/common.handle_all_urls",
          "delegate_permission/common.get_login_creds",
        ],
        target,
      },
    ],
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
