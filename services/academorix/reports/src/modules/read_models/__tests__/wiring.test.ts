import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { RptLeadRow, RptMarkRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onLeadChanged } from "../listeners/subscriptions.listener";
import { applyAttendanceSubmitted } from "../actions/internal.action";

describe("reports ← people.lead-changed / attendance marks", () => {
  it("keeps the funnel from lead-changed and the detailed register from attendance-submitted marks", async () => {
    const tenantId = newPublicId("tenant");
    const leadId = newPublicId("lead");
    const lead = {
      version: 1 as const,
      dedupeKey: "l1",
      tenantId,
      leadId,
      stage: "trial_booked",
      source: "website",
      sportKey: "football",
      branchScopeId: null,
      trialBooked: true,
      registered: false,
      lostReason: null,
      createdAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    };
    await onLeadChanged(lead);
    await onLeadChanged({ ...lead, dedupeKey: "l2", stage: "won", registered: true });
    const eventId = newPublicId("event");
    const [late, excused] = [newPublicId("athlete"), newPublicId("athlete")];
    const orm = await getOrm();
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      applyAttendanceSubmitted(em, {
        version: 1,
        dedupeKey: "a1",
        tenantId,
        eventId,
        teamId: newPublicId("team"),
        scopePath: "root",
        state: "confirmed",
        counts: { present: 0, late: 1, absent: 0, excused: 1 },
        absentAthleteIds: [],
        occurredAt: new Date().toISOString(),
        marks: [
          { athleteId: late, status: "late", rsvp: "confirmed", minutesLate: 5 },
          { athleteId: excused, status: "excused", rsvp: "declined", minutesLate: null },
        ],
      }),
    );
    const out = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
      lead: await em.findOne(RptLeadRow, { leadId: leadId as never }),
      marks: await em.find(RptMarkRow, { eventId: eventId as never }),
    }));
    expect(out.lead).toMatchObject({ stage: "won", registered: true, trialBooked: true });
    expect(out.marks.map((m) => [m.status, m.rsvp, m.confirmed]).sort()).toEqual([
      ["excused", "declined", true],
      ["late", "confirmed", true],
    ]);
  });
});
