import type { IncomingMessage } from "node:http";

import { isSmsProvider, isStopKeyword, stopConfirmation } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn, info } from "encore.dev/log";

import { envConfig } from "#lib/env-config";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { academyOf, publishDelivery } from "../services/core.service";
import { applyProviderStatus } from "../functions/delivery-status.function";
import { DeliveryRow, NotificationRow } from "../../../database/entities/entities";
import { inboundKeyword } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { smsProvider } from "../../providers/functions/registry.function";
import type { WebhookRequest } from "../../providers/services/sms.service";
import { credentialsFor, loadSmsConfig } from "../services/sms-config.service";
import { liftTextSuppression, recordTextSuppression } from "../services/text-suppressions.service";
import { isStartKeyword } from "../../whatsapp/services/whatsapp-send.service";

/*
 * Provider webhooks (spec 048, 7.8): delivery status and inbound opt-out keywords for SMS.
 *
 *   POST /notifications/webhooks/sms/:provider/:tenantId   PUBLIC (provider → us)
 *
 * Public by necessity — the provider calls it — and authenticated by the provider's signature
 * with that academy's credentials (BYO) or Academorix's managed account: an unsigned or
 * mismatched request answers 401 and changes nothing. The tenant in the path only selects
 * whose credentials verify the signature; it grants nothing by itself.
 *
 * Inbound STOP / إيقاف: the number is hashed and matched to the latest SMS this academy sent to
 * it; marketing gets `inbound-keyword` and appends the opt-out (6.3). The confirmation is sent
 * once — unless the provider answers that keyword itself (Twilio's built-in STOP).
 */

export interface WebhookResult {
  status: number;
  contentType: string;
  body: string;
}

export const json = (status: number, body: unknown): WebhookResult => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const xml = (s: string) =>
  s.replace(
    /[<>&'"]/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!,
  );

/** The verified, parsed handling of one webhook (exported for tests). */
export async function handleSmsWebhook(
  provider: string,
  tenantId: string,
  req: WebhookRequest,
): Promise<WebhookResult> {
  if (!isSmsProvider(provider)) return json(404, { error: "not found" });
  try {
    fromPublicId("tenant", tenantId);
  } catch {
    return json(404, { error: "not found" });
  }
  const adapter = smsProvider(provider);
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const cfg = await loadSmsConfig(em);
    if (!cfg || cfg.provider !== provider) return json(401, { error: "unauthorized" });
    const creds = await credentialsFor(em, tenantId, cfg);
    if (!creds || !adapter.verifyWebhook(req, creds)) return json(401, { error: "unauthorized" });
    const parsed = adapter.parseWebhook(req);
    if (!parsed) return json(200, { ok: true, ignored: true });

    if (parsed.kind === "status") {
      const dl = await em.findOne(DeliveryRow, {
        providerRef: parsed.providerMessageId,
        channel: "sms",
      });
      if (!dl) return json(200, { ok: true, unknown: true });
      const now = new Date();
      if (parsed.units != null) dl.units = parsed.units;
      const changed = applyProviderStatus(
        dl,
        parsed.status === "delivered"
          ? "delivered"
          : parsed.status === "failed"
            ? "failed"
            : "sent",
        `${provider}:undelivered`,
        now,
      );
      await em.flush();
      const note = await em.findOne(NotificationRow, { id: dl.notificationId as never });
      // A redelivered or out-of-order callback changes nothing and publishes nothing.
      if (changed && note)
        await publishDelivery(
          tenantId,
          dl,
          note,
          parsed.status === "delivered"
            ? "delivered"
            : parsed.status === "failed"
              ? "failed"
              : "sent",
          parsed.status === "failed" ? (dl.lastError ?? null) : null,
          now,
        );
      return json(200, { ok: true });
    }

    // inbound
    const hash = sha256Hex(parsed.from);
    // START lifts this academy's SMS stop for the number (FOLLOWUP-G) and takes it off the
    // suppression list (the only way off it, ACA-2203); nothing else changes.
    if (isStartKeyword(parsed.text)) {
      await recordSmsStop(em, hash, null);
      await liftTextSuppression(em, "sms", parsed.from);
      return json(200, { ok: true });
    }
    if (!isStopKeyword(parsed.text)) return json(200, { ok: true, ignored: true });
    // STOP stops every SMS from this academy to the number, transactional too (as on WhatsApp),
    // and lists the number (an HMAC, no member link) so the STOP outlives any member's erasure.
    const stoppedAt = new Date();
    await recordTextSuppression(em, "sms", parsed.from, stoppedAt);
    await recordSmsStop(em, hash, stoppedAt);
    const userId = await stopSender(em, hash);
    const now = new Date();
    if (userId)
      await inboundKeyword.publish({
        version: 1,
        dedupeKey: `${provider}:${hash.slice(0, 16)}:${now.toISOString().slice(0, 16)}`,
        tenantId,
        recipientUserId: userId,
        channel: "sms",
        keyword: parsed.text.trim().toLowerCase().slice(0, 20),
        occurredAt: now.toISOString(),
      });
    else info("opt-out keyword from an unknown number", { provider });
    if (adapter.repliesToKeyword(parsed.text)) return json(200, { ok: true });
    const locale = /[؀-ۿ]/.test(parsed.text) ? "ar" : "en";
    const text = stopConfirmation(locale, (await academyOf(tenantId)).name);
    if (provider === "twilio")
      // TwiML reply: Twilio sends it back on the same conversation, once.
      return {
        status: 200,
        contentType: "text/xml",
        body: `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${xml(text)}</Message></Response>`,
      };
    try {
      await adapter.send(
        {
          to: parsed.from,
          from: cfg.sender,
          body: text,
          idempotencyKey: `stop:${hash.slice(0, 24)}:${now.toISOString().slice(0, 10)}`,
          statusCallbackUrl: null,
        },
        creds,
      );
    } catch {
      warn("opt-out confirmation not sent", { provider });
    }
    return json(200, { ok: true });
  });
}

/**
 * Inside withTenant: the member an SMS STOP from this number is attributed to (their marketing SMS
 * opt-out), or null. Only a text the provider took counts: since ACA-1681 a delivery that a STOP
 * skipped also carries the number's hash, and a repeat STOP must not opt out a member who shares
 * the number but was never texted at it (ACA-2211). The number-wide stop itself is recorded
 * whoever it is attributed to.
 */
export async function stopSender(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  hash: string,
): Promise<string | null> {
  const rows = await em.execute<{ recipient_user_id: string }[]>(
    `SELECT recipient_user_id::text AS recipient_user_id FROM deliveries
      WHERE channel = 'sms' AND to_hash = ? AND status <> 'skipped'
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      ORDER BY created_at DESC LIMIT 1`,
    [hash],
  );
  return rows[0] ? toPublicId("user", rows[0].recipient_user_id) : null;
}

/**
 * Inside withTenant: a number's SMS stop (`at`) or its lifting (`null`), by hash only. A stop is
 * written with its suppression-list entry, so the row says it is listed (member-erasure.ts).
 */
async function recordSmsStop(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  hash: string,
  at: Date | null,
) {
  await em.execute(
    `INSERT INTO sms_contacts (tenant_id, to_hash, opted_out_at, suppression_listed, updated_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, now())
     ON CONFLICT (tenant_id, to_hash) DO UPDATE
       SET opted_out_at = EXCLUDED.opted_out_at, suppression_listed = EXCLUDED.suppression_listed,
           updated_at = now()`,
    [hash, at ? at.toISOString() : null, at != null],
  );
}

export async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : (c as Buffer);
    size += b.length;
    if (size > 200_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** A raw request's headers, lower-cased, first value of each. */
export const lowerHeaders = (req: IncomingMessage): Record<string, string> =>
  Object.fromEntries(
    Object.entries(req.headers).map(([k, v]) => [
      k.toLowerCase(),
      Array.isArray(v) ? v[0]! : (v ?? ""),
    ]),
  );

/**
 * `POST /notifications/webhooks/sms/:provider/:tenantId` — PUBLIC (SMS provider → us):
 * signature-verified per provider; 401 otherwise.
 */
export const smsWebhook = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/notifications/webhooks/sms/:provider/:tenantId",
  },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      const path = (req.url ?? "").split("?")[0] ?? "";
      const [, provider = "", tenantId = ""] =
        /\/notifications\/webhooks\/sms\/([^/]+)\/([^/]+)$/.exec(path) ?? [];
      const headers = lowerHeaders(req);
      result = await handleSmsWebhook(decodeURIComponent(provider), decodeURIComponent(tenantId), {
        url: `${envConfig().apiBaseUrl}${req.url ?? ""}`,
        headers,
        rawBody: await readBody(req),
      });
    } catch (e) {
      error("sms webhook failed", { error: e instanceof Error ? e.message : "unknown" });
      result = json(500, { error: "temporarily unavailable" });
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", result.contentType);
    resp.end(result.body);
  },
);
