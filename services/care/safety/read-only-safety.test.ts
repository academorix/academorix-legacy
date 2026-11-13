import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * Owner rule (November 2026): child safety is never locked by a plan or by billing. While an
 * academy is read-only (trial ended without a plan, or unpaid past the dunning threshold) the
 * safety acts tagged `safety-always` (lib/read-only.ts SAFETY_ALWAYS) still work through the real
 * guard, their notices still reach people, set-up stays refused with the read-only error, a
 * suspended academy is unchanged, and the tag never lets tenant B act on tenant A.
 */

let w: CareWorld;
let B: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("rosaf");
  B = await careWorld("rosafb");
  adam = w.u10.athletes[0]!;
});

/** The same member, in an academy that is read-only now (what the authHandler resolves). */
const ro = (a: AuthData) => ({ authData: { ...a, tenantReadOnly: true } });
const inbox = async (who: AuthData) =>
  (await notifications.notifications({}, { authData: who })).items;
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

/** The error a call ended with (null when it succeeded). */
const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (x: unknown) => x,
  );
/** Today's refusal for every other write, unchanged. */
const READ_ONLY_FIELDS = [
  { field: PLAN_STATUS_FIELD, message: "read_only" },
  { field: "code", message: "academy_read_only" },
];

describe("read-only academy: child-safety acts keep working", () => {
  it("arrival, a guardian's pickup code, release and a blocked pickup; the guardian is told", async () => {
    const eventId = await soonSession(w);
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "arrived" },
      ro(w.frontDesk),
    );
    expect((await inbox(w.guardian)).some((n) => n.data.eventId === eventId)).toBe(true);

    const issued = await safety.issuePickupCode(
      { idempotencyKey: idem(), athleteId: adam, authorisationId: null },
      ro(w.guardian),
    );
    const released = await safety.verifyPickup(
      { idempotencyKey: idem(), eventId, presented: { kind: "code", code: issued.code } },
      ro(w.headCoach),
    );
    expect(released).toMatchObject({ outcome: "released", athleteId: adam });

    const later = await soonSession(w, 25);
    const blocked = await safety.verifyPickup(
      {
        idempotencyKey: idem(),
        eventId: later,
        athleteId: adam,
        presented: { kind: "unknown", description: "Man in a red cap" },
      },
      ro(w.headCoach),
    );
    expect(blocked).toMatchObject({ outcome: "blocked", alerted: true });
    expect(
      (await inbox(w.guardian)).some(
        (n) => n.kind === "pickup_blocked" && n.data.eventId === later,
      ),
    ).toBe(true);

    // A guardian can still cancel a code and take a collector off the list.
    const spare = await safety.issuePickupCode(
      { idempotencyKey: idem(), athleteId: adam, authorisationId: null },
      ro(w.guardian),
    );
    const cancelled = await safety.cancelPickupCode(
      { idempotencyKey: idem(), code: spare.code },
      ro(w.guardian),
    );
    expect(cancelled.state).toBe("cancelled");
  });

  it("a concern reaches the DSL, who can act on the case", async () => {
    const r = await safety.raiseConcern(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        category: "welfare",
        severity: "high",
        summary: "Arrived hungry three sessions in a row and very tired.",
      },
      ro(w.headCoach),
    );
    expect(r.reference).toMatch(/^SG-\d{4}-\d{3}$/);
    expect(
      (await inbox(w.dsl)).some(
        (n) => n.kind === "concern_raised" && n.category === "safeguarding",
      ),
    ).toBe(true);
    const caseId = (await safety.safeguardingCases({ authData: w.dsl })).queue.find(
      (c) => c.reference === r.reference,
    )!.id;
    const t = await safety.updateSafeguardingCase(
      { idempotencyKey: idem(), caseId, status: "triage", note: "Spoke to the coach" },
      ro(w.dsl),
    );
    expect(t.status).toBe("triage");
  });

  it("an incident report and the guardian's sign-off", async () => {
    const inc = await safety.reportIncident(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        eventId: null,
        kind: "injury",
        occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
        location: "Pitch 1",
        bodyPart: "Head",
        description: "Clash of heads in a header challenge, dazed for a minute.",
        firstAidGiven: "Ice pack, monitored",
        suspectedConcussion: true,
        outcome: "Collected by mum",
      },
      ro(w.headCoach),
    );
    expect(
      (await inbox(w.guardian)).some(
        (n) => n.kind === "incident_reported" && n.data.incidentId === inc.id,
      ),
    ).toBe(true);
    const signed = await safety.signOffIncident(
      { idempotencyKey: idem(), incidentId: inc.id, agreed: true, comment: null },
      ro(w.guardian),
    );
    expect(signed.status).toBe("signed_off");
  });

  it("an emergency broadcast reaches guardians; the roll-call fills; it can be closed", async () => {
    const eventId = await soonSession(w, 40);
    const b = await safety.sendEmergencyBroadcast(
      {
        idempotencyKey: idem(),
        kind: "lightning",
        title: "Lightning — pitch closed",
        message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
        eventIds: [eventId],
        cancelSessions: false,
      },
      ro(w.owner),
    );
    expect(
      (await inbox(w.guardian)).some(
        (n) => n.kind === "emergency_alert" && n.data.broadcastId === b.id,
      ),
    ).toBe(true);
    await safety.acknowledgeEmergency(
      { idempotencyKey: idem(), broadcastId: b.id, status: "safe" },
      ro(w.guardian),
    );
    expect((await safety.emergencyBroadcast({ id: b.id }, ro(w.owner))).rollCall.acknowledged).toBe(
      1,
    );
    await safety.closeEmergencyBroadcast({ idempotencyKey: idem(), id: b.id }, ro(w.owner));
  });

  it("a guardian's consent decision", async () => {
    const v = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "photo", granted: false },
      ro(w.guardian),
    );
    expect(v.current.photo.granted).toBe(false);
  });

  it("set-up stays refused with today's read-only error", async () => {
    const ratio = await failure(
      safety.saveRatioRules({ idempotencyKey: idem(), rules: [] }, ro(w.owner)),
    );
    const person = await failure(
      safety.savePickupPerson(
        {
          idempotencyKey: idem(),
          athleteId: adam,
          name: "Grandpa Yusuf",
          relationship: "grandparent",
          phone: null,
          photoRef: null,
          validFrom: "2020-01-01",
          validUntil: null,
          days: null,
        },
        ro(w.guardian),
      ),
    );
    for (const e of [ratio, person]) {
      expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
      expect(fields(e)).toEqual(READ_ONLY_FIELDS);
    }
  });

  it("a suspended academy is unchanged: the tag lifts read-only only", async () => {
    const e = await safety
      .raiseConcern(
        {
          idempotencyKey: idem(),
          athleteId: adam,
          category: "welfare",
          severity: "low",
          summary: "Seemed withdrawn at the end of training today.",
        },
        { authData: { ...w.headCoach, tenantStatus: "suspended" as const } },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).toContainEqual({ field: "tenant_status", message: "academy_suspended" });
  });
});

describe("tenant isolation: the tag never reaches another academy", () => {
  it("read-only tenant B can't report on, release, acknowledge or triage tenant A's records", async () => {
    const eventId = await soonSession(w, 50);
    const before = (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.length;
    const b = await safety.sendEmergencyBroadcast(
      {
        idempotencyKey: idem(),
        kind: "lightning",
        title: "Lightning — pitch closed",
        message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
        eventIds: [eventId],
        cancelSessions: false,
      },
      { authData: w.owner },
    );
    const concern = await safety.raiseConcern(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        category: "welfare",
        severity: "medium",
        summary: "Mentioned not sleeping well for a few weeks now.",
      },
      { authData: w.headCoach },
    );
    const caseId = (await safety.safeguardingCases({ authData: w.dsl })).queue.find(
      (c) => c.reference === concern.reference,
    )!.id;

    expect(
      await code(
        safety.reportIncident(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            eventId: null,
            kind: "injury",
            occurredAt: new Date().toISOString(),
            location: "Pitch 1",
            bodyPart: "Knee",
            description: "Fell on the knee during a sprint drill.",
            firstAidGiven: "Ice",
            suspectedConcussion: false,
            outcome: "Continued",
          },
          ro(B.headCoach),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        safety.verifyPickup(
          {
            idempotencyKey: idem(),
            eventId,
            athleteId: adam,
            presented: { kind: "unknown", description: "Someone" },
          },
          ro(B.headCoach),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        safety.acknowledgeEmergency(
          { idempotencyKey: idem(), broadcastId: b.id, status: "safe" },
          ro(B.guardian),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        safety.updateSafeguardingCase(
          { idempotencyKey: idem(), caseId, status: "triage", note: "x" },
          ro(B.dsl),
        ),
      ),
    ).toBe("not_found");

    // A's records are as A left them.
    expect(
      (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).rollCall.acknowledged,
    ).toBe(0);
    expect((await safety.safeguardingCase({ id: caseId }, { authData: w.dsl })).status).toBe("new");
    expect((await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.length).toBe(
      before + 1,
    );
  });
});
