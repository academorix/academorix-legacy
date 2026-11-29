import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  attendance,
  iam,
  medical,
  notifications,
  safety,
  scheduling,
  tenancy,
} from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { coded } from "../../../../../../lib/errors";
import { authAs, grant, idem } from "../../../../../../lib/testing";
import {
  sessionLaterToday,
  soonSession,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { intentsPort } from "../services/core";
import { careWorld, code, dutyCoach, settled, type CareWorld } from "../../../__tests__/test-world";

/*
 * Owner rule (November 2026): child safety is never locked by a plan or by billing. While an
 * academy is read-only (trial ended without a plan, or unpaid past the dunning threshold) the
 * safety acts tagged `safety-always` (lib/read-only.ts SAFETY_ALWAYS) still work through the real
 * guard, their notices still reach people, set-up stays refused with the read-only error, a
 * suspended academy keeps the safety acts and their reads but nothing else (owner decision
 * 2026-11-14), and the tag never lets tenant B act on tenant A.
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

/**
 * The hand-off and the "cancel sessions" step run in a job after the request answers (ACA-2190): the
 * job acts for the sender through iam and the academy's plan state, so stand in for both while it
 * runs, wait for the hand-off and the step's result, and answer the alert as it then stands.
 */
async function afterJob(
  id: string,
  sender: AuthData,
  plan: { readOnly?: boolean; suspended?: boolean } = {},
  during: () => Promise<void> = async () => {},
) {
  const grants = vi.spyOn(iam, "resolve").mockResolvedValue({
    grants: sender.grants,
    grantedPaths: sender.grantedPaths,
    version: 1,
  } as never);
  const state = vi.spyOn(tenancy, "planState").mockResolvedValue({
    readOnly: !!plan.readOnly,
    staffReadOnly: false,
    suspended: !!plan.suspended,
  } as never);
  try {
    await settled(w, id);
    await vi.waitFor(
      async () =>
        expect((await safety.emergencyBroadcast({ id }, { authData: w.owner })).cancelPending).toBe(
          false,
        ),
      { timeout: 30_000, interval: 250 },
    );
    await during();
    return await safety.emergencyBroadcast({ id }, { authData: w.owner });
  } finally {
    grants.mockRestore();
    state.mockRestore();
  }
}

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
    await settled(w, b.id); // the hand-off runs in a job after the request answers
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

  it("consent: any withdrawal works; a new grant only for medical sharing", async () => {
    // Granted while the academy could still write.
    for (const kind of ["photo", "marketing"])
      await safety.setConsent(
        { idempotencyKey: idem(), athleteId: adam, kind, granted: true },
        { authData: w.guardian },
      );
    const off = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "marketing", granted: false },
      ro(w.guardian),
    );
    expect(off.current.marketing.granted).toBe(false);
    const med = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "medical_sharing", granted: true },
      ro(w.guardian),
    );
    expect(med.current.medical_sharing.granted).toBe(true);
    for (const kind of [
      "marketing",
      "ai",
      "video_analysis",
      "leaderboard_name",
      "skills_challenges",
    ]) {
      const e = await failure(
        safety.setConsent(
          { idempotencyKey: idem(), athleteId: adam, kind, granted: true },
          ro(w.guardian),
        ),
      );
      expect(e, kind).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
      expect(fields(e), kind).toEqual(READ_ONLY_FIELDS);
    }
    const now = await safety.consentCenter({ athleteId: adam }, { authData: w.guardian });
    expect(now.current.marketing.granted).toBe(false);
    expect(now.current.photo.granted).toBe(true);
  });

  it("return-to-play progress is recorded by the athlete's coach", async () => {
    const inc = await safety.reportIncident(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        eventId: null,
        kind: "injury",
        occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
        location: "Pitch 2",
        bodyPart: "Head",
        description: "Knock to the head in a tackle, dizzy afterwards.",
        firstAidGiven: "Monitored",
        suspectedConcussion: true,
        outcome: "Collected by dad",
      },
      { authData: w.headCoach },
    );
    // Rest has to run its course first; the answer is the protocol's, not the read-only one.
    const e = await failure(
      safety.advanceRtp({ idempotencyKey: idem(), incidentId: inc.id }, ro(w.headCoach)),
    );
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).not.toEqual(READ_ONLY_FIELDS);
  });

  it("an alert with 'cancel sessions' while read-only: sent, no session cancelled, listed", async () => {
    const eventId = await soonSession(w, 55);
    const b = await safety.sendEmergencyBroadcast(
      {
        idempotencyKey: idem(),
        kind: "weather",
        title: "Storm — stay inside",
        message: "A storm is passing. Everyone stays in the clubhouse until it has gone.",
        eventIds: [eventId],
        cancelSessions: true,
      },
      ro(w.owner),
    );
    const done = await afterJob(b.id, w.owner, { readOnly: true });
    expect(done.notCancelled).toEqual([
      { eventId, reason: "academy_read_only", message: expect.stringMatching(/read-only/) },
    ]);
    expect(
      (await inbox(w.guardian)).some(
        (n) => n.kind === "emergency_alert" && n.data.broadcastId === b.id,
      ),
    ).toBe(true);
    expect((await scheduling.sessionInfo({ eventId }, { authData: w.owner })).event.status).toBe(
      "scheduled",
    );
  });

  it("a guardian can still add a pickup person for their own child (owner decision 2026-11-14)", async () => {
    const p = await safety.savePickupPerson(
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
    );
    expect(p.state).toBe("active");
    // Only for their own child: another family's guardian gets nothing.
    expect(
      await code(
        safety.savePickupPerson(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            name: "Someone",
            relationship: "other",
            phone: null,
            photoRef: null,
            validFrom: "2020-01-01",
            validUntil: null,
            days: null,
          },
          ro(w.otherGuardian),
        ),
      ),
    ).not.toBe("ok");
  });

  it("set-up stays refused with today's read-only error", async () => {
    const ratio = await failure(
      safety.saveRatioRules({ idempotencyKey: idem(), rules: [] }, ro(w.owner)),
    );
    // Staff pickup rules are set-up: refused while paused (the guardian's own list is not).
    const policy = await failure(
      safety.savePickupPolicy(
        {
          idempotencyKey: idem(),
          policy: { requireCodeForNonGuardians: true, codeTtlMinutes: 60, alertUserId: null },
        },
        ro(w.owner),
      ),
    );
    for (const e of [ratio, policy]) {
      expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
      expect(fields(e)).toEqual(READ_ONLY_FIELDS);
    }
  });

  it("a suspended academy keeps child safety, and nothing else", async () => {
    const suspended = { authData: { ...w.headCoach, tenantStatus: "suspended" as const } };
    // A safety act (safety-always) still works while the academy is suspended.
    await expect(
      safety.raiseConcern(
        {
          idempotencyKey: idem(),
          athleteId: adam,
          category: "welfare",
          severity: "low",
          summary: "Seemed withdrawn at the end of training today.",
        },
        suspended,
      ),
    ).resolves.toBeDefined();
    // Set-up in the same service is not a safety act and stays refused with the suspension error.
    const ownerSuspended = { authData: { ...w.owner, tenantStatus: "suspended" as const } };
    const e = await safety.safetySettings(ownerSuspended).catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).toContainEqual({ field: "tenant_status", message: "academy_suspended" });
    // Another academy's member, suspended or not, still cannot act on this academy's child.
    const cross = await safety
      .raiseConcern(
        {
          idempotencyKey: idem(),
          athleteId: adam,
          category: "welfare",
          severity: "low",
          summary: "Seemed withdrawn at the end of training today.",
        },
        { authData: { ...B.headCoach, tenantStatus: "suspended" as const } },
      )
      .catch((x: unknown) => x);
    expect(cross).toMatchObject({ code: "not_found" });
  });
});

describe("an emergency alert never waits for a session cancel", () => {
  it("a normal academy: one cancel fails, the alert still reaches families, the other is cancelled", async () => {
    // A manager of the U10 team: may send the alert (safety.manage) and cancel U10's sessions.
    // Scheduling refuses one cancel (here: it has started by the time the step runs). Another
    // team's session can't be in the alert at all (outside the sender's safety scope).
    const manager = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.u10.path)],
      name: "Mona Manager",
    });
    const later = await soonSession(w, 70);
    const started = await soonSession(w, 75);
    const through = scheduling.cancelSession;
    const refuse = vi.spyOn(scheduling, "cancelSession").mockImplementation(async (req, o) => {
      if (req.eventId === started)
        throw coded.failedPrecondition(
          "scheduling_this_session_has_already_started",
          "this session has already started",
        );
      return through(req, o);
    });
    let b: Awaited<ReturnType<typeof safety.emergencyBroadcast>>;
    try {
      const sent = await safety.sendEmergencyBroadcast(
        {
          idempotencyKey: idem(),
          kind: "facility",
          title: "Power cut — training stopped",
          message: "The power is out. Training is stopped; collect your child from reception.",
          eventIds: [started, later],
          cancelSessions: true,
        },
        { authData: manager },
      );
      // The job's cancel step (with the sender's grants) hits the refusing scheduling.
      b = await afterJob(sent.id, manager);
    } finally {
      refuse.mockRestore();
    }
    // Scheduling's coded refusal is passed on.
    expect(b.notCancelled).toEqual([
      { eventId: started, reason: "cancel_failed", message: "this session has already started" },
    ]);
    expect(
      (await inbox(w.guardian)).some(
        (n) => n.kind === "emergency_alert" && n.data.broadcastId === b.id,
      ),
    ).toBe(true);
    const info = (eventId: string) => scheduling.sessionInfo({ eventId }, { authData: w.owner });
    expect((await info(later)).event.status).toBe("cancelled");
    expect((await info(started)).event.status).toBe("scheduled");
  });
});

describe("an alert that didn't go out", () => {
  it("notifications fails once: the job retries by itself; the same key again sends one alert each", async () => {
    const eventId = await soonSession(w, 80);
    const req = {
      idempotencyKey: idem(),
      kind: "security" as const,
      title: "Gate closed — stay inside",
      message: "The main gate is closed for now. Everyone stays inside until staff say so.",
      eventIds: [eventId],
      cancelSessions: false,
    };
    const titled = async () =>
      (await inbox(w.guardian)).filter(
        (n) => n.kind === "emergency_alert" && n.title.includes("Gate closed"),
      );
    const spy = vi
      .spyOn(intentsPort, "emit")
      .mockRejectedValueOnce(new Error("notifications unavailable"));
    let sent: Awaited<ReturnType<typeof safety.sendEmergencyBroadcast>>;
    try {
      // The request answers at once; the failed chunk is the job's to retry (no 5xx for the sender).
      sent = await safety.sendEmergencyBroadcast(req, ro(w.owner));
      expect(sent.notifiedAt).toBeNull();
      await settled(w, sent.id, 60_000);
    } finally {
      spy.mockRestore();
    }
    const again = await safety.sendEmergencyBroadcast(req, ro(w.owner));
    expect(again.id).toBe(sent.id);
    await new Promise((r) => setTimeout(r, 1_500));
    const mine = (await inbox(w.guardian)).filter(
      (n) => n.kind === "emergency_alert" && n.data.broadcastId === sent.id,
    );
    expect(mine).toHaveLength(1);
    expect(await titled()).toHaveLength(1);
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
    // The guardian sees the alert from their own `notified_at`, set by the hand-off job.
    await settled(w, b.id);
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

describe("a suspended academy, end to end (L4, L6)", () => {
  const sus = (a: AuthData) => ({ authData: { ...a, tenantStatus: "suspended" as const } });
  const suspendedFields = [{ field: "tenant_status", message: "academy_suspended" }];

  it("a coach marks a register", async () => {
    // Later today at any hour of the run ("now + 20 min" is tomorrow just before midnight).
    const eventId = await sessionLaterToday(w);
    const kid = w.u10.athletes[3]!;
    const today = await attendance.myRegistersToday(sus(w.headCoach));
    expect(today.registers.map((r) => r.eventId)).toContain(eventId);
    const sheet = await attendance.attendance({ eventId }, sus(w.headCoach));
    expect(sheet.session).toMatchObject({ eventId, teamName: "U10 Boys" });
    expect(sheet.settings?.defaultStatus).toBeDefined();
    const marked = await attendance.markAthlete(
      { idempotencyKey: idem(), eventId, athleteId: kid, status: "present" },
      sus(w.headCoach),
    );
    expect(marked.marks.find((m) => m.athleteId === kid)?.status).toBe("present");
  });

  it("an emergency goes out and is acknowledged; its sessions aren't cancelled while suspended", async () => {
    const eventId = await soonSession(w, 230);
    const b = await safety.sendEmergencyBroadcast(
      {
        idempotencyKey: idem(),
        kind: "lightning",
        title: "Lightning — suspended academy",
        message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
        eventIds: [eventId],
        cancelSessions: true,
      },
      sus(w.owner),
    );
    const done = await afterJob(b.id, w.owner, { suspended: true });
    expect(done.notifiedAt).not.toBeNull();
    expect(done.notCancelled).toEqual([
      { eventId, reason: "academy_suspended", message: expect.stringMatching(/suspended/) },
    ]);
    await safety.acknowledgeEmergency(
      { idempotencyKey: idem(), broadcastId: b.id, status: "safe" },
      sus(w.guardian),
    );
    expect(
      (await safety.emergencyBroadcast({ id: b.id }, sus(w.owner))).rollCall.acknowledged,
    ).toBe(1);
    expect((await scheduling.sessionInfo({ eventId }, { authData: w.owner })).event.status).toBe(
      "scheduled",
    );
  });

  it("the medical card reads on duty, not off duty", async () => {
    const duty = await dutyCoach(w);
    const eventId = await soonSession(w, 20, { coachStaffIds: [duty.staffId] });
    const on = await medical.medicalCard({ athleteId: adam, eventId }, sus(duty.auth));
    expect(on.access.allowed).toBe(true);
    // A coach of another team is never on duty for this child: no card.
    const otherCoach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    const off = await medical.medicalCard({ athleteId: adam, eventId }, sus(otherCoach)).then(
      (v) => (v.access.allowed ? "allowed" : "refused"),
      () => "refused",
    );
    expect(off).toBe("refused");
    // The same head coach, for a session of their own team outside its duty window: no card.
    const later = await soonSession(w, 300, { coachStaffIds: [duty.staffId] });
    const notYet = await medical
      .medicalCard({ athleteId: adam, eventId: later }, sus(duty.auth))
      .then(
        (v) => (v.access.allowed ? "allowed" : "refused"),
        () => "refused",
      );
    expect(notYet).toBe("refused");
  });

  it("a safeguarding case is read by the DSL rota only", async () => {
    const r = await safety.raiseConcern(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        category: "welfare",
        severity: "medium",
        summary: "Seems worried about going home after training lately.",
      },
      sus(w.headCoach),
    );
    const id = (await safety.safeguardingCases(sus(w.dsl))).queue.find(
      (c) => c.reference === r.reference,
    )!.id;
    expect((await safety.safeguardingCase({ id }, sus(w.dsl))).reference).toBe(r.reference);
    expect(await code(safety.safeguardingCase({ id }, sus(w.owner)))).toBe("not_found");
  });

  it("untagged calls stay refused", async () => {
    // Each refusal is caught as soon as the call starts (both run at once; a refusal that lands
    // before its turn in the loop must not count as unhandled).
    const refusals = [
      safety.saveRatioRules({ idempotencyKey: idem(), rules: [] }, sus(w.owner)),
      safety.safetySettings(sus(w.owner)),
    ].map((p) =>
      p.then(
        () => null,
        (x: unknown) => x,
      ),
    );
    for (const e of await Promise.all(refusals)) {
      expect(e).toMatchObject({ code: "failed_precondition" });
      expect(fields(e)).toEqual(expect.arrayContaining(suspendedFields));
    }
  });
});
