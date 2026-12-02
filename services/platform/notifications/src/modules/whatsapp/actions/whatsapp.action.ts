import { isStopKeyword, stopConfirmation } from "@academorix/domain";
import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";

import { safeEqual, sha256Hex } from "@academorix/backend-kit/token-crypto";
import { mapLimit } from "../../notifications/functions/batch-reads.function";
import {
  academyOf,
  knownTenants,
  publishDelivery,
} from "../../notifications/services/core.service";
import { applyProviderStatus } from "../../notifications/functions/delivery-status.function";
import { whatsappInbound } from "../../../infra/topics";
import { DeliveryRow, NotificationRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  whatsappCloud,
  whatsappSender,
  type WhatsAppCredentials,
} from "../../providers/functions/whatsapp.function";
import { receiptArrived } from "../../notifications/services/workflows.service";
import {
  json,
  lowerHeaders,
  readBody,
  type WebhookResult,
} from "../../notifications/actions/webhooks.action";
import { whatsappSenderFor } from "../../../../../../academorix/assistant/src/modules/ai_consent/functions/security/channel-rules";
import {
  liftTextSuppression,
  recordTextSuppression,
} from "../../notifications/services/text-suppressions.service";
import {
  assistantPhoneNumberId,
  assistantWhatsAppCredentials,
  assistantWhatsAppMissing,
  handleAssistantInbound,
} from "../../notifications/actions/whatsapp-interactive";
import {
  isStartKeyword,
  webhookVerifyToken,
  whatsappCredentials,
} from "../services/whatsapp-send.service";

/*
 * WhatsApp webhooks (Meta → us). Configuration, consent rules and sending: whatsapp-send.ts.
 *
 *   GET  /notifications/webhooks/whatsapp   PUBLIC — Meta's subscription handshake (verify token)
 *   POST /notifications/webhooks/whatsapp   PUBLIC — statuses + inbound, signed by the app secret
 *
 * Two senders share this webhook (ACA-2733): the academy messaging number and the Academorix
 * Assistant's own number (whatsapp-interactive.ts). After the one signature check, every event is
 * routed by the number it was sent to (`whatsappSenderFor`): the messaging number's events take the
 * path below, unchanged; the assistant number's inbound goes only to the assistant channel adapter;
 * an event for neither is dropped. While no assistant number is configured, an event naming the
 * messaging number (or none) is messaging's and an event naming any other number is dropped: the
 * assistant number receives before its id is configured, and must never reach the relay (F-AI-08).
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
  const handoff = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const dl = await em.findOne(DeliveryRow, {
      providerRef: ev.providerMessageId,
      channel: "whatsapp",
    });
    if (!dl) return null;
    if (ev.status === "sent") return null;
    const note = await em.findOne(NotificationRow, { id: dl.notificationId as never });
    const wasSent = dl.status === "sent";
    const reason = ev.error ?? "whatsapp:undelivered";
    const changed = applyProviderStatus(
      dl,
      ev.status as "delivered" | "read" | "failed",
      reason,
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
    // Backlog 13.2 / 14.15: a transactional send's receipt goes to its `message-fallback` run
    // (workflows.ts) once this transaction has committed. Marketing never falls back.
    if (!note || note.category === "marketing" || !changed) return null;
    if (ev.status === "failed" && wasSent)
      return { deliveryId: dl.id, receipt: { delivered: false, reason } };
    if (ev.status === "delivered" || ev.status === "read")
      return { deliveryId: dl.id, receipt: { delivered: true } };
    return null;
  });
  if (handoff) await receiptArrived(tenantId, handoff.deliveryId, handoff.receipt);
}

/** Academies an inbound WhatsApp message visits at once (each one short transaction). */
const INBOUND_AT_ONCE = 8;

/**
 * An inbound message opens the 24-hour window; STOP switches WhatsApp off for the number in every
 * academy (an upsert, so a deleted row cannot lose it) and START switches it on again where the
 * academy holds the number; each academy that held it confirms a STOP once, in its own name.
 * shortcut: visits every known academy (RLS-safe, one withTenant each, `INBOUND_AT_ONCE` at a
 * time); upgrade to a hash → tenants index owned by a platform-level table if inbound volume or
 * academy count grows.
 */
async function applyInbound(
  ev: { from: string; text: string; providerMessageId?: string },
  creds: WhatsAppCredentials,
  now: Date,
) {
  const hash = sha256Hex(ev.from);
  const stop = isStopKeyword(ev.text);
  const start = !stop && isStartKeyword(ev.text);
  const orm = await getOrm();
  const locale = /[؀-ۿ]/.test(ev.text) ? "ar" : /[а-яё]/i.test(ev.text) ? "ru" : "en";
  // Every academy, INBOUND_AT_ONCE at a time (one transaction each), not one after another: the
  // webhook's answer waits for all of them, so its time grows with the number of academies.
  const visits = await mapLimit(await knownTenants(), INBOUND_AT_ONCE, async (tenantId) => {
    const hit = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      // The suppression list (ACA-2203): a STOP lists the number in every academy, as its row is
      // written in every academy; a START takes it off in every academy.
      if (stop) await recordTextSuppression(em, "whatsapp", ev.from, now);
      else if (start) await liftTextSuppression(em, "whatsapp", ev.from);
      return stop ? recordWhatsAppStop(em, hash, now) : touchWhatsAppContact(em, hash, start, now);
    });
    // A STOP is recorded in every academy; only an academy that held the number confirms it.
    if (stop && hit[0]?.held)
      try {
        // The person just wrote: the window is open, a session text is allowed.
        await whatsappSender().send(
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
    return { tenantId, hit };
  });
  // Backlog 13.6: a plain reply goes only to the academy that messaged this number last (the first
  // of the academies in their usual order on a tie, as before).
  let latest: { tenantId: string; at: number } | null = null;
  if (!stop && !start)
    for (const { tenantId, hit } of visits) {
      if (hit.length === 0) continue;
      const at = hit[0]?.last_outbound_at ? new Date(hit[0].last_outbound_at).getTime() : 0;
      if (!latest || at > latest.at) latest = { tenantId, at };
    }
  if (latest) await relayInbound(latest.tenantId, hash, ev, now);
}

type ContactHit = { to_hash: string; last_outbound_at: Date | null; held?: boolean }[];
type TenantEm = Parameters<Parameters<typeof withTenant>[2]>[0];

/** Inside withTenant: a plain reply (or START) opens the window for a number this academy already holds. */
function touchWhatsAppContact(em: TenantEm, hash: string, start: boolean, now: Date) {
  return em.execute<ContactHit>(
    `UPDATE whatsapp_contacts
        SET last_inbound_at = ?,
            opted_out_at = CASE WHEN ? THEN NULL ELSE opted_out_at END,
            suppression_listed = CASE WHEN ? THEN false ELSE suppression_listed END
      WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      RETURNING to_hash, last_outbound_at`,
    [now.toISOString(), start, start, hash],
  );
}

/**
 * Inside withTenant: STOP is an upsert, as the SMS STOP is (webhooks.ts recordSmsStop), so it holds
 * even when this academy's `whatsapp_contacts` row is gone (a member's erasure deletes it, and the
 * number may still belong to a co-holder such as the other guardian). It is written for every
 * academy, held or not: the number is a person's, the sending number is shared, and a later
 * message to any co-holder must be refused. `held` says whether this academy had the number
 * before the STOP (a contact row from a message it sent, `last_outbound_at`, or a WhatsApp
 * delivery to its hash): only then it confirms. A row an earlier STOP upserted into an academy
 * that never messaged the number is not holding it, so a second STOP after START is not
 * confirmed by every academy on the platform. An existing row keeps `last_outbound_at`.
 */
function recordWhatsAppStop(em: TenantEm, hash: string, now: Date) {
  return em.execute<ContactHit>(
    `WITH held AS (
       SELECT (EXISTS (SELECT 1 FROM whatsapp_contacts c
                        WHERE c.to_hash = ?::text AND c.last_outbound_at IS NOT NULL
                          AND c.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
            OR EXISTS (SELECT 1 FROM deliveries d
                        WHERE d.channel = 'whatsapp' AND d.to_hash = ?::text AND d.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)) AS held
     ), stopped AS (
       INSERT INTO whatsapp_contacts (tenant_id, to_hash, last_inbound_at, opted_out_at, suppression_listed)
       SELECT t.tenant_id, ?::text, ?::timestamptz, ?::timestamptz, true
         FROM (SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid AS tenant_id) t
        WHERE t.tenant_id IS NOT NULL
       ON CONFLICT (tenant_id, to_hash)
       DO UPDATE SET last_inbound_at = EXCLUDED.last_inbound_at, opted_out_at = EXCLUDED.opted_out_at,
                     suppression_listed = true
       RETURNING to_hash, last_outbound_at
     )
     SELECT stopped.to_hash, stopped.last_outbound_at, held.held FROM stopped CROSS JOIN held`,
    [hash, hash, hash, now.toISOString(), now.toISOString()],
  );
}

/**
 * Hand a plain reply to messaging, as the person we last messaged on that number: a delivery a
 * STOP skipped carries the hash but reached no one, so it never names the sender (ACA-2211).
 */
async function relayInbound(
  tenantId: string,
  hash: string,
  ev: { text: string; providerMessageId?: string },
  now: Date,
) {
  const orm = await getOrm();
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ recipient_user_id: string }[]>(
      `SELECT recipient_user_id::text AS recipient_user_id FROM deliveries
        WHERE channel = 'whatsapp' AND to_hash = ? AND status <> 'skipped'
          AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        ORDER BY created_at DESC LIMIT 1`,
      [hash],
    ),
  );
  if (!rows[0]) return; // a number we reached only through a lead message: no thread to join
  await whatsappInbound.publish({
    version: 1,
    dedupeKey: `whatsapp:${ev.providerMessageId ?? sha256Hex(`${hash}:${ev.text}`)}`,
    tenantId,
    senderUserId: toPublicId("user", rows[0].recipient_user_id),
    text: ev.text,
    occurredAt: now.toISOString(),
  });
}

/** The verified handling of one webhook POST (exported for tests). */
export async function handleWhatsAppWebhook(
  req: { headers: Record<string, string>; rawBody: string },
  now = new Date(),
): Promise<WebhookResult> {
  const creds = whatsappCredentials();
  const assistant = assistantWhatsAppCredentials();
  // One Meta app, one app secret: whichever sender is configured carries it.
  const appSecret = creds?.appSecret ?? assistant?.appSecret;
  if (!appSecret) {
    error("whatsapp webhook refused: WhatsApp is not configured in this environment");
    return json(503, { error: "not configured" });
  }
  if (!whatsappCloud.verifyWebhook(req, appSecret)) return json(401, { error: "unauthorized" });
  const ids = { messaging: creds?.phoneNumberId ?? "", assistant: assistantPhoneNumberId() };
  for (const ev of whatsappCloud.parseWebhook(req.rawBody)) {
    const sender = whatsappSenderFor(ev.phoneNumberId, ids);
    if (sender === "unknown") {
      warn("whatsapp webhook event dropped: sent to neither configured number", { kind: ev.kind });
      continue;
    }
    if (sender === "assistant") {
      // The assistant number's statuses never touch an academy's deliveries: its sends have none.
      if (ev.kind !== "inbound") continue;
      if (assistant) await handleAssistantInbound(ev, assistant, now);
      else
        error("whatsapp assistant inbound dropped: the assistant sender is not configured", {
          missing: assistantWhatsAppMissing(),
        });
      continue;
    }
    if (!creds) continue; // the messaging number is not configured here: nothing of its to apply
    if (ev.kind === "status") await applyStatus(ev, now);
    else await applyInbound(ev, creds, now);
  }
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
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/notifications/webhooks/whatsapp",
    sensitive: true,
  },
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
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/notifications/webhooks/whatsapp",
  },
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
