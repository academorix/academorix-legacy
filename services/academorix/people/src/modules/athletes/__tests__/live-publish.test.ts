import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { idem } from "#lib/testing";
import {
  recordChanged,
  type RecordChangedV1,
} from "../../../../../../platform/live/src/infra/topics";
import { people } from "~encore/clients";

import { onMedicalStatus } from "../listeners/subscriptions.listener";
import { buildTestWorld, draft, untilSafetyKnowsGuardian } from "../../../__tests__/testing";

/*
 * `record-changed` v1: after each committed write, people publishes a live notice (ids only)
 * so console tables refresh. One test per resource proves the publish; no PII in any message.
 */

describe("live-publish: enrollment", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;

  beforeEach(() => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("createAthlete with a team publishes enrollment create", async () => {
    const W = await buildTestWorld("ec");
    spy.mockClear(); // Clear setup publishes from test world

    const req = draft(W.teams.u10.id);
    const result = await people.createAthlete(req, { authData: W.owner });
    expect(result.enrollment).not.toBeNull();
    expect(result.athlete.id).toBeTruthy();

    // Find enrollment creates in the spy calls.
    const enrollmentCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "enrollment" && call[0].op === "create",
    );
    expect(enrollmentCreates.length).toBeGreaterThan(0);

    // One enrollment change (started) → one record-changed publish.
    const msg = enrollmentCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "enrollment",
        id: expect.any(String),
        op: "create",
      }),
    );
    // scopePath is the team's path from the enrollment.
    expect(msg.scopePath).toBe(W.teams.u10.scopePath);

    // No PII in the message.
    const payload = JSON.stringify(enrollmentCreates);
    expect(payload).not.toContain("Tariq");
    expect(payload).not.toContain("Nasser");
    expect(payload).not.toContain("Mona");
    expect(payload).not.toContain(req.guardians[0]!.email!.split("@")[0]);
  });

  it("endEnrollment publishes enrollment update", async () => {
    const W = await buildTestWorld("ee");
    const created = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    const enrollmentId = created.enrollment!.id;
    spy.mockClear();

    const ended = await people.endEnrollment(
      {
        idempotencyKey: idem(),
        enrollmentId,
        reason: "left",
      },
      { authData: W.owner },
    );
    expect(ended.id).toBe(enrollmentId);

    // Find enrollment updates.
    const enrollmentUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "enrollment" && call[0].op === "update",
    );
    expect(enrollmentUpdates.length).toBeGreaterThan(0);

    const msg = enrollmentUpdates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "enrollment",
        id: enrollmentId,
        op: "update",
      }),
    );
    // scopePath is the enrollment's team path.
    expect(msg.scopePath).toBe(W.teams.u10.scopePath);

    const payload = JSON.stringify(enrollmentUpdates);
    expect(payload).not.toContain("Tariq");
    expect(payload).not.toContain("Nasser");
  });

  it("permission denied publishes no enrollment", async () => {
    const W = await buildTestWorld("pd");
    spy.mockClear(); // Clear setup publishes

    // Coach lacks athletes.create on the root (team grants don't grant root create).
    const req = draft(null); // No team, lands at root.
    await expect(people.createAthlete(req, { authData: W.coach })).rejects.toThrow(
      /missing permission/,
    );

    // No enrollment publish should have happened.
    const enrollmentCalls = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "enrollment",
    );
    expect(enrollmentCalls.length).toBe(0);
  });
});

describe("live-publish: guardians and transfers (row 15.26)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  const sent = (resource: string): RecordChangedV1[] =>
    spy.mock.calls
      .map((c: [RecordChangedV1]) => c[0])
      .filter((m: RecordChangedV1) => m.resource === resource);

  beforeEach(() => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("consents and preferences publish athlete update at the athlete's path", async () => {
    const W = await buildTestWorld("lg");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    const mona = r.guardians[0]!.userId;
    // ACA-2584 (CTO ruling, FIG-88): the owner used to record Mona's consent on her behalf; staff
    // can't any more, so Mona (her invite claimed) records her own decision.
    await W.claim(mona);
    // The Consent Centre checks Mona is the child's guardian itself: wait until it knows her.
    await untilSafetyKnowsGuardian(r.athlete.id, W.guardianAuth(mona, "Mona Nasser"));
    spy.mockClear();

    await people.setConsents(
      { idempotencyKey: idem(), athleteId: r.athlete.id, consents: { transport: true } },
      { authData: W.guardianAuth(mona, "Mona Nasser") },
    );
    expect(sent("athlete")).toEqual([
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "athlete",
        id: r.athlete.id,
        op: "update",
      }),
    ]);
    // The athlete's stored scope (inside the academy), never a client value.
    expect(sent("athlete")[0]!.scopePath.startsWith(W.rootPath)).toBe(true);

    spy.mockClear();
    const prefs = {
      idempotencyKey: idem(),
      athleteId: r.athlete.id,
      communication: { channels: ["email"], language: "en" },
      guardianUserId: mona,
    };
    await people.setGuardianPreferences(prefs, { authData: W.owner });
    expect(sent("athlete").map((m) => m.id)).toEqual([r.athlete.id]);
    // A replay answers from the idempotency store and publishes nothing.
    spy.mockClear();
    await people.setGuardianPreferences(prefs, { authData: W.owner });
    expect(sent("athlete")).toEqual([]);

    const payload = JSON.stringify(spy.mock.calls);
    expect(payload).not.toContain("Mona");
    expect(payload).not.toContain("Tariq");
  });

  it("requestTransfer publishes transfer create; a decision publishes update", async () => {
    const W = await buildTestWorld("lt");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    spy.mockClear();

    const t = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: r.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: new Date().toISOString().slice(0, 10),
        reason: "Closer to home",
      },
      { authData: W.owner },
    );
    expect(sent("transfer")).toEqual([
      expect.objectContaining({ tenantId: W.tenantId, id: t.id, op: "create" }),
    ]);

    spy.mockClear();
    await people.decideTransfer(
      { idempotencyKey: idem(), transferId: t.id, decision: "cancel" },
      { authData: W.owner },
    );
    expect(sent("transfer")).toEqual([expect.objectContaining({ id: t.id, op: "update" })]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Closer to home");
  });

  it("document writes, roster-entry edits and the clearance mirror publish ids only", async () => {
    const W = await buildTestWorld("ld");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    spy.mockClear();

    await people.addDocument(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        type: "birth_certificate",
        number: "BC 98765",
      },
      { authData: W.owner },
    );
    expect(sent("athlete")).toEqual([
      expect.objectContaining({ tenantId: W.tenantId, id: r.athlete.id, op: "update" }),
    ]);

    spy.mockClear();
    await people.updateRosterEntry(
      {
        idempotencyKey: idem(),
        enrollmentId: r.enrollment!.id,
        jerseyNumber: 7,
        position: null,
        squadRole: "captain",
      },
      { authData: W.owner },
    );
    expect(sent("enrollment")).toEqual([
      expect.objectContaining({
        id: r.enrollment!.id,
        op: "update",
        scopePath: W.teams.u10.scopePath,
      }),
    ]);

    spy.mockClear();
    const msg = {
      version: 1 as const,
      dedupeKey: "ld-m1",
      tenantId: W.tenantId,
      athleteId: r.athlete.id,
      status: "available",
      statusNote: null,
      clearance: "expired",
      clearanceExpiresOn: "2026-01-01",
      hasAlert: false,
      cause: "clearance" as const,
      occurredAt: new Date().toISOString(),
    };
    await onMedicalStatus(msg);
    expect(sent("athlete").map((m) => m.id)).toEqual([r.athlete.id]);
    // Same clearance again: nothing changed, nothing published.
    spy.mockClear();
    await onMedicalStatus({ ...msg, dedupeKey: "ld-m2" });
    expect(sent("athlete")).toEqual([]);

    const payload = JSON.stringify(spy.mock.calls);
    expect(payload).not.toContain("98765");
    expect(payload).not.toContain("Tariq");
  });
});
