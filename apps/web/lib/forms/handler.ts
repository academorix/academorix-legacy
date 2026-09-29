/**
 * The one POST handler behind `/api/forms/{demo,waitlist,dpa}`:
 * size cap → rate limit (per client, per form) → JSON → zod → honeypot → deliver.
 *
 * Responses: `200 { ok: true }` · `400 { ok: false, errors }` · `413` · `415` · `429` with
 * `Retry-After` · `502` (Resend failed) · `503` (email not configured in production).
 * A filled honeypot gets the same `200` as a real submission, so a bot learns nothing.
 */
import { createHash, randomUUID } from "node:crypto";

import { deliver } from "./deliver";
import { rateLimit } from "./rate-limit";
import { zodIssuesToFieldErrors } from "@academorix/forms";

import { FORM_SCHEMAS, HONEYPOT, type FormKind, type FormValues } from "./schemas";

const MAX_BYTES = 16_384;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** A hashed client key: the raw address never leaves this function. */
function clientKey(req: Request, kind: FormKind): string {
  const ip =
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  return createHash("sha256").update(`${kind}:${ip}`).digest("hex").slice(0, 32);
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

    const ref = randomUUID().slice(0, 8);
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

    const result = await deliver(kind, parsed.data as FormValues<typeof kind>, ref);
    if (result === "failed") return json({ ok: false, error: "delivery_failed" }, 502);
    if (result === "unconfigured") return json({ ok: false, error: "unavailable" }, 503);
    return json({ ok: true, delivered: result === "sent" });
  };
}
