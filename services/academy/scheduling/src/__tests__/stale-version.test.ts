import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { sessionChanged } from "../infra/topics";
import { at, oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * The version guard the clients now send (`expectedVersion`): two managers move one session from
 * boards loaded at the same time, and two devices answer one invitation. The second write is
 * `aborted`, nothing is written and families hear one time, not two.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};
const range = () => ({ from: at(-1, "00:00").toISOString(), to: at(14, "00:00").toISOString() });
const hours = (iso: string, h: number) => new Date(Date.parse(iso) + h * 3_600_000).toISOString();

let w: OpsWorld;

beforeAll(async () => {
  w = await opsWorld("stalever");
});

afterEach(() => vi.restoreAllMocks());

describe("session move from a stale board", () => {
  it("the second manager's move is aborted; the session keeps the first move", async () => {
    const as = { authData: w.owner };
    const id = await oneOff(w, 4, "10:00");
    const find = async () =>
      (await scheduling.scheduleBoard(range(), as)).sessions.find((x) => x.eventId === id)!;
    // Both managers' boards show this.
    const seen = await find();
    const moved = vi.spyOn(sessionChanged, "publish");
    const first = await scheduling.moveSession(
      {
        idempotencyKey: idem(),
        eventId: id,
        start: hours(seen.start, 1),
        end: hours(seen.end, 1),
        acknowledgeWarnings: true,
        expectedVersion: seen.version,
      },
      as,
    );
    expect(first.changed).toEqual([id]);
    const announced = moved.mock.calls.length;
    expect(announced).toBeGreaterThan(0);
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: id,
            start: hours(seen.start, 2),
            end: hours(seen.end, 2),
            acknowledgeWarnings: true,
            expectedVersion: seen.version,
          },
          as,
        ),
      ),
    ).toBe("aborted");
    // No second announcement: families are told one new time.
    expect(moved.mock.calls.length).toBe(announced);
    const after = await find();
    expect(after.start).toBe(hours(seen.start, 1));
    expect(after.version).toBeGreaterThan(seen.version);
    // After reloading, the second manager's move goes through.
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: id,
            start: hours(seen.start, 2),
            end: hours(seen.end, 2),
            acknowledgeWarnings: true,
            expectedVersion: after.version,
          },
          as,
        ),
      ),
    ).toBe("ok");
  });
});

describe("RSVP from a stale screen", () => {
  it("an answer carrying an old version is aborted and the newer answer stays", async () => {
    const id = await oneOff(w, 5, "10:00");
    const athleteId = w.u10.athletes[0]!;
    const g = { authData: w.guardian };
    const mine = async () =>
      (await scheduling.event({ id }, g)).rsvps.find((r) => r.athleteId === athleteId)!;
    // Two devices show the pending invitation.
    const seen = await mine();
    const going = await scheduling.respondRsvp(
      {
        idempotencyKey: idem(),
        id,
        athleteId,
        status: "confirmed",
        expectedVersion: seen.version,
      },
      g,
    );
    expect(going.version).toBe(seen.version + 1);
    // The other device (or the offline queue, hours later) still holds the old version.
    expect(
      await code(
        scheduling.respondRsvp(
          {
            idempotencyKey: idem(),
            id,
            athleteId,
            status: "declined",
            expectedVersion: seen.version,
          },
          g,
        ),
      ),
    ).toBe("aborted");
    expect((await mine()).status).toBe("confirmed");
    // With the version it reloaded, the change of mind is accepted.
    const declined = await scheduling.respondRsvp(
      {
        idempotencyKey: idem(),
        id,
        athleteId,
        status: "declined",
        expectedVersion: going.version,
      },
      g,
    );
    expect(declined.status).toBe("declined");
  });
});
