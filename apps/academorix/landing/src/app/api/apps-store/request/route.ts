import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import { storeOpen } from "@/src/functions/apps-store/hosts.function.mjs";
import {
  answerOf,
  fieldErrors,
  memberCall,
  parseStoreRequest,
  publicCall,
  sessionContextOf,
  sessionCookies,
  type BackendCall,
} from "@/src/functions/apps-store/request.function";
import { edgeForwardHeaders } from "@/src/functions/edge-headers.function";

/*
 * The Apps store's request route (ACA-2607; apps/academorix/docs/src/internal/standards/ui.md "Request an app"). Server only: the
 * dialog talks to this route; this route talks to the support service (`src/functions/apps-store/request.function.ts`).
 *
 *   GET  /api/apps-store/request   { signedIn, email?, academy? } — the dialog's academy row and email,
 *                                  read from `GET /identity/me` with the session cookie only
 *   POST /api/apps-store/request   { tool, purpose, email, source, locale, withAcademy, idempotencyKey }
 *                                  → { ok, reference } | 400 { errors } | 429 + Retry-After | 404 | 502
 *
 * A signed-in visitor's request goes to the member door with their session cookie (the server takes
 * the user and the academy from the session); a signed-out one's, or one whose session the API does
 * not accept, to the public door with no cookie. The tenant is never part of a request. Closed where
 * the store is closed (production until the owner opens it). Nothing is stored or logged here beyond
 * a status code.
 */

export const dynamic = "force-dynamic";

function apiOrigin(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

const open = () => storeOpen(process.env.NEXT_PUBLIC_APP_ENV);

async function send(call: BackendCall): Promise<Response | null> {
  try {
    return await fetch(call.url, {
      method: "POST",
      // A redirect must never carry the cookie or the proof to another host.
      redirect: "manual",
      headers: call.headers,
      body: JSON.stringify(call.body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return null;
  }
}

export async function GET(req: Request): Promise<Response> {
  const origin = apiOrigin();
  const cookie = sessionCookies(req.headers.get("cookie"));
  if (!open() || !origin || !cookie) return json({ signedIn: false });
  try {
    const r = await fetch(`${origin}/identity/me`, {
      headers: { Cookie: cookie },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!r.ok) return json({ signedIn: false });
    return json(sessionContextOf(await r.json().catch(() => null)));
  } catch {
    return json({ signedIn: false });
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!open()) return json({ error: "unavailable" }, 404);
  const origin = apiOrigin();
  if (!origin) return json({ error: "unavailable" }, 503);
  const parsed = parseStoreRequest(await req.json().catch(() => null));
  if (parsed.kind === "invalid") return json({ errors: fieldErrors(parsed.problems) }, 400);
  // A bot that filled the honeypot is told it worked; nothing is sent anywhere.
  if (parsed.kind === "trap") return json({ ok: true });

  const cookie = sessionCookies(req.headers.get("cookie"));
  let res: Response | null = null;
  if (cookie) {
    // Our Worker's proof and the visitor's address, so the per-network limit counts this visitor.
    res = await send(memberCall(origin, parsed, cookie, await edgeForwardHeaders()));
    // The API did not accept the session (signed out elsewhere, expired): send it signed out.
    if (res?.status === 401) res = null;
  }
  if (!res) {
    // Only the edge-set address: a client's own X-Forwarded-For is never read (it can be spoofed).
    const ip = req.headers.get("cf-connecting-ip")?.trim() ?? "unknown";
    res = await send(publicCall(origin, parsed.request, ip, process.env.EDGE_WORKER_SHARED_SECRET));
  }
  if (!res) return json({ error: "delivery_failed" }, 502);
  const answer = answerOf(
    res.status,
    await res.json().catch(() => null),
    Number(res.headers.get("Retry-After")),
  );
  return json(
    answer.body,
    answer.status,
    answer.retryAfter ? { "Retry-After": String(answer.retryAfter) } : {},
  );
}
