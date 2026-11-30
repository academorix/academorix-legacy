import type { MetadataRoute } from "next";

import { webManifest } from "@/src/functions/marketing/web-app.function";

/** English web app manifest (`/manifest.webmanifest`); the Arabic one is `app/ar/manifest.webmanifest`. */
export default function manifest(): Promise<MetadataRoute.Manifest> {
  return webManifest("en");
}
