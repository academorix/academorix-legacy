import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import {
  careWorld,
  giveFamilyConsent,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import { fakeAi } from "../../../../../../platform/ai/src/__tests__/fake-ai";
import { AiDraftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  residencyReads,
  resetResidencyCache,
} from "../../ai_consent/functions/policy/residency-api";
import { runTermReports, termReportsForCoach } from "../actions/term-reports.action";

/*
 * Term report drafts (plan ai-full-scope §11), Encore test. Off (the default): the run reads
 * nothing and calls no model. On, a coach who never opted in gets nothing (DPIA row 6). On: one draft per consented athlete, kept as the coach's own draft
 * (a guardian can't open it), a family access-log line, and a re-run for the same term writes
 * nothing.
 */

let w: CareWorld;
let adam: string;
const llm = fakeAi();
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const tenantFlag = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "ai.workflows.termReports",
      value,
      reason: "test",
    },
    { authData: operator },
  );
const coach = () => w.headCoach as AuthData & { tenantID: string; userID: string };
/*
 * The care test world keeps its rosters in scheduling and safety, not people: the roster and the
 * allow-listed facts are stubbed; consent, the run claim, the engine call, the draft, the access
 * log and who can read the draft are the real services.
 */
const sources = {
  roster: async () => [...w.u10.athletes],
  facts: async () => ({
    facts: { athlete: { firstName: "Adam", age: 9 }, attendance: { ratePercent: 90 } },
    records: 2,
  }),
};

/** ACA-2747: the academy's data region reads as unknown (unreadable) for the length of `run`. */
async function withUnknownRegion<T>(run: () => Promise<T>): Promise<T> {
  resetResidencyCache();
  const spy = vi.spyOn(residencyReads, "region").mockResolvedValue("unknown");
  try {
    return await run();
  } finally {
    spy.mockRestore();
    resetResidencyCache();
  }
}

beforeAll(async () => {
  w = await careWorld("aiterm");
  adam = w.u10.athletes[0]!;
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
  await giveFamilyConsent(w.guardian); // Adam's family uses the app (first-use consent)
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: true },
    { authData: w.guardian },
  );
});
afterAll(async () => {
  llm.restore();
  await tenantFlag(null);
});

describe("term report drafts", () => {
  it("off (the default): nothing is read and no model is called", async () => {
    const before = llm.sent().length;
    expect((await runTermReports(w.tenantId, "2026-T1")).status).toBe("off");
    expect(llm.sent().length).toBe(before);
  });

  it("on: a coach who never opted in gets nothing (no read, no model call); opting in is for staff", async () => {
    await tenantFlag(true);
    const before = llm.sent().length;
    let read = 0;
    const counting = {
      roster: async () => {
        read++;
        return sources.roster();
      },
      facts: sources.facts,
    };
    expect(await termReportsForCoach(coach(), [w.u10.id], "2026-T1", counting)).toMatchObject({
      drafted: 0,
      held: 0,
      skipped: 1,
    });
    expect(read).toBe(0);
    expect(llm.sent().length).toBe(before);
    // The academy run looks up no coach who hasn't opted in either.
    const run = await runTermReports(w.tenantId, "2026-T9");
    expect(run.status).toBe("ran");
    expect(run.drafted + run.held + run.failed + run.already).toBe(0);
    expect(llm.sent().length).toBe(before);
    // The opt-in itself: the coach's own choice, refused for a guardian.
    const set = (who: AuthData) =>
      assistant.setAssistantWorkflow(
        { idempotencyKey: idem(), kind: "term_report", optedIn: true, locale: "en" },
        { authData: who },
      );
    await expect(set(w.guardian)).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await set(w.headCoach)).toMatchObject({ kind: "term_report", optedIn: true });
    const list = await assistant.assistantWorkflows({ authData: w.headCoach });
    expect(list.workflows.find((x) => x.kind === "term_report")).toMatchObject({ optedIn: true });
  });

  it("an academy whose data region can't be read: no read, no model call, no draft (ACA-2747)", async () => {
    await tenantFlag(true);
    const before = llm.sent().length;
    let read = 0;
    const counting = {
      roster: async () => {
        read++;
        return sources.roster();
      },
      facts: sources.facts,
    };
    const r = await withUnknownRegion(() =>
      termReportsForCoach(coach(), [w.u10.id], "2026-T1", counting),
    );
    expect(r).toMatchObject({ drafted: 0, held: 0, skipped: 1 });
    expect(read).toBe(0);
    expect(llm.sent().length).toBe(before);
  });

  it("on: one draft per consented athlete, kept for the coach only, with the access-log line", async () => {
    await tenantFlag(true);
    const r = await termReportsForCoach(coach(), [w.u10.id], "2026-T1", sources);
    expect(r.drafted + r.held).toBe(1); // only Adam has AI consent
    const drafts = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(AiDraftRow, { capability: "workflow.term-report" }),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]!.askerId).toBe(w.headCoach.userID);
    expect(drafts[0]!.subjectId).toBe(adam);
    // Never reaches a family: the guardian can't open the coach's draft.
    await expect(
      assistant.assistantDraft({ id: drafts[0]!.id }, { authData: w.guardian }),
    ).rejects.toMatchObject({ code: "not_found" });
    const log = await safety.accessLog({ athleteId: adam }, { authData: w.guardian });
    expect(log.entries.some((e) => e.resource === "ai_draft" && /term/.test(e.reason))).toBe(true);
  });

  it("a re-run for the same term writes nothing and calls no model", async () => {
    const before = llm.sent().length;
    const r = await termReportsForCoach(coach(), [w.u10.id], "2026-T1", sources);
    expect(r).toMatchObject({ drafted: 0, held: 0, already: 1 });
    expect(llm.sent().length).toBe(before);
  });
});
