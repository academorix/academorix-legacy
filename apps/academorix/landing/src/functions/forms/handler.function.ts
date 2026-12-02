/**
 * The one POST handler behind `/api/forms/{demo,dpa,beta,enterprise,contact,newsletter,oversight}`:
 * size cap → rate limit (per client network, per form) → JSON → honeypot → Turnstile (the contact
 * form only, while `CONTACT_TURNSTILE` is on; turnstile.ts) → zod → rate limit (per email, per
 * form) → deliver. Limits: edge binding + in-memory window (rate-limit.ts).
 *
 * Cloudflare Turnstile (ACA-2952 wave 2): a refusal answers `400 turnstile_required`,
 * `403 turnstile_failed` or `503 turnstile_unavailable` (fail closed); the token is never kept.
 *
 * Responses: `200 { ok: true, ref }` · `400 { ok: false, errors }` · `413` · `415` · `429` with
 * `Retry-After` · `502` (Resend failed) · `503` (email not configured in production). Before a
 * 502 / 503 the submission is handed to the backend (`./persist.function.ts`), which keeps it and retries
 * the email; when it accepts, the visitor gets `200 { ok: true, delivered: false }`. The contact
 * message and the newsletter sign-up have no backend kind (`EMAIL_ONLY_FORMS`): for them a failed
 * email is the 502 / 503 itself.
 * A filled honeypot gets the same `200` as a real submission, so a bot learns nothing.
 *
 * Every `200` carries `ref`, the request's short reference (8 hex, the first part of its id): the
 * same one the team email and the visitor's acknowledgement quote, so the page's done state can
 * show it (`src/components/land/sections/demo/submit.ts`). A honeypot hit gets a fresh random one of
 * the same shape, so its answer looks exactly like a real one.
 *
 * NL2: once a lead is accepted the visitor gets one acknowledgement, in the page's language —
 * from here when the team email was sent, else from the backend that took the lead (never both).
 * It runs after the response (`after`), so it never delays or fails the submission.
 *
 * CRM: with the landing's `CRM_HANDOFF` on (by default only when `ACADEMORIX_APP_ENV` is
 * production: `persist.ts`, `crmHandoffOn`), an emailed demo / DPA / Enterprise lead
 * is also handed to the backend after the response (`handOffLead`, `emailed: true`), which passes
 * it to the Twenty CRM only with our edge proof and while `marketing.crm.twenty` is on. A lead the
 * backend kept (the fallback above) reaches the CRM from there, under the same conditions. An
 * Enterprise enquiry reaches the backend as a demo lead (`persist.ts`, `backendLead`).
 */
import { createHash, randomUUID } from "node:crypto";

import { after } from "next/server";

import { PAGE_LOCALE_HEADER, pageLocale } from "./acknowledge.function";
import { acknowledge, deliver } from "./deliver.function";
import { handOffLead, persistLead } from "./persist.function";
import { EMAIL_RULE, edgeBinding, IP_RULE, limitBoth } from "./rate-limit.function";
import {
  checkFormTurnstile,
  TURNSTILE_ANSWERS,
  TURNSTILE_BODY_FIELD,
  withoutToken,
  type TurnstileEnv,
} from "./turnstile.function";
import { zodIssuesToFieldErrors } from "@academorix/forms";

import { FORM_SCHEMAS, HONEYPOT, type FormKind, type FormValues } from "./schemas.function";

const MAX_BYTES = 16_384;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

/**
 * The client address. On Cloudflare the edge sets `CF-Connecting-IP` (a client can't forge it
 * there); the other headers are for Node / dev.
 */
function clientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/** A hashed client key: the raw address is never stored. */
export function clientKey(req: Request, kind: FormKind): string {
  return `ip:${hash(`${kind}:${clientIp(req)}`)}`;
}

/** A hashed per-email key (case and spacing ignored). */
export const emailKey = (kind: FormKind, email: string) =>
  `email:${hash(`${kind}:${email.trim().toLowerCase()}`)}`;

/**
 * Run `task` once the response is sent (Next `after`, `waitUntil` on Workers). Outside a request
 * scope it runs now, unawaited. `task` never throws (`acknowledge` catches everything).
 */
function afterResponse(task: () => Promise<unknown>) {
  try {
    after(task);
  } catch {
    void task();
  }
}

const rateLimited = (retryAfter: number) =>
  json({ ok: false, error: "rate_limited" }, 429, { "Retry-After": String(retryAfter) });

export function formHandler(kind: FormKind) {
  return async function POST(req: Request): Promise<Response> {
    if (!req.headers.get("content-type")?.includes("application/json")) {
      return json({ ok: false, error: "unsupported_media_type" }, 415);
    }
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) {
      return json({ ok: false, error: "too_large" }, 413);
    }
    const binding = await edgeBinding();
    const limit = await limitBoth(clientKey(req, kind), IP_RULE, binding);
    if (!limit.ok) return rateLimited(limit.retryAfter);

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
      // Never the dropped id itself: a fresh reference, shaped like a real one.
      return json({ ok: true, ref: randomUUID().slice(0, 8) });
    }

    // ACA-2952 wave 2: the Turnstile check (the contact form, while its switch is on), after the
    // honeypot (whose answer stays the same) and before anything is validated or emailed.
    const refused = await checkFormTurnstile({
      kind,
      token:
        body && typeof body === "object"
          ? (body as Record<string, unknown>)[TURNSTILE_BODY_FIELD]
          : undefined,
      env: process.env as TurnstileEnv,
    });
    if (refused) {
      console.warn(`[forms] ${kind} ${ref}: refused (turnstile ${refused})`);
      const answer = TURNSTILE_ANSWERS[refused];
      return json({ ok: false, error: answer.error }, answer.status);
    }

    const parsed = FORM_SCHEMAS[kind].safeParse(withoutToken(body));
    if (!parsed.success)
      return json(
        { ok: false, error: "invalid", errors: zodIssuesToFieldErrors(parsed.error.issues) },
        400,
      );

    // Per address too, so one inbox can't be flooded from many networks.
    const email = (parsed.data as { email?: unknown }).email;
    if (typeof email === "string") {
      const perEmail = await limitBoth(emailKey(kind, email), EMAIL_RULE, binding);
      if (!perEmail.ok) return rateLimited(perEmail.retryAfter);
    }

    const values = parsed.data as FormValues<typeof kind>;
    const locale = pageLocale(req.headers.get(PAGE_LOCALE_HEADER), req.headers.get("referer"));
    const result = await deliver(kind, values, ref);
    if (result === "failed" || result === "unconfigured") {
      // Not emailed: the backend keeps it and retries, so the visitor's request is not lost.
      // It also acknowledges the visitor (once, on first receipt of this id).
      if (await persistLead(kind, values, id, clientIp(req), locale))
        return json({ ok: true, ref, delivered: false });
      if (result === "failed") return json({ ok: false, error: "delivery_failed" }, 502);
      return json({ ok: false, error: "unavailable" }, 503);
    }
    if (result === "sent") {
      afterResponse(() => acknowledge(kind, values, ref, locale));
      const ip = clientIp(req);
      afterResponse(() => handOffLead(kind, values, id, ip, locale));
    }
    return json({ ok: true, ref, delivered: result === "sent" });
  };
}
