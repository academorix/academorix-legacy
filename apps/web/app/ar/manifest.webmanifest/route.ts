import { webManifest } from "@/lib/marketing/web-app";

/**
 * Arabic web app manifest (`/ar/manifest.webmanifest`): Arabic name, `lang="ar"`, `dir="rtl"`
 * and `/ar` as its start URL. `app/manifest.ts` only serves the site root, so the Arabic
 * locale gets its own route; `siteMetadata("ar")` links it.
 */
export async function GET() {
  return Response.json(await webManifest("ar"), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
