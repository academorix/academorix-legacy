import { createHmac } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { fakeProviders, PREVIEW_SIGNING } from "../../lib/provider-mode";
import { readAppSecret } from "../../lib/secrets";
import { error } from "encore.dev/log";

import { safeEqual } from "@academorix/backend-kit/token-crypto";
import { publishDelivery } from "./core";
import { applyProviderStatus } from "./delivery-status";
import { DeliveryRow, NotificationRow } from "./entities";
import { inboundKeyword } from "./events";
import { getOrm } from "./orm";
import { header, type WebhookRequest } from "./providers/sms";
import { emailHash } from "./suppressions";
import { json, lowerHeaders, readBody, type WebhookResult } from "./webhooks";

/*
 * Resend delivery events (S.69 / S.74):
 *
 *   POST /notifications/webhooks/resend   PUBLIC (Resend → us)
 *
 * Signed by Svix with `ResendWebhookSecret` (application secret, `whsec_…`; a human copies it
 * from the Resend webhook page and sets it with `encore secret set`). Unsigned, mis-signed or
 * stale (> 5 min) requests answer 401 and change nothing; without the secret every request
 * answers 503 and logs an error (Resend retries, so nothing is lost once it is set).
 *
 * Every email the pipeline sends carries the tags `tenant` + `delivery` (core.ts), so an event
 * finds its academy and delivery row without any cross-tenant lookup:
 *   delivered            → delivery `delivered`, `delivery-updated` delivered
 *   opened / clicked     → `delivery-updated` opened / clicked (marketing results)
 *   bounced (Permanent)  → delivery `bounced`, address suppressed for this academy (every email)
 *   complained           → address suppressed for marketing email; marketing records an opt-out
 * Only the SHA-256 of the address is stored. Never logs an address.
 */

const resendWebhookSecret = secret("ResendWebhookSecret");

/**
 * The Svix signing secret: a preview verifies against the fixed `PREVIEW_SIGNING.resendSvix`
 * (services/lib/provider-mode.ts), so recorded Resend events can be replayed (tests/e2e/preview).
 */
const resendSigningSecret = () =>
  fakeProviders() ? PREVIEW_SIGNING.resendSvix : readAppSecret(resendWebhookSecret);

/** Svix signature check (`svix-id`, `svix-timestamp`, `svix-signature: v1,<b64> …`). */
export function verifySvix(
  secretValue: string,
  req: Pick<WebhookRequest, "headers" | "rawBody">,
  now = Date.now(),
): boolean {
  const id = header(req.headers, "svix-id");
  const ts = header(req.headers, "svix-timestamp");
  const sigs = header(req.headers, "svix-signature");
  if (!id || !ts || !sigs) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300) return false;
  const expected = svixSignature(secretValue, id, ts, req.rawBody);
  return sigs
    .split(" ")
    .some((part) => part.startsWith("v1,") && safeEqual(part.slice(3), expected));
}

/** base64 HMAC-SHA256 of `id.timestamp.body` under the `whsec_` key (exported for tests). */
export function svixSignature(secretValue: string, id: string, ts: string, body: string): string {
  const key = Buffer.from(secretValue.replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
}

interface ResendEvent {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    to?: string[];
    tags?: Record<string, string>;
    bounce?: { type?: string };
  };
}

export type Kind = "delivered" | "opened" | "clicked" | "bounced" | "complained";

function kindOf(ev: ResendEvent): Kind | null {
  switch (ev.type) {
    case "email.delivered":
      return "delivered";
    case "email.opened":
      return "opened";
    case "email.clicked":
      return "clicked";
    case "email.complained":
      return "complained";
    case "email.bounced":
      // Transient / undetermined bounces are Resend's to retry; only a hard bounce is final.
      return ev.data?.bounce?.type === "Permanent" ? "bounced" : null;
    default:
      return null;
  }
}

/** The verified handling of one Resend event (exported for tests: the secret is passed in). */
export async function handleResendWebhook(
  req: WebhookRequest,
  secretValue: string | undefined,
  now = new Date(),
): Promise<WebhookResult> {
  if (!secretValue) {
    error("resend webhook refused: ResendWebhookSecret is not set in this environment");
    return json(503, { error: "not configured" });
  }
  if (!verifySvix(secretValue, req, now.getTime())) return json(401, { error: "unauthorized" });
  let ev: ResendEvent;
  try {
    ev = JSON.parse(req.rawBody) as ResendEvent;
  } catch {
    return json(400, { error: "invalid body" });
  }
  const kind = kindOf(ev);
  const tenantId = ev.data?.tags?.tenant;
  const emailId = ev.data?.email_id;
  if (!kind || !tenantId || !emailId) return json(200, { ok: true, ignored: true });
  try {
    fromPublicId("tenant", tenantId);
  } catch {
    return json(200, { ok: true, ignored: true });
  }
  const at =
    ev.created_at && !Number.isNaN(Date.parse(ev.created_at)) ? new Date(ev.created_at) : now;
  await applyEmailEvent({
    source: "resend",
    kind,
    tenantId,
    providerRef: emailId,
    address: ev.data?.to?.[0] ?? null,
    at,
    now,
  });
  return json(200, { ok: true });
}

/**
 * One verified email event, whichever provider reported it (Resend here, Amazon SES in
 * `ses-webhook.ts`): find the delivery by `providerRef` in its academy, move its status, suppress
 * the address on a hard bounce or complaint (SHA-256 only), publish the update, and record a
 * marketing opt-out on a complaint. Never logs the address.
 */
export async function applyEmailEvent(e: {
  source: "resend" | "ses";
  kind: Kind;
  tenantId: string;
  providerRef: string;
  address: string | null;
  at: Date;
  now: Date;
}): Promise<void> {
  const { source, kind, tenantId, providerRef: emailId, address, at, now } = e;
  const orm = await getOrm();
  const complainer = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    if (address && (kind === "bounced" || kind === "complained"))
      await em.execute(
        `INSERT INTO email_suppressions (tenant_id, to_hash, reason, at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [emailHash(address), kind === "bounced" ? "hard_bounce" : "complaint", at.toISOString()],
      );
    const dl = await em.findOne(DeliveryRow, { providerRef: emailId, channel: "email" });
    if (!dl) return null;
    const changed =
      (kind === "delivered" || kind === "opened" || kind === "bounced") &&
      applyProviderStatus(dl, kind === "opened" ? "read" : kind, `${source}:hard_bounce`, at, now);
    await em.flush();
    const note = await em.findOne(NotificationRow, { id: dl.notificationId as never });
    if (!note) return null;
    if (kind === "complained") return note.category === "marketing" ? dl.recipientUserId : null;
    if (!changed) return null;
    await publishDelivery(
      tenantId,
      dl,
      note,
      kind,
      kind === "bounced" ? `${source}:hard_bounce` : null,
      at,
    );
    return null;
  });
  if (complainer)
    await inboundKeyword.publish({
      version: 1,
      dedupeKey: `${source}:${emailId}:complaint`,
      tenantId,
      recipientUserId: complainer,
      channel: "email",
      keyword: "complaint",
      occurredAt: at.toISOString(),
    });
}

/** `POST /notifications/webhooks/resend` — PUBLIC (Resend → us): Svix-signed; 401 otherwise. */
export const resendWebhook = api.raw(
  { expose: true, auth: false, method: "POST", path: "/notifications/webhooks/resend" },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      result = await handleResendWebhook(
        { url: req.url ?? "", headers: lowerHeaders(req), rawBody: await readBody(req) },
        resendSigningSecret(),
      );
    } catch (e) {
      error("resend webhook failed", { error: e instanceof Error ? e.message : "unknown" });
      result = json(500, { error: "temporarily unavailable" });
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", result.contentType);
    resp.end(result.body);
  },
);
