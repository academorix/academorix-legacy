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
