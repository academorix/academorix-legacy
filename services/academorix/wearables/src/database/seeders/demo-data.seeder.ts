// Academorix file contract:
// Purpose: demo data, part of this unit.
// Boundary: what demo-data declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { coded } from "#lib/errors";
import { checkCanConnect, WEARABLE_PROVIDERS, type SportKey } from "@academorix/domain";
import { sessionDetailSchema, type FootbarSessionDetail } from "@academorix/footbar";
import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "#lib/seed/tenant-data";
import { athleteAccess } from "../../modules/wearables/access/athlete-access.policy";
import { consentGiverReads } from "../../modules/wearables/access/consent-giver.policy";
import { ConnectionRow, ConsentRow, SessionRow } from "../entities/entities";
import { getOrm } from "../orm";
import { importSession } from "../../modules/wearables/services/sessions.service";

/*
 * Demo-world bookkeeping on this service's own database (services/platform/service-kit/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/wearables/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return { service: "wearables", tables: await countTenantRows(await getOrm(), req.tenantIds) };
  },
);

// --- demo world: the Footbar SANDBOX link of one football athlete ---------------------------------

export interface DemoFootbarSandboxRequest {
  /** Public tenant id (`ten_…`) — server-to-server only (the demo-world run). */
  tenantId: string;
  /** A football athlete (`ath_…`). */
  athleteId: string;
  /** The guardian (`usr_…`) who recorded the consent and connected. */
  guardianUserId: string;
  /** The run's clock (ISO); sessions are placed in the weeks before it. */
  now: string;
}

export interface DemoFootbarSandboxResponse {
  connectionId: string;
  consentCreated: boolean;
  connectionCreated: boolean;
  sessionsImported: number;
  sessionIds: string[];
}

const DAY_MS = 86_400_000;

/** Four sessions (fake provider ids, numbers in a 9-year-old's range) — training, match, small-sided. */
const SANDBOX_SESSIONS = [
  {
    id: 7_100_001,
    daysAgo: 23,
    hour: 15,
    mins: 75,
    type: "tr",
    title: "Training",
    sprint: 6.1,
    acc: 2.9,
    shots: 4,
    shot: 14.2,
    dist: 3150,
  },
  {
    id: 7_100_002,
    daysAgo: 16,
    hour: 9,
    mins: 60,
    type: "11",
    title: "vs Marina Sharks",
    sprint: 6.6,
    acc: 2.7,
    shots: 3,
    shot: 15.8,
    dist: 3820,
  },
  {
    id: 7_100_003,
    daysAgo: 9,
    hour: 15,
    mins: 70,
    type: "ss",
    title: "Small-sided games",
    sprint: 6.4,
    acc: 2.6,
    shots: 6,
    shot: 15.1,
    dist: 3410,
  },
  {
    id: 7_100_004,
    daysAgo: 2,
    hour: 9,
    mins: 60,
    type: "11",
    title: "vs Jumeirah Academy",
    sprint: 6.9,
    acc: 2.5,
    shots: 5,
    shot: 16.4,
    dist: 4020,
  },
] as const;

function sandboxDetail(s: (typeof SANDBOX_SESSIONS)[number], now: Date): FootbarSessionDetail {
  const day = new Date(now.getTime() - s.daysAgo * DAY_MS);
  day.setUTCHours(s.hour - 4, 0, 0, 0); // Dubai local time → UTC
  const stop = new Date(day.getTime() + s.mins * 60_000);
  const slices = Array.from({ length: Math.floor(s.mins / 5) }, (_, i) => ({
    index: new Date(day.getTime() + i * 300_000).toISOString(),
    low: 120 + ((i * 37) % 60),
    normal: 90 + ((i * 53) % 80),
    high: 10 + ((i * 29) % 30),
  }));
  return sessionDetailSchema.parse({
    id: s.id,
    start_date: day.toISOString(),
    stop_date: stop.toISOString(),
    playing_time: s.mins * 60 * 0.85,
    title: s.title,
    location: null,
    match_type: s.type,
    position: "st",
    score_stars: 3.4,
    distance: s.dist,
    pass_count: 18,
    shot_count: s.shots,
    shot_speed: s.shot,
    avg_shot_speed: Math.round(s.shot * 0.8 * 10) / 10,
    dribble_count: 9,
    time_with_ball: 48,
    activity: 51,
    time_running: s.mins * 60 * 0.6,
    run_count: 31,
    sprint_count: 7,
    avg_sprint_speed: Math.round(s.sprint * 0.85 * 100) / 100,
    sprint_speed: s.sprint,
    hsr_plus: Math.round(s.dist * 0.08),
    stop_and_go: 4.2,
    acceleration: s.acc,
    distance_5min: slices,
    tracker_data: null,
  });
}

/**
 * The Footbar SANDBOX link of one football athlete for the demo world: the guardian's recorded
 * consent ("Share Footbar data with <academy>"), a `connected` connection with a fake provider
 * user id and NO tokens (the token columns stay null — there is no FootbarClientSecret locally
 * or in staging's demo, and a token never belongs in seed data), then four sessions through
 * the real import (`importSession`: match to scheduled sessions + `wearable-session-imported`,
 * which development turns into pending card suggestions). Idempotent: an existing consent,
 * connection or session (by provider id) is left alone. Private; demo environments only.
 *
 * Only for a child (ACA-3021): from 18 the athlete alone gives this consent (ACA-2674), so a
 * sandbox link for an adult athlete is refused rather than written as a guardian's consent row. An
 * age that can't be read counts as a child's, like every age rule.
 */
export const seedDemoFootbarSandbox = api(
  { expose: false, method: "POST", path: "/internal/wearables/demo/footbar-sandbox" },
  async (req: DemoFootbarSandboxRequest): Promise<DemoFootbarSandboxResponse> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    fromPublicId("athlete", req.athleteId);
    fromPublicId("user", req.guardianUserId);
    const now = new Date(req.now);
    if (Number.isNaN(now.getTime()))
      throw coded.invalidArgument(
        "wearables_now_must_be_iso_instant",
        "now must be an ISO instant",
      );
    // Never a guardian's consent row for an adult athlete (the rule is not flag-gated: seed data
    // must not record what the product would refuse).
    if (await consentGiverReads.adult(req.athleteId))
      throw coded.failedPrecondition(
        "wearables_demo_adult_athlete_decides",
        "an adult athlete gives the Footbar consent themself; no guardian consent is seeded",
      );
    const orm = await getOrm();
    const linked = await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
      const acc = await athleteAccess(em, req.athleteId);
      const why = checkCanConnect("footbar", acc.sports as SportKey[]);
      if (why) throw coded.failedPrecondition("wearables_demo_data_not_allowed_now", why);
      const since = new Date(now.getTime() - 30 * DAY_MS);
      let consentCreated = false;
      let consent = await em.findOne(ConsentRow, {
        athleteId: req.athleteId as never,
        provider: "footbar",
        revokedAt: null,
      });
      if (!consent) {
        consent = em.create(ConsentRow, {
          id: newPublicId("dataConsent") as never,
          tenantId: req.tenantId as never,
          athleteId: req.athleteId as never,
          provider: "footbar",
          grantedBy: req.guardianUserId as never,
          grantedAt: since,
        });
        consentCreated = true;
      }
      let connectionCreated = false;
      let c = await em.findOne(ConnectionRow, {
        athleteId: req.athleteId as never,
        provider: "footbar",
      });
      if (!c) {
        c = em.create(ConnectionRow, {
          id: newPublicId("connection") as never,
          tenantId: req.tenantId as never,
          athleteId: req.athleteId as never,
          provider: "footbar",
          status: "connected",
          scope: WEARABLE_PROVIDERS.footbar.scope,
          // A fake sandbox user id — never a real Footbar account.
          externalUserId: `sandbox-${req.athleteId.slice(-8)}`,
          connectedBy: req.guardianUserId as never,
          consentId: consent.id as never,
          connectedAt: new Date(since.getTime() + 60_000),
          lastSyncAt: now,
          statusReason: null,
          // No tokens: sandbox data only.
          tokenKeyId: null,
          tokenBlob: null,
          tokenExpiresAt: null,
          createdAt: since,
          updatedAt: now,
        });
        connectionCreated = true;
      }
      await em.flush();
      const have = await em.find(SessionRow, { connectionId: c.id as never });
      return {
        conn: { id: c.id, athleteId: c.athleteId },
        consentCreated,
        connectionCreated,
        have: new Set(have.map((s) => s.externalId)),
        ids: have.map((s) => s.id as string),
      };
    });
    let sessionsImported = 0;
    const sessionIds = [...linked.ids];
    // Oldest first, so each import's "recent" window grows like a real sync.
    for (const s of SANDBOX_SESSIONS) {
      if (linked.have.has(String(s.id))) continue;
      const r = await importSession(req.tenantId, linked.conn, sandboxDetail(s, now));
      sessionIds.push(r.id);
      sessionsImported++;
    }
    return {
      connectionId: linked.conn.id,
      consentCreated: linked.consentCreated,
      connectionCreated: linked.connectionCreated,
      sessionsImported,
      sessionIds,
    };
  },
);
