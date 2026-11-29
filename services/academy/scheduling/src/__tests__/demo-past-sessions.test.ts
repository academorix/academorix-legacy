import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { EventRow, RosterRow, RsvpRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { opsWorld, type OpsWorld } from "./test-world";

/*
 * ACA-2157: the demo seed's past-sessions writer reads "already there?" once per batch and
 * writes the batch in one flush. Pinned here: the same sessions and invitations as before, the
 * same dedupe key (team, start, title) on a rerun and inside one request, and nothing written
 * when the batch is refused.
 */

const DAY = 86_400_000;
let w: OpsWorld;

const past = (teamId: string, daysAgo: number, title: string) => ({
  teamId,
  kind: "training",
  title,
  startsAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
  durationMinutes: 60,
  coachStaffIds: [w.staff.head],
  venue: "Downtown Sports Park",
  notes: null,
});

beforeAll(async () => {
  w = await opsWorld("pastseed");
});

describe("seedDemoPastSessions writes a batch at once", () => {
  it("creates every session of a two-team batch with an invitation per roster member", async () => {
    const batch = [
      past(w.u10.id, 9, "Batch training"),
      past(w.u10.id, 8, "Batch training"),
      past(w.u12.id, 9, "Batch training"),
    ];
    const r = await scheduling.seedDemoPastSessions({ tenantId: w.tenantId, sessions: batch });
    expect(r.created).toBe(3);
    expect(r.eventIds).toHaveLength(3);
    expect(new Set(r.eventIds).size).toBe(3);

    const { events, rsvps, roster } = await withTenant(await getOrm(), w.owner, async (em) => ({
      events: await em.find(EventRow, { id: { $in: r.eventIds } as never }),
      rsvps: await em.find(RsvpRow, { eventId: { $in: r.eventIds } as never }),
      roster: await em.find(RosterRow, { teamId: { $in: [w.u10.id, w.u12.id] } as never }),
    }));
    expect(events.map((e) => e.title)).toEqual([
      "Batch training",
      "Batch training",
      "Batch training",
    ]);
    // The ids come back in the request's order.
    const byId = new Map(events.map((e) => [e.id, e]));
    expect(r.eventIds.map((id) => byId.get(id)!.teamId)).toEqual([w.u10.id, w.u10.id, w.u12.id]);
    const rosterOf = (teamId: string) => roster.filter((x) => x.teamId === teamId).length;
    for (const id of r.eventIds) {
      const e = byId.get(id)!;
      const invites = rsvps.filter((x) => x.eventId === id);
      expect(invites).toHaveLength(rosterOf(e.teamId));
      expect(invites.every((x) => x.status === "pending")).toBe(true);
    }
  });

  it("a rerun returns the same ids and creates only what is new", async () => {
    const batch = [past(w.u10.id, 12, "Rerun training"), past(w.u12.id, 12, "Rerun training")];
    const first = await scheduling.seedDemoPastSessions({ tenantId: w.tenantId, sessions: batch });
    expect(first.created).toBe(2);
    const extra = past(w.u10.id, 11, "Rerun training");
    const again = await scheduling.seedDemoPastSessions({
      tenantId: w.tenantId,
      sessions: [...batch, extra],
    });
    expect(again.created).toBe(1);
    expect(again.eventIds.slice(0, 2)).toEqual(first.eventIds);
    // Same start and team, another title: a different session.
    const renamed = await scheduling.seedDemoPastSessions({
      tenantId: w.tenantId,
      sessions: [{ ...batch[0]!, title: "Rerun training (renamed)" }],
    });
    expect(renamed.created).toBe(1);
    expect(renamed.eventIds[0]).not.toBe(first.eventIds[0]);
  });

  it("a session twice in one request is written once", async () => {
    const one = past(w.u10.id, 15, "Twice in one batch");
    const r = await scheduling.seedDemoPastSessions({ tenantId: w.tenantId, sessions: [one, one] });
    expect(r.created).toBe(1);
    expect(r.eventIds[0]).toBe(r.eventIds[1]);
    const n = await withTenant(await getOrm(), w.owner, (em) =>
      em.count(EventRow, { title: "Twice in one batch" }),
    );
    expect(n).toBe(1);
  });

  it("an unknown team refuses the batch and writes none of it", async () => {
    const r = await scheduling
      .seedDemoPastSessions({
        tenantId: w.tenantId,
        sessions: [
          past(w.u10.id, 20, "Refused batch"),
          past(newPublicId("team"), 20, "Refused batch"),
        ],
      })
      .then(
        () => "ok",
        (e: { code?: string }) => e.code ?? String(e),
      );
    expect(r).toBe("not_found");
    const n = await withTenant(await getOrm(), w.owner, (em) =>
      em.count(EventRow, { title: "Refused batch" }),
    );
    expect(n).toBe(0);
  });
});
