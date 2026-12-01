// Academorix file contract:
// Purpose: The raw unsigned Footbar webhook endpoint (path token, dedupe, queue, ack; with wearables.webhookAuthV2 also token rotation, replay window and rate limits) and the worker that re-fetches the session through the API and imports it.
// Boundary: what footbar-webhook.action declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { type FootbarClient } from "@academorix/footbar";
import { api } from "encore.dev/api";
import { error, warn, info } from "encore.dev/log";

import {
  clientIpFrom,
  consume,
  countMiss,
  limitNetworkOf,
  secondsLeft,
  skipIp,
  spent,
  writeRateLimited,
} from "../../../../../../lib/rate-limit";
import { recordSystemAudit } from "../../../../audit-publish";
import { footbarWebhookToken } from "../services/footbar-config.service";
import { webhookAuthV2On } from "../services/webhook-auth-flag.service";
import { purgeConnection } from "../../../../connect";
import { ConnectionRow, EptsRow, SessionRow, type Connection } from "../../../../entities";
import { publicLimits } from "../../../../limits";
import {
  footbarWebhookReceived,
  wearableConnectionChanged,
  type FootbarWebhookReceived,
} from "../events/wearable-events.event";
import { budget, clientFor } from "../services/footbar-client.service";
import { familyConsented } from "../services/family-consent.service";
import {
  consentAnswerFrom,
  consentQuestions,
  deliveryOutcome,
  planFanout,
  type AcademyResult,
  type AcademyStep,
  type FanoutTarget,
} from "../functions/webhook-fanout.function";
import {
  runIntake,
  webhookPathToken,
  WEBHOOK_DEDUPE_TTL_DAYS,
  WEBHOOK_MISS_RULE,
  WEBHOOK_RATE_RULE,
  type IntakeResult,
} from "../functions/webhook-auth.function";
import { getOrm } from "../../../../orm";
import { importSession, schedulingEvents, type EventSource } from "../../../../sessions";

/*
 * Footbar webhooks. Deliveries are UNSIGNED (Footbar offers no signature and publishes no source
 * IP ranges; checked 1 Dec 2026, see webhook-auth.function.ts), so:
 *   1. the URL carries an unguessable path token (FootbarWebhookPathToken) — anything else is 404;
 *   2. the body is a hint only: dedupe on (object_id, aspect_type, event_time), enqueue, ack 200;
 *   3. the worker re-fetches the session through the API with the stored token.
 * With `wearables.webhookAuthV2` on (ACA-2952): the token may be a rotation pair `<new>,<old>`,
 * a value under 32 characters counts as unset, events outside the replay window are dropped, the
 * dedupe keys expire after WEBHOOK_DEDUPE_TTL_DAYS, and each client network is rate limited.
 * `authorized: "false"` revokes the connection and purges its tokens.
 * Logs carry outcomes only: never the token, the body or a value from it.
 */

export type { IntakeResult };

/** The flag-on extras for `acceptFootbarWebhook`; omitted = the intake as before ACA-2952. */
export interface IntakeOptions {
  authV2: boolean;
  /** The clock the replay window is read at (tests pin it). */
  now?: number;
}

/** The intake's logic (exported for tests: the configured token is passed in). */
export async function acceptFootbarWebhook(
  pathToken: string,
  configured: string | null,
  body: string,
  options: IntakeOptions = { authV2: false },
): Promise<IntakeResult> {
  const authV2 = options.authV2;
  return runIntake(
    pathToken,
    configured,
    body,
    { authV2, now: options.now ?? Date.now() },
    {
      remember: async (key) => {
        const orm = await getOrm();
        const fresh = await withGlobal(orm, (em) =>
          em.execute<{ idempotency_key: string }[]>(
            `INSERT INTO webhook_deliveries (idempotency_key, received_at) VALUES (?, now())
             ON CONFLICT (idempotency_key) DO NOTHING RETURNING idempotency_key`,
            [key],
          ),
        );
        if (fresh.length && authV2) await purgeOldDeliveries();
        return fresh.length > 0;
      },
      enqueue: async (e) => {
        await footbarWebhookReceived.publish({
          idempotencyKey: e.idempotencyKey,
          kind: e.kind,
          aspect: e.kind === "session" ? e.aspect : null,
          sessionId: e.kind === "session" ? e.sessionId : null,
          userId: e.userId,
          eventTime: e.eventTime,
        });
      },
    },
  );
}

/**
 * The dedupe store's TTL (flag on): delete a bounded batch of keys older than
 * WEBHOOK_DEDUPE_TTL_DAYS on each new delivery. Longer than the replay window, so a replay is
 * either still a duplicate or already stale; longer than the settings view's 7-day health count.
 */
async function purgeOldDeliveries(): Promise<void> {
  try {
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.execute(
        `DELETE FROM webhook_deliveries WHERE idempotency_key IN (
           SELECT idempotency_key FROM webhook_deliveries
           WHERE received_at < now() - make_interval(days => ?) LIMIT 200)`,
        [WEBHOOK_DEDUPE_TTL_DAYS],
      ),
    );
  } catch (e) {
    warn("footbar webhook: dedupe purge failed", { error: e instanceof Error ? e.name : "error" });
  }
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
    const authV2 = await webhookAuthV2On();
    // Rate limits (flag on): per client network; the miss-only rule refuses a token guesser.
    const ip = authV2 ? clientIpFrom(req.headers) : "unknown";
    const network = authV2 && !skipIp(ip) ? limitNetworkOf(ip) : null;
    if (network) {
      if (await spent(publicLimits, WEBHOOK_MISS_RULE, network)) {
        info("footbar webhook refused", { outcome: "rate_limited_misses" });
        writeRateLimited(resp, secondsLeft(WEBHOOK_MISS_RULE));
        return;
      }
      const d = await consume(publicLimits, WEBHOOK_RATE_RULE, network);
      if (!d.allowed) {
        info("footbar webhook refused", { outcome: "rate_limited" });
        writeRateLimited(resp, d.retryAfter);
        return;
      }
    }
    try {
      const token = webhookPathToken(req.url, authV2);
      // Flag on: a body we can't read (too large) is checked as an empty one AFTER the token, so
      // a wrong token still answers 404 (and counts as a miss) whatever the body; flag off, the
      // read error answers 200 as before.
      const body = authV2 ? await readBody(req).catch(() => "") : await readBody(req);
      r = await acceptFootbarWebhook(token, footbarWebhookToken(), body, { authV2 });
    } catch (e) {
      error("footbar webhook intake failed", {
        error: e instanceof Error ? e.name : "unknown",
      });
      r = { status: 200, outcome: "ignored" };
    }
    if (network && r.outcome === "not_found")
      await countMiss(publicLimits, WEBHOOK_MISS_RULE, network);
    if (r.outcome !== "queued" && r.outcome !== "duplicate")
      info("footbar webhook not queued", { outcome: r.outcome, reason: r.reason ?? null });
    if (r.token === "previous")
      info("footbar webhook on the previous path token: finish the rotation", {});
    resp.statusCode = r.status;
    resp.setHeader("content-type", "application/json");
    resp.end(JSON.stringify({ ok: r.status === 200 }));
  },
);

// --- the worker --------------------------------------------------------------------------------------

export type WorkerClient = (tenantId: string, connectionId: string) => FootbarClient;

/** One academy's result, for tests (each connection holding the Footbar user reports once). */
export type AcademyReport = (tenantId: string, result: AcademyResult) => void;

/**
 * Process one delivery for every connection holding that Footbar user (exported for tests).
 * Every academy is planned before anything is imported: the family consent is asked per academy,
 * per child (webhook-fanout.function.ts), so a safety answer that fails stops the delivery (it is
 * retried) before any import, and one academy's consent never lets another academy import.
 */
export async function processFootbarWebhook(
  msg: FootbarWebhookReceived,
  deps: { client?: WorkerClient; events?: EventSource; onAcademy?: AcademyReport } = {},
): Promise<string> {
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ connection_id: string; tenant_id: string }[]>(
      "SELECT connection_id::text, tenant_id::text FROM footbar_users WHERE external_user_id = ?",
      [String(msg.userId)],
    ),
  );
  const targets: (FanoutTarget & { row: Connection | null })[] = [];
  for (const t of rows) {
    const tenantId = toPublicId("tenant", t.tenant_id);
    const connectionId = toPublicId("connection", t.connection_id);
    const row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ConnectionRow, { id: connectionId as never }),
    );
    targets.push({ tenantId, connectionId, connection: row, row });
  }
  // No family consent (owner decision of 27 Nov 2026): the session is not fetched or imported.
  // Asked for every academy before any import; each academy answers for its own children only.
  const allowed = new Map<string, Set<string>>();
  for (const [tenantId, athleteIds] of consentQuestions(msg, targets))
    allowed.set(tenantId, await familyConsented(tenantId, athleteIds));
  const steps = planFanout(msg, targets, consentAnswerFrom(allowed));

  const results: AcademyResult[] = [];
  for (const [i, t] of targets.entries()) {
    const result = await runStep(steps[i] ?? "none", t, msg, deps);
    deps.onAcademy?.(t.tenantId, result);
    results.push(result);
  }
  const outcome = deliveryOutcome(targets.length, results);
  await withGlobal(orm, (em) =>
    em.execute(
      "UPDATE webhook_deliveries SET processed_at = now(), outcome = ? WHERE idempotency_key = ?",
      [outcome, msg.idempotencyKey],
    ),
  );
  return outcome;
}

/** Run one academy's planned step. */
async function runStep(
  step: AcademyStep,
  t: FanoutTarget & { row: Connection | null },
  msg: FootbarWebhookReceived,
  deps: { client?: WorkerClient; events?: EventSource },
): Promise<AcademyResult> {
  const { tenantId, connectionId, row } = t;
  if (step === "skipped_family_consent") return step;
  if (step === "none" || !row) return "none";
  const orm = await getOrm();
  if (step === "revoke") {
    await revokeFromWebhook(tenantId, connectionId);
    return "none";
  }
  if (step === "destroy") {
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const s = await em.findOne(SessionRow, {
        connectionId: connectionId as never,
        externalId: String(msg.sessionId),
      });
      if (!s) return;
      await em.nativeDelete(EptsRow, { wearableSessionId: s.id as never });
      await em.nativeDelete(SessionRow, { id: s.id as never });
    });
    return "none";
  }
  if (msg.sessionId === null) return "none";
  if (!(await budget().canSpend(1))) {
    warn("footbar weekly budget exhausted; webhook re-fetch deferred", { connectionId });
    return "deferred_budget";
  }
  const client = (deps.client ?? ((a, b) => clientFor(a, b)))(tenantId, connectionId);
  const detail = await client.session(msg.sessionId);
  await importSession(tenantId, row, detail, deps.events ?? schedulingEvents);
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.nativeUpdate(ConnectionRow, { id: connectionId as never }, { lastSyncAt: new Date() }),
  );
  return "processed";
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
