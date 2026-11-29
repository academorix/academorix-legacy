import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config, safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import {
  careWorld,
  giveFamilyConsent,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import { fakeAi } from "../../../../../../platform/ai/src/__tests__/fake-ai";
import { shareTermDraft, TERM_DRAFT_MAX } from "../actions/term-drafts";
import { termReportsForCoach } from "../actions/term-reports";

/*
 * The coach's own term report drafts: read, edit, keep / discard, share. Only the asker reaches a
 * draft (anyone else: not_found), a withdrawn AI consent hides the child's draft at once, and a
 * share writes one family-visible coach note, only from a kept draft.
 */

let w: CareWorld;
let adam: string;
const llm = fakeAi();
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const coach = () => w.headCoach as AuthData & { tenantID: string; userID: string };
const sources = {
  roster: async () => [...w.u10.athletes],
  facts: async () => ({
    facts: { athlete: { firstName: "Adam", age: 9 }, attendance: { ratePercent: 90 } },
    records: 2,
  }),
};
const consent = async (granted: boolean) => {
  await giveFamilyConsent(w.guardian); // Adam's family uses the app (first-use consent)
  return safety.setConsent(
    { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted },
    { authData: w.guardian },
  );
};
const mine = () => assistant.assistantTermDrafts({}, { authData: w.headCoach });
let draftId = "";

beforeAll(async () => {
  w = await careWorld("aitermdrafts");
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
  await consent(true);
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "ai.workflows.termReports",
      value: true,
      reason: "test",
    },
    { authData: operator },
  );
  await assistant.setAssistantWorkflow(
    { idempotencyKey: idem(), kind: "term_report", optedIn: true, locale: "en" },
    { authData: w.headCoach },
  );
  await termReportsForCoach(coach(), [w.u10.id], "2026-T1", sources);
  const first = (await mine()).drafts[0];
  if (!first) throw new Error("no draft was written");
  draftId = first.id;
});
afterAll(async () => {
  llm.restore();
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "ai.workflows.termReports",
      value: null,
      reason: "test",
    },
    { authData: operator },
  );
});

describe("term report drafts, the coach's own", () => {
  it("the coach lists their draft with athlete, term and status; filters narrow it", async () => {
    const r = await mine();
    expect(r.drafts).toHaveLength(1);
    expect(r.drafts[0]).toMatchObject({
      id: draftId,
      athleteId: adam,
      termKey: "2026-T1",
      status: "draft",
    });
    expect(r.drafts[0]!.text.length).toBeGreaterThan(0);
    expect(
      (await assistant.assistantTermDrafts({ termKey: "2026-T2" }, { authData: w.headCoach }))
        .drafts,
    ).toHaveLength(0);
    expect(
      (await assistant.assistantTermDrafts({ athleteId: adam }, { authData: w.headCoach })).drafts,
    ).toHaveLength(1);
  });

  it("another staff member and a family see nothing and get not_found", async () => {
    for (const other of [w.admin, w.guardian]) {
      expect((await assistant.assistantTermDrafts({}, { authData: other })).drafts).toHaveLength(0);
      await expect(
        assistant.editAssistantTermDraft(
          { idempotencyKey: idem(), id: draftId, text: "mine now" },
          { authData: other },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        assistant.setAssistantTermDraftStatus(
          { idempotencyKey: idem(), id: draftId, status: "kept" },
          { authData: other },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        assistant.shareAssistantTermDraft(
          { idempotencyKey: idem(), id: draftId },
          { authData: other },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    }
  });

  it("the coach edits the text (capped) and keeps or discards it", async () => {
    await expect(
      assistant.editAssistantTermDraft(
        { idempotencyKey: idem(), id: draftId, text: "x".repeat(TERM_DRAFT_MAX + 1) },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const edited = await assistant.editAssistantTermDraft(
      { idempotencyKey: idem(), id: draftId, text: "  Adam had a good term.  " },
      { authData: w.headCoach },
    );
    expect(edited).toMatchObject({ text: "Adam had a good term.", status: "draft" });
    const key = idem();
    const off = await assistant.setAssistantTermDraftStatus(
      { idempotencyKey: key, id: draftId, status: "discarded" },
      { authData: w.headCoach },
    );
    expect(off.status).toBe("discarded");
    await expect(
      assistant.editAssistantTermDraft(
        { idempotencyKey: idem(), id: draftId, text: "again" },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const kept = await assistant.setAssistantTermDraftStatus(
      { idempotencyKey: idem(), id: draftId, status: "kept" },
      { authData: w.headCoach },
    );
    expect(kept.status).toBe("kept");
  });

  it("share: only a kept draft, one family-visible note, once", async () => {
    const notes: { body: string; teamId: string; period: string; athleteId: string }[] = [];
    const stub = {
      teamFor: async () => w.u10.id,
      writeNote: async (
        _a: unknown,
        n: { body: string; teamId: string; period: string; athleteId: string },
      ) => {
        notes.push(n);
      },
    };
    // A draft that is not kept can't be shared: edit puts it back to "draft".
    await assistant.editAssistantTermDraft(
      { idempotencyKey: idem(), id: draftId, text: "Adam had a very good term." },
      { authData: w.headCoach },
    );
    await expect(shareTermDraft(coach(), draftId, idem(), stub)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    expect(notes).toHaveLength(0);
    await assistant.setAssistantTermDraftStatus(
      { idempotencyKey: idem(), id: draftId, status: "kept" },
      { authData: w.headCoach },
    );
    const done = await shareTermDraft(coach(), draftId, idem(), stub);
    expect(done.status).toBe("shared");
    expect(notes).toEqual([
      {
        athleteId: adam,
        teamId: w.u10.id,
        body: "Adam had a very good term.",
        period: "2026-T1",
        key: expect.any(String),
      },
    ]);
    await shareTermDraft(coach(), draftId, idem(), stub);
    expect(notes).toHaveLength(1);
    expect((await mine()).drafts[0]!.status).toBe("shared");
  });

  it("a withdrawn AI consent: the child's draft never comes back", async () => {
    await consent(false);
    expect((await mine()).drafts).toHaveLength(0);
    await expect(
      assistant.editAssistantTermDraft(
        { idempotencyKey: idem(), id: draftId, text: "late edit" },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
