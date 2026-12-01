import {
  apiOrigin,
  BACKEND_ASK,
  BACKEND_STATUS,
  forwardHeaders,
  readAskBody,
  relayAnswer,
  relayStatus,
} from "@/src/functions/assistant-proxy.mjs";

/*
 * The Help Centre Assistant's route (ACA-2732): the browser asks this site (the page's own origin,
 * so the Content-Security-Policy keeps `connect-src 'self'`), and this route asks the backend
 * (`ACADEMORIX_API_URL`, a wrangler.jsonc var per environment) with the question and language
 * only. Nothing is stored here, and the visitor's credentials never reach it (the Worker entry
 * drops them, lib/edge.mjs). Pure parts: lib/assistant-proxy.mjs.
 *
 *   GET  /api/assistant   { enabled, turnstileSiteKey? } — the entry points show only when the
 *                         backend says so; the public Turnstile site key only while it asks the
 *                         check (ACA-2952)
 *   POST /api/assistant   { question, locale, turnstileToken? } → { outcome, answer, sources, aiGenerated }
 */

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export async function GET(): Promise<Response> {
  const origin = apiOrigin(process.env.ACADEMORIX_API_URL);
  if (!origin) return json({ enabled: false });
  try {
    const r = await fetch(`${origin}${BACKEND_STATUS}`, { cache: "no-store", redirect: "manual" });
    return json(relayStatus(r.ok, await r.json().catch(() => ({}))));
  } catch {
    return json({ enabled: false });
  }
}

export async function POST(req: Request): Promise<Response> {
  const origin = apiOrigin(process.env.ACADEMORIX_API_URL);
  if (!origin) return json({ code: "not_found" }, 404);
  const ask = readAskBody(await req.json().catch(() => null));
  if (!ask) return json({ code: "invalid_argument" }, 400);
  try {
    const r = await fetch(`${origin}${BACKEND_ASK}`, {
      method: "POST",
      headers: forwardHeaders(
        req.headers.get("cf-connecting-ip"),
        process.env.EDGE_WORKER_SHARED_SECRET,
      ),
      body: JSON.stringify(ask),
      cache: "no-store",
      // A redirect must never carry the visitor's address or the proof to another host.
      redirect: "manual",
    });
    const relayed = relayAnswer(r.status, await r.json().catch(() => ({})));
    return json(relayed.body, relayed.status);
  } catch {
    return json({ code: "unavailable" }, 503);
  }
}
