/**
 * Presentation tool → draft mode. `defineEnableDraftMode` validates the preview secret the
 * Studio mints (so this cannot be switched on by guessing a URL) and redirects to the page.
 * Needs `SANITY_API_READ_TOKEN` (a Viewer token, set by a human); without it draft mode stays
 * off and this route answers 404.
 */
import { defineEnableDraftMode } from "next-sanity/draft-mode";

import { client } from "@/src/functions/sanity/client.function";
import { readToken } from "@/src/functions/sanity/env.function";

export async function GET(request: Request) {
  const token = readToken();
  if (!token) return new Response("Draft mode is not configured.", { status: 404 });
  const { GET: enable } = defineEnableDraftMode({ client: client.withConfig({ token }) });
  return enable(request);
}
