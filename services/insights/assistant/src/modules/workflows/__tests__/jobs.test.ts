import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assistant, config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { AssistantWorkflowRunRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * GET /assistant/jobs (the Activity panel's "Jobs" tab): the caller's own runs only, the tenant
 * from the session (another academy sees none of them), and an empty list while the workflow
 * flags are off.
 */

let A: OpsWorld;
let B: OpsWorld;
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (tenantId: string, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const jobs = (who: AuthData) => assistant.myAssistantJobs({ authData: who });

async function run(w: OpsWorld, who: AuthData, kind: string, minutesAgo: number) {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const r = em.create(AssistantWorkflowRunRow, {
      id: newPublicId("aiWorkflowRun"),
      tenantId: w.tenantId as never,
      kind,
      subjectId: who.userID as never,
      periodKey: `p-${minutesAgo}`,
      status: "sent",
      reason: null,
      draftId: newPublicId("aiDraft") as never,
      callId: null,
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
      updatedAt: new Date(),
    });
    await em.flush();
    return r.id;
  });
}

beforeAll(async () => {
  A = await opsWorld("aijobsa");
  B = await opsWorld("aijobsb");
});
afterAll(async () => {
  for (const w of [A, B]) await flag(w.tenantId, "ai.workflows.coachBrief", null);
  await flag(A.tenantId, "ai.workflows.familyWeekly", null);
});

describe("my assistant jobs", () => {
  it("flags off: an empty list, even with runs stored", async () => {
    await run(A, A.headCoach, "coach_brief", 5);
    expect(await jobs(A.headCoach)).toEqual({ jobs: [] });
  });

  it("the caller's own runs only, newest first, for the kinds whose flag is on", async () => {
    await flag(A.tenantId, "ai.workflows.coachBrief", true);
    const older = await run(A, A.headCoach, "coach_brief", 60);
    const newer = await run(A, A.headCoach, "coach_brief", 1);
    const theirs = await run(A, A.guardian, "family_weekly", 2);
    const mine = (await jobs(A.headCoach)).jobs;
    const ids = mine.map((j) => j.id);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
    expect(ids).not.toContain(theirs);
    expect(mine.every((j) => j.kind === "coach_brief")).toBe(true);
    expect(mine[0]).toMatchObject({ status: "sent", link: "/me/notifications" });
    // The guardian's family weekly shows only once its own flag is on, and only to them.
    expect((await jobs(A.guardian)).jobs).toEqual([]);
    await flag(A.tenantId, "ai.workflows.familyWeekly", true);
    expect((await jobs(A.guardian)).jobs.map((j) => j.id)).toEqual([theirs]);
  });

  it("another academy sees none of them, whatever its flags", async () => {
    await flag(B.tenantId, "ai.workflows.coachBrief", true);
    const ids = (await jobs(B.headCoach)).jobs.map((j) => j.id);
    const a = (await jobs(A.headCoach)).jobs.map((j) => j.id);
    expect(a.length).toBeGreaterThan(0);
    expect(ids.some((id) => a.includes(id))).toBe(false);
    expect(ids).toEqual([]);
  });
});
