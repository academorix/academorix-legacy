// Academorix file contract:
// Purpose: The raw unsigned Footbar webhook endpoint (path token, dedupe, queue, ack; with wearables.webhookAuthV2 also token rotation, replay window and rate limits) and the worker that re-fetches the session through the API and imports it (and, flag on, checks a revoke claim with Footbar before any purge).
// Boundary: what footbar-webhook.action declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { type FootbarClient } from "@academorix/footbar";
import type { IncomingMessage, ServerResponse } from "node:http";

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
} from "../../../../../../platform/service-kit/rate-limit";
import { recordSystemAudit } from "../functions/audit-publish.function";
import {
  footbarClientSecret,
  footbarConfig,
  footbarFetch,
  footbarWebhookToken,
} from "../services/footbar-config.service";
import { webhookAuthV2On } from "../services/webhook-auth-flag.service";
import { purgeConnection } from "./connect.action";
import {
  ConnectionRow,
  EptsRow,
  SessionRow,
  type Connection,
} from "../../../database/entities/entities";
import { publicLimits } from "../services/limits.service";
import {
  footbarWebhookReceived,
  wearableConnectionChanged,
  type FootbarWebhookReceived,
} from "../events/wearable-events.event";
import { advisoryLock, budget, clientFor, tokenStore } from "../services/footbar-client.service";
import { familyConsented } from "../services/family-consent.service";
import { gate } from "../functions/gate.function";
import {
  consentAnswerFrom,
  consentQuestions,
  deliveryOutcome,
  moduleAnswerFrom,
  moduleQuestions,
  planFanout,
  type AcademyResult,
  type AcademyStep,
  type FanoutTarget,
} from "../functions/webhook-fanout.function";
import {
  runIntake,
  webhookPathToken,
  webhookQueryToken,
  WEBHOOK_DEDUPE_TTL_DAYS,
  WEBHOOK_MISS_RULE,
  WEBHOOK_RATE_RULE,
  type IntakeResult,
} from "../functions/webhook-auth.function";
import {
  probeStoredToken,
  retryRevokeClaim,
  revokeStepMode,
  runRevokeClaim,
  type RevokeCheckMark,
  type RevokeClaimOutcome,
  type RevokeProbeAnswer,
} from "../functions/revoke-check.function";
import { legacyOpen } from "../../../../../../platform/service-kit/legacy-window";
import { getOrm } from "../../../database/orm";
import { importSession, schedulingEvents, type EventSource } from "../services/sessions.service";

/*
 * Footbar webhooks. Deliveries are UNSIGNED (Footbar offers no signature and publishes no source
 * IP ranges; checked 1 Dec 2026, see webhook-auth.function.ts), so:
 *   1. the URL carries an unguessable path token (FootbarWebhookPathToken) — anything else is 404;
 *   2. the body is a hint only: dedupe on (object_id, aspect_type, event_time), enqueue, ack 200;
 *   3. the worker re-fetches the session through the API with the stored token.
 * With `wearables.webhookAuthV2` on (ACA-2952): the token may be a rotation pair `<new>,<old>`,
 * a value under 32 characters counts as unset, events outside the replay window are dropped, the
 * dedupe keys expire after WEBHOOK_DEDUPE_TTL_DAYS, and each client network is rate limited. A
 * dropped stale event is counted on the user's link rows and a daily reconcile imports what it
 * missed (ACA-2983, webhook-reconcile.action.ts).
 * `authorized: "false"` revokes the connection and purges its tokens: flag off on the body's word
 * (as before); flag on (ACA-2981) only once the Footbar API refuses the stored token (401 or
 * invalid_grant). Unreachable: "check pending" and a bounded retry; a valid token: the claim is
 * refused and counted as a path-token miss (revoke-check.function.ts).
 * Logs carry outcomes and ids only: never the token, the body or a value from it.
 */

export type { IntakeResult };

/** The flag-on extras for `acceptFootbarWebhook`; omitted = the intake as before ACA-2952. */
export interface IntakeOptions {
  authV2: boolean;
  /** The clock the replay window is read at (tests pin it). */
  now?: number;
  /**
   * The sender's rate-limit network (flag on): carried on a deauthorization only, so the worker
   * can count a refused revoke claim as a path-token miss on the network that sent it.
   */
  network?: string | null;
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
          ...(authV2 && e.kind === "deauthorized" ? { network: options.network ?? null } : {}),
        });
      },
      noteStale: authV2 ? (e) => countStaleDrop(e.userId) : undefined,
    },
  );
}

/**
 * A stale delivery was dropped (flag on; ACA-2983): count it on the Footbar user's link rows, so
 * the daily reconcile (webhook-reconcile.action.ts) reads that user's recent sessions. A user we
 * don't know matches no row. The count carries no body value and no session id.
 */
async function countStaleDrop(userId: number): Promise<void> {
  const orm = await getOrm();
  await withGlobal(orm, (em) =>
    em.execute(
      `UPDATE footbar_users
          SET stale_events = stale_events + 1, stale_since = COALESCE(stale_since, now())
        WHERE external_user_id = ?`,
      [String(userId)],
    ),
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

/** Reads the token of one delivery: the query form, or the legacy path form inside its window. */
type TokenOf = (url: string | undefined, authV2: boolean) => string;

/** One delivery (both URL forms share it): limits, token, intake, answer. */
async function serveFootbarWebhook(
  req: IncomingMessage,
  resp: ServerResponse,
  tokenOf: TokenOf,
): Promise<void> {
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
    const token = tokenOf(req.url, authV2);
    // Flag on: a body we can't read (too large) is checked as an empty one AFTER the token, so
    // a wrong token still answers 404 (and counts as a miss) whatever the body; flag off, the
    // read error answers 200 as before.
    const body = authV2 ? await readBody(req).catch(() => "") : await readBody(req);
    r = await acceptFootbarWebhook(token, footbarWebhookToken(), body, { authV2, network });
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
}

/**
 * `POST /integrations/footbar/webhook?token=<token>` — PUBLIC by necessity (Footbar → us), open on
 * purpose in flags.gates.ts (ACA-3064): the token is checked (404 otherwise); an academy with
 * `wearables` off imports nothing from the delivery (processFootbarWebhook). Unsigned
 * (Footbar offers no signature and publishes no source ranges; checked 1 Dec 2026). The URL secret
 * rides the QUERY of this sensitive raw endpoint, never a path segment (ACA-2952 trace leak f2):
 * Encore records the path (`/integrations/footbar/webhook`) and keeps no query on a sensitive
 * endpoint (webhookQueryToken). The callback registered with Footbar is
 * `{API}/integrations/footbar/webhook?token=<FootbarWebhookPathToken>`.
 */
export const footbarWebhookByQuery = api.raw(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/integrations/footbar/webhook",
    sensitive: true,
  },
  (req, resp) => serveFootbarWebhook(req, resp, (url) => webhookQueryToken(url)),
);

/**
 * `POST /integrations/footbar/webhook/:token` — LEGACY (trace leak f2): the callback registered with
 * Footbar before the query form. It keeps taking deliveries (an ack only, never data) through
 * 2026-12-15 (lib/legacy-window.ts `footbarWebhook`), by which time a person re-registers the
 * callback in the Footbar developer portal (services/academorix/wearables/README.md); after it every
 * delivery on this path is 410 and the route is deleted. The path it is called on is recorded by
 * Encore: its trace sampling is 0% for the window (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const footbarWebhook = api.raw(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/integrations/footbar/webhook/:token",
    sensitive: true,
  },
  async (req, resp) => {
    if (!legacyOpen("footbarWebhook")) {
      resp.statusCode = 410;
      resp.setHeader("content-type", "application/json");
      resp.end(JSON.stringify({ ok: false }));
      return;
    }
    await serveFootbarWebhook(req, resp, webhookPathToken);
  },
);

// --- the worker --------------------------------------------------------------------------------------

export type WorkerClient = (tenantId: string, connectionId: string) => FootbarClient;

/** Is `wearables` on for this academy (its own answer)? Tests pass a fake. */
export type WearablesOn = (tenantId: string) => Promise<boolean>;

/** One academy's result, for tests (each connection holding the Footbar user reports once). */
export type AcademyReport = (tenantId: string, result: AcademyResult) => void;

/** Probes a connection's stored token with Footbar (tests pass a fake; never a real call). */
export type RevokeProbe = (tenantId: string, connectionId: string) => Promise<RevokeProbeAnswer>;

/** The worker's injections (tests); the handler passes none. */
export interface WorkerDeps {
  client?: WorkerClient;
  events?: EventSource;
  onAcademy?: AcademyReport;
  /** `wearables.webhookAuthV2` for this delivery; omitted = the flag's answer. */
  authV2?: boolean;
  /** The revoke check's probe (flag on); omitted = `probeStoredToken` against Footbar. */
  probe?: RevokeProbe;
  /** Each revoke claim's outcome (flag on), for tests. */
  onRevokeClaim?: (tenantId: string, connectionId: string, outcome: RevokeClaimOutcome) => void;
  /** The academy's `wearables` answer; omitted = the module gate's (moduleOnForAcademy). */
  moduleOn?: WearablesOn;
}

/** The delivery outcome while a revoke check waits for Footbar; the handler then throws (retry). */
export const REVOKE_CHECK_PENDING = "revoke_check_pending";

/**
 * Process one delivery for every connection holding that Footbar user (exported for tests).
 * Every academy is planned before anything is imported: the family consent is asked per academy,
 * per child (webhook-fanout.function.ts), so a safety answer that fails stops the delivery (it is
 * retried) before any import, and one academy's consent never lets another academy import.
 */
export async function processFootbarWebhook(
  msg: FootbarWebhookReceived,
  deps: WorkerDeps = {},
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
  // The webhook is open on purpose (ACA-3064): an academy with `wearables` off is accepted and
  // dropped (Footbar had its 2xx); nothing is fetched or imported there, and no consent is asked.
  const wearablesOn = deps.moduleOn ?? ((t: string) => gate.moduleOnForAcademy("wearables", t));
  const on = new Set<string>();
  for (const tenantId of moduleQuestions(msg, targets))
    if (await wearablesOn(tenantId)) on.add(tenantId);
  const moduleOn = moduleAnswerFrom(on);
  // No family consent (owner decision of 27 Nov 2026): the session is not fetched or imported.
  // Asked for every academy before any import; each academy answers for its own children only.
  const allowed = new Map<string, Set<string>>();
  for (const [tenantId, athleteIds] of consentQuestions(msg, targets, moduleOn))
    allowed.set(tenantId, await familyConsented(tenantId, athleteIds));
  const steps = planFanout(msg, targets, consentAnswerFrom(allowed), moduleOn);
  // A revoke is checked with Footbar first when the flag is on (ACA-2981).
  const authV2 = steps.includes("revoke") ? (deps.authV2 ?? (await webhookAuthV2On())) : false;

  const results: AcademyResult[] = [];
  let pending = false;
  for (const [i, t] of targets.entries()) {
    const step = steps[i] ?? "none";
    let result: AcademyResult;
    if (step === "revoke" && revokeStepMode(authV2) === "check_with_footbar" && t.row) {
      const claim = await checkRevokeClaim(t.tenantId, t.connectionId, msg, deps);
      deps.onRevokeClaim?.(t.tenantId, t.connectionId, claim);
      pending ||= retryRevokeClaim(claim);
      result = "none";
    } else result = await runStep(step, t, msg, deps);
    deps.onAcademy?.(t.tenantId, result);
    results.push(result);
  }
  const outcome = pending ? REVOKE_CHECK_PENDING : deliveryOutcome(targets.length, results);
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
  if (step === "skipped_module_off") return "none";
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

/**
 * The purge for a revoke: status revoked, tokens gone, the global user row deleted, the
 * "revoked" event and the audit line. With `checkStartedAt` (flag on, Footbar confirmed the
 * revoke) a connection reconnected after the check began is kept: false, nothing purged.
 */
async function revokeFromWebhook(
  tenantId: string,
  connectionId: string,
  checkStartedAt?: Date,
): Promise<boolean> {
  const orm = await getOrm();
  const now = new Date();
  const c = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOneOrFail(ConnectionRow, { id: connectionId as never });
    if (checkStartedAt && row.connectedAt && row.connectedAt > checkStartedAt) return null;
    await purgeConnection(em, row, "The player removed Academorix from Footbar", now);
    row.revokeCheck = null;
    await em.flush();
    return row;
  });
  if (!c) return false;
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
  return true;
}

// --- the revoke check (flag on, ACA-2981) ---------------------------------------------------------

/** One connection's `revoke_check` mark, or null. */
async function readRevokeMark(
  tenantId: string,
  connectionId: string,
): Promise<RevokeCheckMark | null> {
  const orm = await getOrm();
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ revoke_check: RevokeCheckMark | null }[]>(
      "SELECT revoke_check FROM connections WHERE id = ?",
      [fromPublicId("connection", connectionId)],
    ),
  );
  return rows[0]?.revoke_check ?? null;
}

/** Compare-and-set of the mark on a live connection (jsonb equality); false when it moved. */
async function swapRevokeMark(
  tenantId: string,
  connectionId: string,
  expected: RevokeCheckMark | null,
  next: RevokeCheckMark | null,
): Promise<boolean> {
  const orm = await getOrm();
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE connections SET revoke_check = ?::jsonb
       WHERE id = ? AND status = 'connected' AND revoke_check IS NOT DISTINCT FROM ?::jsonb
       RETURNING id`,
      [
        next ? JSON.stringify(next) : null,
        fromPublicId("connection", connectionId),
        expected ? JSON.stringify(expected) : null,
      ],
    ),
  );
  return rows.length > 0;
}

/**
 * The real probe: one read-only call with the stored token, metered against the weekly budget.
 * A spent budget is "unreachable" (nothing purged; the check retries, then gives up).
 */
async function probeWithFootbar(
  tenantId: string,
  connectionId: string,
): Promise<RevokeProbeAnswer> {
  if (!(await budget().canSpend(1))) return "unreachable";
  const store = tokenStore(tenantId);
  const cfg = footbarConfig();
  return probeStoredToken({
    connectionId,
    readTokens: () => store.get(connectionId),
    saveTokens: (t) => store.save(connectionId, t),
    lock: advisoryLock,
    fetch: footbarFetch,
    baseUrl: cfg.baseUrl,
    clientId: cfg.clientId,
    clientSecret: footbarClientSecret(),
    onRequest: async () => {
      await budget().record(1);
    },
  });
}

/** One academy's revoke claim, checked with Footbar (revoke-check.function.ts). */
async function checkRevokeClaim(
  tenantId: string,
  connectionId: string,
  msg: FootbarWebhookReceived,
  deps: WorkerDeps,
): Promise<RevokeClaimOutcome> {
  const probe = deps.probe ?? probeWithFootbar;
  const outcome = await runRevokeClaim(msg.idempotencyKey, {
    now: () => Date.now(),
    readMark: () => readRevokeMark(tenantId, connectionId),
    swapMark: (expected, next) => swapRevokeMark(tenantId, connectionId, expected, next),
    probe: () => probe(tenantId, connectionId),
    purge: (checkStartedAt) => revokeFromWebhook(tenantId, connectionId, checkStartedAt),
    refused: async (reason) => {
      warn("footbar webhook: revoke claim refused", { tenantId, connectionId, reason });
      // The path-token miss and abuse rule, on the network that sent the claim (flag-on intake).
      if (msg.network)
        await countMiss(publicLimits, WEBHOOK_MISS_RULE, msg.network).catch(() => undefined);
    },
  });
  info("footbar webhook: revoke check", { tenantId, connectionId, outcome });
  return outcome;
}

/**
 * The `wearables-webhook-worker` handler. A revoke check still waiting for Footbar throws, so the
 * subscription redelivers the delivery on its retry policy (the check's bounded schedule).
 */
export async function handleWebhookDelivery(msg: FootbarWebhookReceived): Promise<void> {
  const outcome = await processFootbarWebhook(msg);
  if (outcome === REVOKE_CHECK_PENDING)
    throw new Error("footbar revoke check pending: Footbar unreachable, retried");
}
