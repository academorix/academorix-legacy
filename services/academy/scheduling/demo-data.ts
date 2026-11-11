import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";
import { coded } from "../../lib/errors";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "../../lib/seed/tenant-data";
import { assertDemoSeedAllowedFor } from "../../lib/seed/review-guard";
import { EventRow, TeamRow, type Event } from "./entities";
import { getOrm } from "./orm";
import { publishSessionChanges } from "./publish";
import { addEvent } from "./sessions";

/*
 * Demo-world bookkeeping on this service's own database (services/lib/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/scheduling/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return { service: "scheduling", tables: await countTenantRows(await getOrm(), req.tenantIds) };
  },
);

// --- demo writers ------------------------------------------------------------------------------

export interface DemoPastSession {
  teamId: string;
  /** training | match */
  kind: string;
  title: string;
  /** ISO instant in the past. */
  startsAt: string;
  durationMinutes: number;
  coachStaffIds: string[];
  /** The booked spaces (`res_…`); the venue line should name them. */
  resourceIds?: string[];
  venue: string;
  notes: string | null;
}

export interface DemoPastSessionsRequest {
  /** Public tenant id (`ten_…`) of a demo tenant (server-built by the demo-world run). */
  tenantId: string;
  sessions: DemoPastSession[];
}

/**
 * Past sessions for the demo world's attendance history. `createSessions` refuses the past by
 * design, so this private writer inserts them the way the service stores sessions (`addEvent`:
 * the session + a pending invitation per roster member) and publishes the same
 * `session-changed` "created" events. Idempotent: a session already there (same team, start
 * and title) is returned, not duplicated. Demo environments only.
 */
export const seedDemoPastSessions = api(
  { expose: false, method: "POST", path: "/internal/scheduling/demo/past-sessions" },
  async (req: DemoPastSessionsRequest): Promise<{ eventIds: string[]; created: number }> => {
    // The App Store review academy needs its attendance history in production too.
    await assertDemoSeedAllowedFor(req.tenantId, () => tenancy.reviewTenant());
    const now = Date.now();
    for (const s of req.sessions) {
      const start = Date.parse(s.startsAt);
      if (Number.isNaN(start) || start + s.durationMinutes * 60_000 > now)
        throw coded.invalidArgument(
          "scheduling_demo_past_sessions_must_end",
          "demo past sessions must end in the past",
        );
      if (s.kind !== "training" && s.kind !== "match")
        throw coded.invalidArgument(
          "scheduling_kind_is_training_or_match",
          "kind is training or match",
        );
    }
    const orm = await getOrm();
    const { ids, created } = await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
      const out: string[] = [];
      const fresh: Event[] = [];
      for (const s of req.sessions) {
        const start = new Date(s.startsAt);
        const existing = await em.findOne(EventRow, {
          teamId: s.teamId as never,
          startsAt: start,
          title: s.title,
        });
        if (existing) {
          out.push(existing.id);
          continue;
        }
        const team = await em.findOne(TeamRow, { id: s.teamId as never, status: "active" });
        if (!team) throw coded.notFound("scheduling_team_not_found", "team not found");
        const e = await addEvent(em, req.tenantId, {
          team,
          kind: s.kind,
          title: s.title,
          start,
          end: new Date(start.getTime() + s.durationMinutes * 60_000),
          resourceIds: s.resourceIds ?? [],
          coachStaffIds: s.coachStaffIds,
          seriesId: null,
          key: null,
          notes: s.notes,
          venue: s.venue,
        });
        out.push(e.id);
        fresh.push(e);
      }
      await em.flush();
      return { ids: out, created: fresh };
    });
    if (created.length) await publishSessionChanges(req.tenantId, "created", created);
    return { eventIds: ids, created: created.length };
  },
);
