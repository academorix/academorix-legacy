import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { fakeAi } from "../../../../../../platform/ai/src/__tests__/fake-ai";
import {
  AssistantWorkflowOptInRow,
  AssistantWorkflowRunRow,
} from "../../../database/entities/entities";
import { onAccountErased } from "../../data_lifecycle/listeners/member-erasure";
import { getOrm } from "../../../database/orm";
import { WORKFLOW_UNAVAILABLE } from "../actions/api";
import { runWorkflowAt } from "../actions/runner";

/*
 * Scheduled AI workflows (plan 2026-11-11 item 9), Encore test. Flag off (the default): opting
 * in is refused, a run reads nothing and makes no model call. Flag on: a member's opt-in is
 * theirs; a run claims one row per period (a second run sends nothing); a member identity does
 * not vouch for (the test world's synthetic users have no membership) is skipped before any
 * read or model call.
 */

let w: OpsWorld;
const llm = fakeAi();
const at = new Date("2026-11-12T04:00:00Z");

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const tenantFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const optIn = (who: AuthData, kind: string, optedIn = true) =>
  assistant.setAssistantWorkflow({ idempotencyKey: idem(), kind, optedIn }, { authData: who });
const runs = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(AssistantWorkflowRunRow, {}),
  );

beforeAll(async () => {
  w = await opsWorld("aiwf");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );
});

afterEach(() => llm.restore());
afterAll(async () => {
  await tenantFlag("ai.workflows.coachBrief", null);
  await tenantFlag("ai.workflows.familyWeekly", null);
});

describe("scheduled AI workflows", () => {
  it("off (the default): unavailable, opting in refused, a run reads nothing and calls no model", async () => {
    const list = await assistant.assistantWorkflows({ authData: w.coach });
    expect(list.workflows.every((x) => !x.available && !x.optedIn)).toBe(true);
    await expect(optIn(w.coach, "coach_brief")).rejects.toMatchObject({
      code: "failed_precondition",
      message: WORKFLOW_UNAVAILABLE,
    });
    // Even with a stored opt-in (the flag was turned off later), nothing runs here.
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      em.create(AssistantWorkflowOptInRow, {
        id: newPublicId("aiWorkflowOptIn"),
        tenantId: w.tenantId,
        userId: w.coach.userID,
        kind: "coach_brief",
        locale: "en",
        createdAt: new Date(),
      });
      await em.flush();
    });
    const before = llm.sent().length;
    const r = await runWorkflowAt("coach_brief", at);
    expect(r).toMatchObject({ academies: 0, sent: 0, skipped: 0, failed: 0 });
    expect(llm.sent().length).toBe(before); // no model call
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeDelete(AssistantWorkflowOptInRow, { userId: w.coach.userID }),
    );
    expect((await runs()).length).toBe(0);
  });

  it("on: the member's own opt-in; eligibility is theirs (a guardian can't get the coach brief)", async () => {
    await tenantFlag("ai.workflows.coachBrief", true);
    await tenantFlag("ai.workflows.familyWeekly", true);
    await expect(optIn(w.guardian, "coach_brief")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    expect(await optIn(w.coach, "coach_brief")).toMatchObject({
      kind: "coach_brief",
      available: true,
      optedIn: true,
    });
    expect(await optIn(w.guardian, "family_weekly")).toMatchObject({ optedIn: true });
    const mine = await assistant.assistantWorkflows({ authData: w.coach });
    expect(mine.workflows.find((x) => x.kind === "coach_brief")).toMatchObject({ optedIn: true });
    // Another member doesn't see the coach's opt-in as theirs.
    const theirs = await assistant.assistantWorkflows({ authData: w.headCoach });
    expect(theirs.workflows.find((x) => x.kind === "coach_brief")?.optedIn).toBe(false);
  });

  it("a run claims one row per period; a member identity doesn't vouch for is skipped with no model call", async () => {
    const before = llm.sent().length;
    const first = await runWorkflowAt("coach_brief", at);
    expect(llm.sent().length).toBe(before);
    expect(first.sent).toBe(0);
    expect(first.skipped).toBeGreaterThanOrEqual(1);
    const rows = (await runs()).filter((r) => r.kind === "coach_brief");
    expect(rows.every((r) => r.status === "skipped" && r.reason === "not_member")).toBe(true);
    expect(rows.every((r) => r.periodKey === "2026-11-12")).toBe(true);
    // The same period again: nothing new is claimed or sent.
    const again = await runWorkflowAt("coach_brief", at);
    expect(again).toMatchObject({ sent: 0, skipped: 0, failed: 0 });
    expect((await runs()).filter((r) => r.kind === "coach_brief")).toHaveLength(rows.length);
  });

  it("opting out removes the opt-in; member erasure removes opt-ins and runs", async () => {
    expect(await optIn(w.guardian, "family_weekly", false)).toMatchObject({ optedIn: false });
    await onAccountErased({ userId: w.coach.userID } as never);
    const left = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(AssistantWorkflowOptInRow, { userId: w.coach.userID }),
    );
    expect(left).toHaveLength(0);
    expect((await runs()).filter((r) => r.subjectId === w.coach.userID)).toHaveLength(0);
  });
});
