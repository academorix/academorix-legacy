/**
 * `/.well-known/apple-app-site-association` — lets the iOS app (team X9L33G82W3, bundle
 * app.academorix.mobile; apps/academorix/mobile app.json) open share links (`/s/*`), magic sign-in links
 * (`/auth/magic*`), join links (`/join/*`), invoice pay links (`/pay/inv_*`) and sign links
 * (`/documents/sign/*`), and use passkeys whose
 * relying party is academorix.com (apps/academorix/docs/src/internal/adr/0005, apps/academorix/docs/src/internal/runbooks/mobile-release.md step 8). Served as JSON,
 * no redirect, no extension, as Apple requires.
 */
const APP_ID = "X9L33G82W3.app.academorix.mobile";

export const dynamic = "force-static";

export function GET(): Response {
  return Response.json(
    {
      applinks: {
        details: [
          {
            appIDs: [APP_ID],
            components: [
              // Share links (src/components/share/share-route.tsx), in every locale.
              { "/": "/s/*" },
              { "/": "/ar/s/*" },
              { "/": "/ru/s/*" },
              // The mobile app's magic-link emails (apps/academorix/mobile lib/magic-link.ts).
              { "/": "/auth/magic*" },
              // Family invites and academy join links (src/components/join/join-route.tsx).
              // ACA-2952 / ACA-2990 (F18): the fragment form (`/join#token=…`) opens the app too, in every locale
              // (Android: app.json intent filters, `path` for the bare page and `pathPrefix` for the rest).
              { "/": "/join" },
              { "/": "/ar/join" },
              { "/": "/ru/join" },
              { "/": "/join/*" },
              { "/": "/ar/join/*" },
              { "/": "/ru/join/*" },
              // Pay and sign links, matching the app's own routes (app/pay/[invoiceId],
              // app/documents/sign/[id]). Only invoice ids (`inv_…`) open the app: a hosted
              // payment-link token (`/pay/<token>`, row 2.59) is paid on the web.
              { "/": "/pay/inv_*" },
              { "/": "/documents/sign/*" },
            ],
          },
        ],
      },
      webcredentials: { apps: [APP_ID] },
    },
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
