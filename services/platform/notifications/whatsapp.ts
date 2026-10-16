import { isStopKeyword, stopConfirmation } from "@academorix/domain";
import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";

import { safeEqual, sha256Hex } from "@academorix/backend-kit/token-crypto";
import { academyOf, fallbackAfterAsyncFailure, knownTenants, publishDelivery } from "./core";
import { applyProviderStatus } from "./delivery-status";
import { DeliveryRow, NotificationRow } from "./entities";
import { inboundKeyword } from "./events";
import { getOrm } from "./orm";
import { whatsappCloud, whatsappProvider, type WhatsAppCredentials } from "./providers/whatsapp";
import { engine as workflowEngine, receiptRef } from "./workflows";
import { json, lowerHeaders, readBody, type WebhookResult } from "./webhooks";
import { isStartKeyword, webhookVerifyToken, whatsappCredentials } from "./whatsapp-send";

/*
 * WhatsApp webhooks (Meta → us). Configuration, consent rules and sending: whatsapp-send.ts.
 *
 *   GET  /notifications/webhooks/whatsapp   PUBLIC — Meta's subscription handshake (verify token)
 *   POST /notifications/webhooks/whatsapp   PUBLIC — statuses + inbound, signed by the app secret
 */
async function applyStatus(
  ev: {
    providerMessageId: string;
    status: string;
    callbackData: string | null;
    error: string | null;
  },
  now: Date,
) {
  const tenantId = ev.callbackData?.split(":")[0];
  if (!tenantId?.startsWith("ten_")) return;
  const orm = await getOrm();
  const runId = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const dl = await em.findOne(DeliveryRow, {
      providerRef: ev.providerMessageId,
      channel: "whatsapp",
    });
    if (!dl) return null;
    if (ev.status === "sent") return null;
    const note = await em.findOne(NotificationRow, { id: dl.notificationId as never });
    if (ev.status === "failed" && dl.status === "sent" && note && note.category !== "marketing") {
      // Backlog 13.2: "not on WhatsApp" often arrives here, after the send returned `sent`. The
      // delivery's receipt wait (workflows.ts) runs the SMS → email fallback as its next step.
      const r = await workflowEngine.completeStep(
        tenantId,
        receiptRef(dl.id),
        { status: "failed", error: ev.error ?? "undelivered" },
        { em },
      );
      if (r.outcome !== "no_run") return r.runId;
      // A delivery sent before receipt waits existed: fall back now, as before.
      const out = await fallbackAfterAsyncFailure(
        em,
        tenantId,
        dl,
        note,
        now,
        ev.error ?? "whatsapp:undelivered",
      );
      await em.flush();
      await publishDelivery(
        tenantId,
        dl,
        note,
        out.status,
        out.status === "sent" ? null : out.error,
        now,
      );
      return null;
    }
    const changed = applyProviderStatus(
      dl,
      ev.status as "delivered" | "read" | "failed",
      ev.error ?? "whatsapp:undelivered",
      now,
    );
    await em.flush();
    if (changed && note)
      await publishDelivery(
        tenantId,
        dl,
        note,
        ev.status === "read" ? "opened" : ev.status === "failed" ? "failed" : "delivered",
        ev.status === "failed" ? (dl.lastError ?? null) : null,
        now,
      );
    // Delivered or read ends a transactional delivery's receipt wait (no fallback).
    if (
      (ev.status === "delivered" || ev.status === "read") &&
      note &&
      note.category !== "marketing"
    ) {
      const r = await workflowEngine.completeStep(
        tenantId,
        receiptRef(dl.id),
        { status: "delivered", error: null },
        { em },
      );
      return r.runId;
    }
    return null;
  });
  if (runId) await workflowEngine.kick(tenantId, [runId]);
}

/**
 * An inbound message opens the 24-hour window; STOP / START switch WhatsApp off / on for every
 * academy that has messaged this number (each confirms once, in its own name).
 * shortcut: visits every known academy (RLS-safe, one withTenant each); upgrade to a hash →
 * tenants index owned by a platform-level table if inbound volume or academy count grows.
 */
async function applyInbound(
  ev: { from: string; text: string },
  creds: WhatsAppCredentials,
  now: Date,
) {
  const hash = sha256Hex(ev.from);
  const stop = isStopKeyword(ev.text);
  const start = !stop && isStartKeyword(ev.text);
  const orm = await getOrm();
  for (const tenantId of await knownTenants()) {
    const hit = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<{ to_hash: string }[]>(
        `UPDATE whatsapp_contacts
            SET last_inbound_at = ?,
                opted_out_at = CASE WHEN ? THEN ?::timestamptz WHEN ? THEN NULL ELSE opted_out_at END
          WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          RETURNING to_hash`,
        [now.toISOString(), stop, now.toISOString(), start, hash],
      ),
    );
    if (hit.length === 0 || !stop) continue;
    // Marketing keeps its own ledger: the latest WhatsApp delivery to this number says whose it is.
    const who = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<{ recipient_user_id: string }[]>(
        `SELECT recipient_user_id::text AS recipient_user_id FROM deliveries
          WHERE channel = 'whatsapp' AND to_hash = ?
            AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          ORDER BY created_at DESC LIMIT 1`,
        [hash],
      ),
    );
    if (who[0])
      await inboundKeyword.publish({
        version: 1,
        dedupeKey: `whatsapp:${hash.slice(0, 16)}:${now.toISOString().slice(0, 16)}`,
        tenantId,
        recipientUserId: toPublicId("user", who[0].recipient_user_id),
        channel: "whatsapp",
        keyword: ev.text.trim().toLowerCase().slice(0, 20),
        occurredAt: now.toISOString(),
      });
    const locale = /[؀-ۿ]/.test(ev.text) ? "ar" : /[а-яё]/i.test(ev.text) ? "ru" : "en";
    try {
      // The person just wrote: the window is open, a session text is allowed.
      await whatsappProvider().send(
        {
          to: ev.from,
          message: {
            kind: "text",
            body: stopConfirmation(locale, (await academyOf(tenantId)).name),
          },
          callbackData: tenantId,
        },
        creds,
      );
    } catch {
      warn("whatsapp opt-out confirmation not sent");
    }
  }
}

/** The verified handling of one webhook POST (exported for tests). */
export async function handleWhatsAppWebhook(
  req: { headers: Record<string, string>; rawBody: string },
  now = new Date(),
): Promise<WebhookResult> {
  const creds = whatsappCredentials();
  if (!creds) {
    error("whatsapp webhook refused: WhatsApp is not configured in this environment");
    return json(503, { error: "not configured" });
  }
  if (!whatsappCloud.verifyWebhook(req, creds.appSecret))
    return json(401, { error: "unauthorized" });
  for (const ev of whatsappCloud.parseWebhook(req.rawBody))
    if (ev.kind === "status") await applyStatus(ev, now);
    else await applyInbound(ev, creds, now);
  return json(200, { ok: true });
}

/** Meta's GET handshake: echo `hub.challenge` when `hub.verify_token` matches (exported for tests). */
export function verifySubscription(
  query: URLSearchParams,
  expected: string | undefined,
): WebhookResult {
  const token = query.get("hub.verify_token") ?? "";
  if (query.get("hub.mode") !== "subscribe" || !expected || !safeEqual(token, expected))
    return json(403, { error: "forbidden" });
  return { status: 200, contentType: "text/plain", body: query.get("hub.challenge") ?? "" };
}

/** `GET /notifications/webhooks/whatsapp` — PUBLIC (Meta's subscription check). */
export const whatsappWebhookVerify = api.raw(
  { expose: true, auth: false, method: "GET", path: "/notifications/webhooks/whatsapp" },
  async (req, resp) => {
    const q = new URLSearchParams((req.url ?? "").split("?")[1] ?? "");
    const result = verifySubscription(q, webhookVerifyToken());
    resp.statusCode = result.status;
    resp.setHeader("content-type", result.contentType);
    resp.end(result.body);
  },
);

/** `POST /notifications/webhooks/whatsapp` — PUBLIC (Meta → us): X-Hub-Signature-256; 401 otherwise. */
export const whatsappWebhook = api.raw(
  { expose: true, auth: false, method: "POST", path: "/notifications/webhooks/whatsapp" },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      result = await handleWhatsAppWebhook({
        headers: lowerHeaders(req),
        rawBody: await readBody(req),
      });
    } catch (e) {
      error("whatsapp webhook failed", { error: e instanceof Error ? e.message : "unknown" });
      result = json(500, { error: "temporarily unavailable" });
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", result.contentType);
    resp.end(result.body);
  },
);
