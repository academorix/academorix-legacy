import { withTenant } from "@academorix/db";

import { announce, recordChange, type RecordChangeOp } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { ResourceRow, TeamRow, type Event } from "./entities";
import { sessionChanged, trialSessionChanged, type SessionChangedV1 } from "./events";
import { getOrm } from "./orm";

/*
 * One place that turns session writes into events: `session-changed` for every session (with
 * kind, status, venue, home / away and coaches — reports, notifications, finance,
 * calendar-sync) and `trial-session-changed` for trials (people's CRM trial bookings).
 */

const DEFAULT_TRIAL_CAPACITY = 20;

/**
 * Live tables (`record-changed`, ids only) for a write that is not a session move: an RSVP
 * answered, a plan attached, a roster synced, a private booking. Never throws.
 */
export async function announceChange(
  tenantId: string,
  scopePath: string,
  resource: string,
  id: string,
  op: RecordChangeOp = "update",
): Promise<void> {
  await announce(recordChanged.publish(recordChange(tenantId, scopePath, resource, id, op)));
}

export async function publishSessionChanges(
  tenantId: string,
  kind: SessionChangedV1["kind"],
  events: readonly Event[],
  opts: {
    previous?: Map<string, { start: string; end: string }>;
    reason?: string | null;
    athleteIds?: (e: Event) => string[];
  } = {},
): Promise<void> {
  const occurredAt = new Date().toISOString();
  for (const e of events) {
    const prev = opts.previous?.get(e.id);
    await sessionChanged.publish({
      version: 1,
      dedupeKey: `${kind}:${e.id}:${e.version}`,
      tenantId,
      eventId: e.id,
      teamId: e.teamId,
      scopePath: e.scopePath,
      kind,
      title: e.title,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      previousStartsAt: prev?.start ?? null,
      previousEndsAt: prev?.end ?? null,
      reason: opts.reason ?? null,
      athleteIds: opts.athleteIds?.(e) ?? [],
      occurredAt,
      sessionKind: e.kind,
      status: e.status,
      venue: e.venue || null,
      homeAway: (e.homeAway as "home" | "away" | null) ?? null,
      coachStaffIds: [...e.coachStaffIds],
    });
    // Live tables: ids only (`live/events.ts`). A reminder changes nothing a table shows.
    if (kind !== "rsvp_reminder")
      await announce(
        recordChanged.publish(
          recordChange(
            tenantId,
            e.scopePath,
            "event",
            e.id,
            kind === "created" ? "create" : "update",
          ),
        ),
      );
  }
  const trials = events.filter((e) => e.kind === "trial");
  if (!trials.length || kind === "rsvp_reminder") return;
  const { teams, capacity } = await withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) => {
      const teams = new Map(
        (
          await em.find(
            TeamRow,
            { id: { $in: trials.map((t) => t.teamId) as never[] } },
            { filters: { scope: false } },
          )
        ).map((t) => [t.id as string, t]),
      );
      const ids = [...new Set(trials.flatMap((t) => t.resourceIds))];
      const res = ids.length
        ? await em.find(ResourceRow, { id: { $in: ids as never[] } }, { filters: { scope: false } })
        : [];
      const capacity = new Map(res.map((r) => [r.id as string, r.capacity ?? null]));
      return { teams, capacity };
    },
  );
  for (const e of trials) {
    const caps = e.resourceIds
      .map((r) => capacity.get(r))
      .filter((c): c is number => typeof c === "number");
    await trialSessionChanged.publish({
      version: 1,
      dedupeKey: `trial:${kind}:${e.id}:${e.version}`,
      tenantId,
      session: {
        id: e.id,
        scopeId: e.scopeId,
        scopePath: e.scopePath,
        teamId: e.teamId ?? null,
        title: e.title,
        sportKey: e.sportKey,
        branchName: teams.get(e.teamId)?.branchName ?? "",
        venue: e.venue,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        capacity: caps.length ? Math.min(...caps) : DEFAULT_TRIAL_CAPACITY,
        status: e.status === "cancelled" ? "cancelled" : "scheduled",
      },
      occurredAt,
    });
  }
}
