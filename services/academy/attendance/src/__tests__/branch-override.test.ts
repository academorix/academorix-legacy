import { beforeAll, describe, expect, it } from "vitest";
import { attendance, settings } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";

/*
 * Spec 057 V.27: `attendance.defaultStatus` may be set per branch. A register under the branch
 * follows the branch's value; the academy's value applies elsewhere.
 */

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("attbr");
});

const statuses = async (eventId: string) => [
  ...new Set(
    (await attendance.attendance({ eventId }, { authData: w.owner })).marks.map((m) => m.status),
  ),
];

describe("attendance settings per branch", () => {
  it("a branch's default status prefills its registers", async () => {
    const before = await soonSession(w, 20);
    expect(await statuses(before)).toEqual(["absent"]); // academy default: from RSVPs, none yet

    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: `node:${w.branch.id}`,
        key: "attendance.defaultStatus",
        value: "present",
      },
      { authData: w.owner },
    );
    // Another team under the branch (its node set is not cached yet).
    const after = await soonSession(w, 25, { teamId: w.u12.id });
    expect(await statuses(after)).toEqual(["present"]);
  });
});
