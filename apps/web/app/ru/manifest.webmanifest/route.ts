import { webManifest } from "@/lib/marketing/web-app";

/**
 * Russian web app manifest (`/ru/manifest.webmanifest`): `lang="ru"` and `/ru` as its start
 * URL. `app/manifest.ts` only serves the site root, so the locale gets its own route;
 * `siteMetadata("ru")` links it.
 */
export async function GET() {
  return Response.json(await webManifest("ru"), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
