/**
 * `/.well-known/apple-app-site-association` — lets the iOS app (team X9L33G82W3, bundle
 * app.academorix.mobile; apps/mobile app.json) open share links (`/s/*`), magic sign-in links
 * (`/auth/magic*`) and join links (`/join/*`), and use passkeys whose
 * relying party is academorix.com (docs/adr/0005, docs/MOBILE-RELEASE.md step 8). Served as JSON,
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
              // Share links (components/share/share-route.tsx), in every locale.
              { "/": "/s/*" },
              { "/": "/ar/s/*" },
              { "/": "/ru/s/*" },
              // The mobile app's magic-link emails (apps/mobile lib/magic-link.ts).
              { "/": "/auth/magic*" },
              // Academy join links.
              { "/": "/join/*" },
            ],
          },
        ],
      },
      webcredentials: { apps: [APP_ID] },
    },
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
