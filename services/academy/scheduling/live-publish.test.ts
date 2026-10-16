import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../lib/testing";
import { recordChanged, type RecordChangedV1 } from "../../platform/live/events";
import { oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * Live tables: every committed scheduling write that a table shows publishes a `record-changed`
 * v1 notice (ids only, scope path from the stored row). The test spies on the topic's publish.
 */

let w: OpsWorld;
let sessionId = "";

beforeAll(async () => {
  w = await opsWorld("schlive");
  sessionId = await oneOff(w, 4, "18:00");
});

describe("scheduling live publish", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  beforeEach(() => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });
  afterEach(() => {
    spy.mockRestore();
  });
  const sent = (resource: string): RecordChangedV1[] =>
    spy.mock.calls
      .map((c: [RecordChangedV1]) => c[0])
      .filter((m: RecordChangedV1) => m.resource === resource);

  it("createSessions publishes an event create for each session", async () => {
    const id = await oneOff(w, 6, "09:00");
    const msgs = sent("event");
    expect(msgs.map((m) => m.id)).toContain(id);
    expect(msgs.find((m) => m.id === id)).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      op: "create",
      scopePath: expect.any(String),
    });
  });

  it("an answered RSVP publishes one event update; a replay publishes nothing", async () => {
    const req = {
      idempotencyKey: idem(),
      id: sessionId,
      athleteId: w.u10.athletes[0]!,
      status: "confirmed",
    };
    await scheduling.respondRsvp(req, { authData: w.guardian });
    const first = sent("event");
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ tenantId: w.tenantId, id: sessionId, op: "update" });

    spy.mockClear();
    await scheduling.respondRsvp(req, { authData: w.guardian });
    expect(sent("event")).toHaveLength(0);
  });

  it("an RSVP that fails publishes nothing", async () => {
    await expect(
      scheduling.respondRsvp(
        {
          idempotencyKey: idem(),
          id: sessionId,
          athleteId: w.u12.athletes[0]!,
          status: "confirmed",
        },
        { authData: w.guardian },
      ),
    ).rejects.toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });

  it("attaching a plan to a session publishes an event update", async () => {
    await scheduling.setSessionStudio(
      { eventId: sessionId, kind: "plan", id: null },
      { authData: w.owner },
    );
    const msgs = sent("event");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ id: sessionId, op: "update", tenantId: w.tenantId });
  });

  it("saving a private-session coach publishes a private_coach update", async () => {
    await scheduling.savePrivateCoach(
      {
        idempotencyKey: idem(),
        staffId: w.staff.head,
        availability: [{ weekday: 1, from: "09:00", to: "12:00" }],
        hourlyRate: { amountMinor: 15000, currency: "AED" },
      },
      { authData: w.owner },
    );
    const msgs = sent("private_coach");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ id: w.staff.head, op: "update", tenantId: w.tenantId });
    // Ids only: no rate or availability in the notice.
    expect(JSON.stringify(msgs)).not.toContain("15000");
  });

  it("another academy's guardian cannot trigger a publish", async () => {
    const other = await opsWorld("schlive2");
    spy.mockClear();
    await expect(
      scheduling.respondRsvp(
        {
          idempotencyKey: idem(),
          id: sessionId,
          athleteId: w.u10.athletes[0]!,
          status: "declined",
        },
        { authData: other.guardian },
      ),
    ).rejects.toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });
});
