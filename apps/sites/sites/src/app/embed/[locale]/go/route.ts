/**
 * A press on a widget's booking button (`/~embed/go?to=&w=&key=&p=`, rewritten here by
 * next.config.mjs like every `/~embed/…` address): counted on the embedding site ("pressed Book a
 * place", EmbedUsage) and answered with a 302 to the academy's own page on this same host. Only a
 * path on this site is followed (src/functions/embed.function.ts `embedGoOf`), never another host. The count carries
 * the site host, the key, the widget and the embedding origin: nothing about the visitor. Off (a
 * 404) unless SITES_WIDGETS=on, like the frames.
 */
import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { NextRequest } from "next/server";

import { edgeOf, embedGoOf, reportEmbedView, widgetsOn } from "@/src/functions/embed.function";
import { normalizeHost } from "@/src/functions/site-url.function";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(req: NextRequest): Promise<Response> {
  if (!widgetsOn(process.env.SITES_WIDGETS))
    return new Response("Not found.", { status: 404, headers: NO_STORE });
  const url = new URL(req.url);
  const go = embedGoOf(url.searchParams);
  const host = normalizeHost(req.headers.get("host"));
  if (!go || !host) return new Response("Not found.", { status: 404, headers: NO_STORE });
  if (go.count) {
    const mode = resolveApiMode(
      process.env.ACADEMORIX_API_URL,
      undefined,
      resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
    );
    if (mode.mode === "http")
      await reportEmbedView(
        mode.baseURL,
        { host, ...go.count, event: "book" },
        undefined,
        edgeOf(req, {
          EDGE_WORKER_SHARED_SECRET: process.env.EDGE_WORKER_SHARED_SECRET,
          SITES_FORMS_TOKEN: process.env.SITES_FORMS_TOKEN,
        }),
      );
  }
  // Relative to this host: the browser stays on the academy's own site.
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: go.to } });
}
