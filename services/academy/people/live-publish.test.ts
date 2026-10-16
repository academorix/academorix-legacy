import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { idem } from "../../lib/testing";
import { recordChanged, type RecordChangedV1 } from "../../platform/live/events";
import { people } from "~encore/clients";

import { buildTestWorld, draft } from "./testing";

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

/*
 * The athlete's page: status, guardians, consents, documents, roster entries and transfers each
 * publish an `athlete` / `enrollment` / `transfer` notice carrying the stored row's scope path.
 */
describe("live-publish: athlete page writes", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;

  beforeEach(() => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  const of = (resource: string, op?: string) =>
    spy.mock.calls
      .map((c: [RecordChangedV1]) => c[0])
      .filter((m: RecordChangedV1) => m.resource === resource && (!op || m.op === op));

  it("setAthleteStatus publishes an athlete update", async () => {
    const W = await buildTestWorld("ls");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    spy.mockClear();

    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: r.athlete.id, action: "suspend", reason: "Kit misuse" },
      { authData: W.owner },
    );

    const msgs = of("athlete", "update");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      id: r.athlete.id,
      scopePath: expect.any(String),
    });
    expect(JSON.stringify(msgs)).not.toContain("Kit misuse");
  });

  it("upsertGuardianLink, setConsents and removeGuardianLink each publish an athlete update", async () => {
    const W = await buildTestWorld("lg");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    spy.mockClear();

    const second = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardian: {
          firstName: "Khalid",
          lastName: "Nasser",
          email: `khalid.${idem()}@example.com`,
        },
        relationship: "father",
      },
      { authData: W.frontDesk },
    );
    expect(of("athlete", "update").map((m: RecordChangedV1) => m.id)).toContain(r.athlete.id);

    spy.mockClear();
    await people.setConsents(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardianUserId: second.userId,
        consents: { transport: true },
      },
      { authData: W.frontDesk },
    );
    expect(of("athlete", "update").length).toBeGreaterThan(0);

    spy.mockClear();
    await people.removeGuardianLink(
      { idempotencyKey: idem(), athleteId: r.athlete.id, userId: second.userId },
      { authData: W.frontDesk },
    );
    const removed = of("athlete", "update");
    expect(removed).toHaveLength(1);
    expect(removed[0].id).toBe(r.athlete.id);
    const payload = JSON.stringify(spy.mock.calls);
    expect(payload).not.toContain("Khalid");
    expect(payload).not.toContain("example.com");
  });

  it("addDocument publishes an athlete update and no document number", async () => {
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
      { authData: W.frontDesk },
    );

    const msgs = of("athlete", "update");
    expect(msgs).toHaveLength(1);
    expect(msgs[0].id).toBe(r.athlete.id);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("98765");
  });

  it("updateRosterEntry publishes an enrollment update on the team's scope", async () => {
    const W = await buildTestWorld("lr");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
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

    const msgs = of("enrollment", "update");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({
      tenantId: W.tenantId,
      id: r.enrollment!.id,
      scopePath: W.teams.u10.scopePath,
    });
  });

  it("requestTransfer publishes a transfer create, a decision a transfer update", async () => {
    const W = await buildTestWorld("lt");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    spy.mockClear();

    const t = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: r.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
        reason: "Closer to home",
      },
      { authData: W.owner },
    );
    const created = of("transfer", "create");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ tenantId: W.tenantId, id: t.id });

    spy.mockClear();
    await people.decideTransfer(
      { idempotencyKey: idem(), transferId: t.id, decision: "cancel" },
      { authData: W.owner },
    );
    const decided = of("transfer", "update");
    expect(decided).toHaveLength(1);
    expect(decided[0].id).toBe(t.id);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Closer to home");
  });
});
