import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { careWorld, code, type CareWorld } from "../../../__tests__/test-world";

/*
 * The family access-log line for Academorix AI (plan ai-full-scope §11): one line per AI read of
 * a child for a member who is not the child's guardian, visible to the child's guardians and
 * console staff, never for safeguarding (no such source), deduplicated for ten minutes.
 */

let w: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("aiacc");
  adam = w.u10.athletes[0]!;
});

const aiLines = async () =>
  (await safety.accessLog({ athleteId: adam }, { authData: w.guardian })).entries.filter(
    (e) => e.resource === "ai_draft",
  );

describe("safety.recordAiAccess", () => {
  it("writes one line per read for a coach, shown to the child's guardian", async () => {
    const r = await safety.recordAiAccess(
      { athleteIds: [adam], source: "attendance" },
      { authData: w.headCoach },
    );
    expect(r.written).toBe(1);
    const lines = await aiLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.reason).toBe("Academorix AI drafted from attendance for Omar Head");
    expect(lines[0]!.actorUserId).toBe(w.headCoach.userID);
  });

  it("is one line per member, child and source within ten minutes; another source is a new line", async () => {
    const again = await safety.recordAiAccess(
      { athleteIds: [adam], source: "attendance" },
      { authData: w.headCoach },
    );
    expect(again.written).toBe(0);
    const goals = await safety.recordAiAccess(
      { athleteIds: [adam], source: "goals" },
      { authData: w.headCoach },
    );
    expect(goals.written).toBe(1);
    expect(await aiLines()).toHaveLength(2);
  });

  it("console staff see the line too", async () => {
    const rows = (await safety.adminAccessLog({}, { authData: w.admin })).rows.filter(
      (e) => e.resource === "ai_draft" && e.athleteId === adam,
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
  });

  it("a guardian reading their own child gets no line", async () => {
    const r = await safety.recordAiAccess(
      { athleteIds: [adam], source: "attendance" },
      { authData: w.guardian },
    );
    expect(r.written).toBe(0);
  });

  it("never for safeguarding or medical: those sources are refused", async () => {
    for (const source of ["safeguarding", "safeguarding_case", "medical_card"])
      expect(
        await code(safety.recordAiAccess({ athleteIds: [adam], source }, { authData: w.dsl })),
      ).toBe("invalid_argument");
  });

  it("an unknown or other academy's athlete id writes nothing", async () => {
    const r = await safety.recordAiAccess(
      { athleteIds: [newPublicId("athlete"), "not-an-id"], source: "profile" },
      { authData: w.headCoach },
    );
    expect(r.written).toBe(0);
  });
});
