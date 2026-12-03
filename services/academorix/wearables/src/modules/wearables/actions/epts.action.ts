// Academorix file contract:
// Purpose: epts, part of this unit.
// Boundary: what epts declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { checkEptsEligible, EPTS_PRICE_MINOR, type WearableActivity } from "@academorix/domain";
import {
  aggregateTracking,
  FootbarHttpError,
  FootbarReconnectRequired,
  SPEED_BANDS,
  summarizeEptsEvents,
  type FootbarClient,
} from "@academorix/footbar";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { randomToken, safeEqual, sha256Hex } from "@academorix/backend-kit/token-crypto";
import type { ActionContext, ActionResult } from "#lib/kit/action";
import { gate } from "../functions/gate.function";
import {
  allowedForAthlete,
  athleteAccess,
  requireForAthlete,
} from "../access/athlete-access.policy";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { footbarConfig } from "../services/footbar-config.service";
import {
  ConnectionRow,
  EptsRow,
  SessionRow,
  type EptsSummary,
} from "../../../database/entities/entities";
import { eptsView, eptsWire, type EptsTimelineWire } from "../functions/epts-view.function";
import { familyConsented, requireFamilyConsent } from "../services/family-consent.service";
import {
  eptsJobRequested,
  wearableCostIncurred,
  type EptsJob,
} from "../events/wearable-events.event";
import { clientFor } from "../services/footbar-client.service";
import { getOrm } from "../../../database/orm";
import { callerName } from "./caller-name";

/*
 * EPTS (paid match timelines). Coach-triggered, per session, behind a cost confirmation:
 *
 *   quote   → price for the tier + a confirmation token (SHA-256 stored, 10 min)
 *   fetch   → token checked → `queued` → the `epts-job-requested` queue
 *   job     → tracking stream → `aggregateTracking`, events stream → `summarizeEptsEvents`;
 *             only the aggregates are stored. 503 + Retry-After (timeline still computing) →
 *             `preparing` and the queue redelivers later; only a 200 is billed, and a billed
 *             tracking call is never repeated (its aggregate is kept while events are pending).
 *   cost    → `wearable-cost-incurred` once per request (be-money posts it to the ledger).
 */

const QUOTE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 20;

/** Why a confirmed request did not run: the family consent was withdrawn before its job. */
export const FAMILY_CONSENT_SKIPPED = "Skipped: the family data consent was withdrawn";

export interface EptsQuoteWire {
  wearableSessionId: string;
  units: number;
  price: { amountMinor: number; currency: string };
  tier: string;
  confirmationToken: string;
  expiresAt: string;
  alreadyFetched: boolean;
}

/** Price a timeline fetch and hand out a short-lived confirmation token. */
export const quoteEpts = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/wearables/epts/quote" },
  async (req: { wearableSessionId: string }): Promise<EptsQuoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("wearables", a.tenantID);
      fromPublicId("wearableSession", req.wearableSessionId);
      const cfg = footbarConfig();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const s = await em.findOne(SessionRow, { id: req.wearableSessionId as never });
        if (!s) throw coded.notFound("wearables_session_not_found", "session not found");
        await requireForAthlete(a, "wearables.epts.fetch", await athleteAccess(em, s.athleteId));
        const why = checkEptsEligible({ activity: s.activity as WearableActivity });
        if (why) throw coded.failedPrecondition("wearables_epts_not_allowed_now", why);
        const token = randomToken();
        const now = new Date();
        const row = em.create(EptsRow, {
          id: newPublicId("eptsRequest") as never,
          tenantId: a.tenantID as never,
          wearableSessionId: s.id as never,
          requestedBy: a.userID as never,
          requestedByName: await callerName(a),
          status: "quoted",
          tokenHash: sha256Hex(token),
          quoteExpiresAt: new Date(now.getTime() + QUOTE_TTL_MS),
          priceMinor: EPTS_PRICE_MINOR[cfg.tier],
          currency: "EUR",
          tier: cfg.tier,
          attempts: 0,
          createdAt: now,
          updatedAt: now,
        });
        const ready = await em.count(EptsRow, {
          wearableSessionId: s.id as never,
          status: "ready",
        });
        await em.flush();
        return {
          wearableSessionId: s.id,
          units: 1,
          price: { amountMinor: row.priceMinor, currency: row.currency },
          tier: row.tier,
          confirmationToken: token,
          expiresAt: row.quoteExpiresAt.toISOString(),
          alreadyFetched: ready > 0,
        };
      });
    }),
);

export interface FetchEptsRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  wearableSessionId: string;
  confirmationToken: string;
}

/** `fromPublicId` of the session id, before the replay lookup. */
export function prepareFetchRequest(req: FetchEptsRequest): string {
  fromPublicId("wearableSession", req.wearableSessionId);
  return req.wearableSessionId;
}

/** Confirm a quote (the cost was shown) and queue the paid fetch: the transaction's part. */
export async function fetchEptsHandler(
  { a, em }: ActionContext,
  req: FetchEptsRequest,
  _sessionId: string,
): Promise<ActionResult<EptsTimelineWire>> {
  const s = await em.findOne(SessionRow, { id: req.wearableSessionId as never });
  if (!s) throw coded.notFound("wearables_session_not_found", "session not found");
  const acc = await athleteAccess(em, s.athleteId);
  await requireForAthlete(a, "wearables.epts.fetch", acc);
  // A paid fetch processes the child's data: it needs the first-use family consent (27 Nov 2026).
  await requireFamilyConsent(a, s.athleteId);
  const quotes = await em.find(EptsRow, {
    wearableSessionId: s.id as never,
    status: "quoted",
    requestedBy: a.userID as never,
  });
  const hash = sha256Hex(req.confirmationToken ?? "");
  const q = quotes.find((x) => safeEqual(x.tokenHash, hash));
  if (!q || q.quoteExpiresAt.getTime() <= Date.now())
    throw coded.failedPrecondition(
      "wearables_price_confirmation_expired_ask",
      "the price confirmation expired — ask for a new quote",
    );
  Object.assign(q, { status: "queued", updatedAt: new Date() });
  await em.flush();
  const view = eptsWire(q);
  return {
    out: view,
    audit: {
      scopePath: acc.scopePath ?? "root",
      target: { type: "epts_request", id: q.id, athleteId: s.athleteId, label: "EPTS timeline" },
      changes: [{ field: "cost", after: view.cost, class: "internal" }],
    },
  };
}

/** After the commit and before the audit line: queue the job (`out.requestId` is the request's id). */
export async function publishEptsJob(
  a: { tenantID: string },
  _req: FetchEptsRequest,
  out: EptsTimelineWire,
): Promise<void> {
  await eptsJobRequested.publish({ tenantId: a.tenantID, eptsRequestId: out.requestId });
}

/** `fromPublicId` of the session id, before a connection is used. */
export function prepareTimelineRequest(req: { wearableSessionId: string }): string {
  fromPublicId("wearableSession", req.wearableSessionId);
  return req.wearableSessionId;
}

/** The latest timeline for a session (null before any confirmed fetch). */
export async function eptsTimelineHandler(
  { a, em }: ActionContext,
  _req: { wearableSessionId: string },
  wearableSessionId: string,
): Promise<{ timeline: EptsTimelineWire | null }> {
  const s = await em.findOne(SessionRow, { id: wearableSessionId as never });
  if (!s) throw coded.notFound("wearables_session_not_found", "session not found");
  const acc = await athleteAccess(em, s.athleteId);
  if (!(await allowedForAthlete(a, "wearables.view", acc)))
    throw coded.notFound("wearables_session_not_found", "session not found");
  // The child's data is served only while the family consent stands (as video and AI reads).
  await requireFamilyConsent(a, s.athleteId);
  return { timeline: await eptsView(em, s.id) };
}

// --- the job -----------------------------------------------------------------------------------------

/** Thrown to have the queue redeliver later (503 + Retry-After, 429, a transient failure). */
export class EptsNotReady extends Error {
  constructor(readonly retryAfterS: number | null) {
    super("EPTS timeline not ready");
    this.name = "EptsNotReady";
  }
}

export type ClientFactory = (tenantId: string, connectionId: string) => FootbarClient;

const defaultClient: ClientFactory = (t, c) => clientFor(t, c, { maxAttempts: 1 });

/**
 * Run one confirmed request. Idempotent: a `ready` request is left alone, a billed tracking
 * aggregate is reused, and the cost event is published once (cost_recorded_at latch).
 */
export async function runEptsJob(
  job: EptsJob,
  makeClient: ClientFactory = defaultClient,
): Promise<EptsTimelineWire | null> {
  const orm = await getOrm();
  const ctx = { tenantID: job.tenantId };
  const loaded = await withTenant(orm, ctx, async (em) => {
    const r = await em.findOne(EptsRow, { id: job.eptsRequestId as never });
    if (!r || r.status === "ready" || r.status === "failed" || r.status === "quoted") return null;
    const s = await em.findOneOrFail(SessionRow, { id: r.wearableSessionId as never });
    const c = await em.findOne(ConnectionRow, { id: s.connectionId as never });
    return { r, s, c };
  });
  if (!loaded) return null;
  const { r, s, c } = loaded;
  const save = (patch: Partial<Record<string, unknown>>) =>
    withTenant(orm, ctx, async (em) => {
      const row = await em.findOneOrFail(EptsRow, { id: r.id as never });
      // A duplicate delivery that loaded the row earlier must not regress a finished request.
      if (row.status === "ready" || row.status === "failed") return row;
      Object.assign(row, patch, { updatedAt: new Date() });
      await em.flush();
      return row;
    });
  if (!c || c.status !== "connected") {
    const row = await save({
      status: "failed",
      error: "Footbar is not connected for this athlete",
    });
    return eptsWire(row);
  }
  // Confirmed before a withdrawal of the family consent: skipped when it runs, before any paid
  // call (the audit line carries ids only).
  if (!(await familyConsented(job.tenantId, [s.athleteId])).has(s.athleteId)) {
    const row = await save({ status: "failed", error: FAMILY_CONSENT_SKIPPED });
    await recordSystemAudit(job.tenantId, "EPTS job", {
      action: "epts_request.skipped",
      scopePath: "root",
      target: { type: "epts_request", id: r.id, athleteId: s.athleteId, label: "EPTS timeline" },
    });
    return eptsWire(row);
  }
  const client = makeClient(job.tenantId, c.id);
  const externalId = Number(s.externalId);
  let summary: EptsSummary | null = r.summary ?? null;
  try {
    if (!summary) {
      const tracking = await aggregateTracking(await client.eptsTracking(externalId));
      summary = {
        speedBands: SPEED_BANDS.map((b) => ({
          key: b.key,
          label: b.label,
          ...tracking.bands[b.key],
        })),
        highAccCount: tracking.highAccCount,
        highDecCount: tracking.highDecCount,
        maxSpeedMps: tracking.maxSpeedMps,
        distanceM: tracking.distanceM,
        gestureSeconds: {},
        shots: [],
        phases: [],
      };
      // Billed: keep the aggregate so a retry never calls tracking again, and record the cost once.
      await save({ summary, status: "preparing", retryAfterS: null });
      await recordCost(job.tenantId, r.id);
    }
    const events = await summarizeEptsEvents(
      await client.eptsEvents(externalId),
      s.endsAt.toISOString(),
    );
    summary = {
      ...summary,
      gestureSeconds: events.gestureSeconds,
      shots: events.shots,
      phases: events.phases.map((p) => ({ at: p.at, phase: p.phase })),
    };
    const row = await save({
      summary,
      status: "ready",
      retryAfterS: null,
      nextAttemptAt: null,
      error: null,
    });
    await recordSystemAudit(job.tenantId, "EPTS job", {
      action: "epts_request.completed",
      scopePath: "root",
      target: { type: "epts_request", id: r.id, athleteId: s.athleteId, label: "EPTS timeline" },
    });
    return eptsWire(row);
  } catch (e) {
    if (e instanceof FootbarReconnectRequired) {
      const row = await save({ status: "failed", error: "Footbar needs to be reconnected" });
      return eptsWire(row);
    }
    const attempts = r.attempts + 1;
    if (
      e instanceof FootbarHttpError &&
      (e.status === 503 || e.status === 429) &&
      attempts < MAX_ATTEMPTS
    ) {
      const wait = e.retryAfterS ?? Math.min(600, 30 * 2 ** Math.min(attempts, 5));
      await save({
        status: "preparing",
        attempts,
        retryAfterS: wait,
        nextAttemptAt: new Date(Date.now() + wait * 1000),
      });
      throw new EptsNotReady(wait);
    }
    if (
      attempts >= MAX_ATTEMPTS ||
      (e instanceof FootbarHttpError && e.status >= 400 && e.status < 500)
    ) {
      const row = await save({
        status: "failed",
        attempts,
        error: "Footbar couldn't provide this timeline",
      });
      warn("epts request failed", {
        eptsRequestId: r.id,
        status: e instanceof FootbarHttpError ? e.status : null,
      });
      return eptsWire(row);
    }
    await save({ attempts });
    throw e;
  }
}

async function recordCost(tenantId: string, eptsRequestId: string): Promise<void> {
  const orm = await getOrm();
  const latched = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const r = await em.findOneOrFail(EptsRow, { id: eptsRequestId as never });
    if (r.costRecordedAt) return null;
    r.costRecordedAt = new Date();
    await em.flush();
    const s = await em.findOneOrFail(SessionRow, { id: r.wearableSessionId as never });
    return { r, s };
  });
  if (!latched) return;
  const { r, s } = latched;
  await wearableCostIncurred.publish({
    version: 1,
    dedupeKey: `ept:${r.id}`,
    tenantId,
    provider: "footbar",
    kind: "epts",
    eptsRequestId: r.id,
    wearableSessionId: s.id,
    athleteId: s.athleteId,
    units: 1,
    amountMinor: r.priceMinor,
    currency: r.currency,
    tier: r.tier,
    requestedByUserId: r.requestedBy,
    occurredAt: new Date().toISOString(),
  });
}

/** The `wearables-epts-job` handler: 503 + Retry-After / 429 throw and the queue redelivers with backoff. */
export async function handleEptsJob(job: EptsJob): Promise<void> {
  await runEptsJob(job);
}
