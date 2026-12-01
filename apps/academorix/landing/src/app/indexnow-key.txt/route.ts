import { indexNowKeyFile } from "@/src/functions/marketing/indexnow.function";
import { SITE_URL } from "@/src/functions/marketing/site.function";

/** Prerendered with the build: the key depends only on this build's site origin. */
export const dynamic = "force-static";

/**
 * `/indexnow-key.txt` (ACA-2874 item 2): the IndexNow key of this site as plain text, named as
 * `keyLocation` by every post-deploy submission so the engines can check it came from the site's
 * owner. The key is a public verification token derived from the host (`src/functions/marketing/indexnow.function.ts`), not a
 * secret. An invalid site origin answers a plain 404.
 */
export function GET(): Response {
  const file = indexNowKeyFile(SITE_URL);
  if (!file) return new Response(null, { status: 404 });
  return new Response(file.body, { headers: file.headers });
}
