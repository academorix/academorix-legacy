/**
 * The one POST handler behind `/api/forms/{demo,waitlist,dpa,beta}`:
 * size cap → rate limit (per client, per form) → JSON → zod → honeypot → deliver.
 *
 * Responses: `200 { ok: true }` · `400 { ok: false, errors }` · `413` · `415` · `429` with
 * `Retry-After` · `502` (Resend failed) · `503` (email not configured in production). Before a
 * 502 / 503 the submission is handed to the backend (`./persist.ts`), which keeps it and retries
 * the email; when it accepts, the visitor gets `200 { ok: true, delivered: false }`.
 * A filled honeypot gets the same `200` as a real submission, so a bot learns nothing.
 */
import { createHash, randomUUID } from "node:crypto";

import { deliver } from "./deliver";
import { persistLead } from "./persist";
import { rateLimit } from "./rate-limit";
import { zodIssuesToFieldErrors } from "@academorix/forms";

import { FORM_SCHEMAS, HONEYPOT, type FormKind, type FormValues } from "./schemas";

const MAX_BYTES = 16_384;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function clientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/** A hashed client key: the raw address is never stored. */
function clientKey(req: Request, kind: FormKind): string {
  return createHash("sha256")
    .update(`${kind}:${clientIp(req)}`)
    .digest("hex")
    .slice(0, 32);
}

export function formHandler(kind: FormKind) {
  return async function POST(req: Request): Promise<Response> {
    if (!req.headers.get("content-type")?.includes("application/json")) {
      return json({ ok: false, error: "unsupported_media_type" }, 415);
    }
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) {
      return json({ ok: false, error: "too_large" }, 413);
    }
    const limit = rateLimit(clientKey(req, kind));
    if (!limit.ok) {
      return json({ ok: false, error: "rate_limited" }, 429, {
        "Retry-After": String(limit.retryAfter),
      });
    }

    const raw = await req.text();
    if (raw.length > MAX_BYTES) return json({ ok: false, error: "too_large" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ ok: false, error: "invalid_json" }, 400);
    }

    const id = randomUUID();
    const ref = id.slice(0, 8);
    if (
      body &&
      typeof body === "object" &&
      String((body as Record<string, unknown>)[HONEYPOT] ?? "") !== ""
    ) {
      console.warn(`[forms] ${kind} ${ref}: dropped (honeypot)`);
      return json({ ok: true });
    }

    const parsed = FORM_SCHEMAS[kind].safeParse(body);
    if (!parsed.success)
      return json(
        { ok: false, error: "invalid", errors: zodIssuesToFieldErrors(parsed.error.issues) },
        400,
      );

    const values = parsed.data as FormValues<typeof kind>;
    const result = await deliver(kind, values, ref);
    if (result === "failed" || result === "unconfigured") {
      // Not emailed: the backend keeps it and retries, so the visitor's request is not lost.
      if (await persistLead(kind, values, id, clientIp(req)))
        return json({ ok: true, delivered: false });
      if (result === "failed") return json({ ok: false, error: "delivery_failed" }, 502);
      return json({ ok: false, error: "unavailable" }, 503);
    }
    return json({ ok: true, delivered: result === "sent" });
  };
}
