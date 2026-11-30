// Academorix file contract:
// Purpose: The raw unsigned Footbar webhook endpoint (path token, dedupe, queue, ack) and the worker that re-fetches the session through the API and imports it.
// Boundary: what footbar-webhook.action declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { parseWebhook, type FootbarClient } from "@academorix/footbar";
import { api } from "encore.dev/api";
import { error, warn, info } from "encore.dev/log";

import { safeEqual } from "@academorix/backend-kit/token-crypto";
import { recordSystemAudit } from "../../../../audit-publish";
import { footbarWebhookToken } from "../services/footbar-config.service";
import { purgeConnection } from "../../../../connect";
import { ConnectionRow, EptsRow, SessionRow } from "../../../../entities";
import {
  footbarWebhookReceived,
  wearableConnectionChanged,
  type FootbarWebhookReceived,
} from "../events/wearable-events.event";
import { budget, clientFor } from "../services/footbar-client.service";
import { familyConsented } from "../services/family-consent.service";
import { getOrm } from "../../../../orm";
import { importSession, schedulingEvents, type EventSource } from "../../../../sessions";

/*
 * Footbar webhooks. Deliveries are UNSIGNED, so:
 *   1. the URL carries an unguessable path token (FootbarWebhookPathToken) — anything else is 404;
 *   2. the body is a hint only: dedupe on (object_id, aspect_type, event_time), enqueue, ack 200;
 *   3. the worker re-fetches the session through the API with the stored token.
 * `authorized: "false"` revokes the connection and purges its tokens.
 */

export type IntakeResult = {
  status: 200 | 404;
  outcome: "queued" | "duplicate" | "ignored" | "not_found";
};

/** The intake's logic (exported for tests: the configured token is passed in). */
export async function acceptFootbarWebhook(
  pathToken: string,
  configured: string | null,
  body: string,
): Promise<IntakeResult> {
  if (!configured || !safeEqual(pathToken, configured))
    return { status: 404, outcome: "not_found" };
  const parsed = parseWebhook(body);
  if (!parsed.ok) {
    info("footbar webhook ignored", { reason: parsed.reason.slice(0, 200) });
    return { status: 200, outcome: "ignored" };
  }
  const e = parsed.event;
  const orm = await getOrm();
  const fresh = await withGlobal(orm, (em) =>
    em.execute<{ idempotency_key: string }[]>(
      `INSERT INTO webhook_deliveries (idempotency_key, received_at) VALUES (?, now())
       ON CONFLICT (idempotency_key) DO NOTHING RETURNING idempotency_key`,
      [e.idempotencyKey],
    ),
  );
  if (!fresh.length) return { status: 200, outcome: "duplicate" };
  await footbarWebhookReceived.publish({
    idempotencyKey: e.idempotencyKey,
    kind: e.kind,
    aspect: e.kind === "session" ? e.aspect : null,
    sessionId: e.kind === "session" ? e.sessionId : null,
    userId: e.userId,
    eventTime: e.eventTime,
  });
  return { status: 200, outcome: "queued" };
}

async function readBody(req: AsyncIterable<Buffer | string>): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : c;
    size += b.length;
    if (size > 64_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** `POST /integrations/footbar/webhook/:token` — PUBLIC by necessity (Footbar → us), unsigned. */
export const footbarWebhook = api.raw(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/integrations/footbar/webhook/:token",
    sensitive: true,
  },
  async (req, resp) => {
    let r: IntakeResult;
    try {
      const url = new URL(req.url ?? "/", "http://webhook.local");
      const token = decodeURIComponent(url.pathname.split("/").pop() ?? "");
      r = await acceptFootbarWebhook(token, footbarWebhookToken(), await readBody(req));
    } catch (e) {
      error("footbar webhook intake failed", {
        error: e instanceof Error ? e.name : "unknown",
      });
      r = { status: 200, outcome: "ignored" };
    }
    resp.statusCode = r.status;
    resp.setHeader("content-type", "application/json");
    resp.end(JSON.stringify({ ok: r.status === 200 }));
  },
);

// --- the worker --------------------------------------------------------------------------------------

export type WorkerClient = (tenantId: string, connectionId: string) => FootbarClient;

/** Process one delivery for every connection holding that Footbar user (exported for tests). */
export async function processFootbarWebhook(
  msg: FootbarWebhookReceived,
  deps: { client?: WorkerClient; events?: EventSource } = {},
): Promise<string> {
  const orm = await getOrm();
  const targets = await withGlobal(orm, (em) =>
    em.execute<{ connection_id: string; tenant_id: string }[]>(
      "SELECT connection_id::text, tenant_id::text FROM footbar_users WHERE external_user_id = ?",
      [String(msg.userId)],
    ),
  );
  // One delivery can reach several academies (the same Footbar user connected in each). A skip in one academy never
  // hides an import in another: the delivery is "processed" when any academy imported it, else the last skip's reason.
  let imported = false;
  let skipped: string | null = null;
  for (const t of targets) {
    const tenantId = toPublicId("tenant", t.tenant_id);
    const connectionId = toPublicId("connection", t.connection_id);
    const conn = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ConnectionRow, { id: connectionId as never }),
    );
    if (!conn || conn.status !== "connected") continue;
    if (msg.kind === "deauthorized") {
      await revokeFromWebhook(tenantId, connectionId);
      continue;
    }
    if (msg.kind !== "session" || msg.sessionId === null) continue;
    if (msg.aspect === "destroy") {
      await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const s = await em.findOne(SessionRow, {
          connectionId: connectionId as never,
          externalId: String(msg.sessionId),
        });
        if (!s) return;
        await em.nativeDelete(EptsRow, { wearableSessionId: s.id as never });
        await em.nativeDelete(SessionRow, { id: s.id as never });
      });
      continue;
    }
    if (!(await budget().canSpend(1))) {
      warn("footbar weekly budget exhausted; webhook re-fetch deferred", { connectionId });
      skipped = "deferred_budget";
      continue;
    }
    // No family consent (owner decision of 27 Nov 2026): the session is not fetched or imported.
    if (!(await familyConsented(tenantId, [conn.athleteId])).has(conn.athleteId)) {
      skipped = "skipped_family_consent";
      continue;
    }
    const client = (deps.client ?? ((a, b) => clientFor(a, b)))(tenantId, connectionId);
    const detail = await client.session(msg.sessionId);
    await importSession(tenantId, conn, detail, deps.events ?? schedulingEvents);
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.nativeUpdate(ConnectionRow, { id: connectionId as never }, { lastSyncAt: new Date() }),
    );
    imported = true;
  }
  const outcome = !targets.length
    ? "unknown_user"
    : imported
      ? "processed"
      : (skipped ?? "processed");
  await withGlobal(orm, (em) =>
    em.execute(
      "UPDATE webhook_deliveries SET processed_at = now(), outcome = ? WHERE idempotency_key = ?",
      [outcome, msg.idempotencyKey],
    ),
  );
  return outcome;
}

async function revokeFromWebhook(tenantId: string, connectionId: string) {
  const orm = await getOrm();
  const now = new Date();
  const c = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOneOrFail(ConnectionRow, { id: connectionId as never });
    await purgeConnection(em, row, "The player removed Academorix from Footbar", now);
    await em.flush();
    return row;
  });
  await withGlobal(orm, (em) =>
    em.execute("DELETE FROM footbar_users WHERE connection_id = ?", [
      fromPublicId("connection", connectionId),
    ]),
  );
  await wearableConnectionChanged.publish({
    version: 1,
    dedupeKey: `xcn:${connectionId}:revoked:${now.getTime()}`,
    tenantId,
    connectionId,
    athleteId: c.athleteId,
    provider: "footbar",
    kind: "revoked",
    reason: c.statusReason ?? null,
    notifyUserIds: [c.connectedBy],
    occurredAt: now.toISOString(),
  });
  await recordSystemAudit(tenantId, "Footbar webhook", {
    action: "wearable_connection.revoked",
    scopePath: "root",
    target: {
      type: "wearable_connection",
      id: connectionId,
      athleteId: c.athleteId,
      label: "Footbar",
    },
    reason: c.statusReason ?? null,
  });
}

/** The `wearables-webhook-worker` handler. */
export async function handleWebhookDelivery(msg: FootbarWebhookReceived): Promise<void> {
  await processFootbarWebhook(msg);
}
