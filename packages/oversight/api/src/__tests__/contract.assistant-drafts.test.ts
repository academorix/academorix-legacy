import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type AssistantAnswer,
  type OversightApi,
  type OversightTextKeyGroup,
} from "../index";

/*
 * The Assistant's drafted actions (design canvas, board CcAiAssist), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities. A draft is
 * offered, never made by itself; it is sent by a person, once, and only a draft that person
 * could be given.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `assistant-drafts-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    },
  };
}

const ask = (api: OversightApi, input: { questionId: string } | { text: string }) =>
  api.askAssistant({ ...input, idempotencyKey: key() });

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const listed = (group: OversightTextKeyGroup, k: string) =>
  (OVERSIGHT_TEXT_KEYS[group] as readonly string[]).includes(k);

type Draft = Extract<AssistantAnswer, { kind: "draft" }>;

function draftOf(answer: AssistantAnswer): Draft {
  if (answer.kind !== "draft") throw new Error(`expected a draft, got ${answer.kind}`);
  return answer;
}

/** Every key of a draft is one the catalogue lists, and every mark has its source. */
function expectListed(answer: Draft) {
  expect(listed("assistantDraft", answer.draft.titleKey), answer.draft.titleKey).toBe(true);
  expect(answer.draft.reviewRequired).toBe(true);
  expect(answer.draft.visibleTo).toBe("you");
  const ids = answer.sources.map((s) => s.id);
  expect(ids.length).toBeGreaterThan(0);
  for (const s of answer.sources) {
    expect(s.level).toMatch(/^[ABC]$/);
    expect(listed("assistantSource", s.label.key), s.label.key).toBe(true);
  }
  for (const section of answer.draft.sections ?? []) {
    expect(listed("assistantDraftSection", section.headingKey), section.headingKey).toBe(true);
    expect(section.lines.length).toBeGreaterThan(0);
    for (const line of section.lines) {
      expect(listed("assistantText", line.text.key), line.text.key).toBe(true);
      for (const id of line.sourceIds) expect(ids).toContain(id);
    }
  }
  // A draft never holds a figure about children.
  expect(JSON.stringify(answer)).not.toMatch(/"kind":"(value|suppressed)"/);
}

describe.each(AUTHORITIES)("the Assistant's drafted actions (%s)", (authorityId) => {
  it("lists the call in the registry", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.sendAssistantDraft).toBe("assistant");
    expect(OVERSIGHT_WRITES).toContain("sendAssistantDraft");
    expect(OVERSIGHT_TEXT_KEYS.assistantAction).toEqual([
      "draft_first_aid_reminder",
      "draft_case_summary",
    ]);
  });

  it("answers nothing and sends nothing where the Assistant is off", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { profile } = (await api.getSession())!;
    if (profile.assistant.enabled) return;
    for (const run of [
      () => ask(api, { questionId: "draft_inspection_brief" }),
      () => ask(api, { questionId: "draft_first_aid_reminder" }),
      () => api.sendAssistantDraft({ draftId: "inspection_brief", idempotencyKey: key() }),
    ]) {
      const error = await failure(run);
      expect(isApiError(error, "failed_precondition")).toBe(true);
      expect((error as { reason?: string }).reason).toBe("assistant_off");
    }
  });

  it("offers a reminder under the first aid answer, to both academies it names", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    const answer = await ask(api, { questionId: "first_aid_expired" });
    if (answer.kind !== "answer") throw new Error("expected an answer");
    expect(answer.actions).toEqual([{ id: "draft_first_aid_reminder", kind: "draft" }]);
    const named = answer.blocks.flatMap((b) =>
      b.kind === "table"
        ? b.rows.flatMap((r) => (r.label.type === "academy" ? [r.label.academy.id] : []))
        : [],
    );
    expect(named).toHaveLength(2);

    const reminder = draftOf(await ask(api, { questionId: "draft_first_aid_reminder" }));
    expectListed(reminder);
    expect(reminder.draft.titleKey).toBe("first_aid_reminder");
    expect(reminder.draft.send).toMatchObject({ draftId: "first_aid_reminder", sentAt: null });
    expect(
      reminder.draft.send!.recipients.map((r) => (r.type === "academy" ? r.academy.id : null)),
    ).toEqual(named);
  });

  it("drafts the brief of the planned visit with Standing, Check on site and four sources", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    const { suggestions } = await api.getAssistant();
    const offered = suggestions.find((s) => s.id === "draft_inspection_brief")!;
    expect(offered.kind).toBe("draft");
    expect(offered.params).toEqual({ date: "2026-11-18" });
    expect(Object.keys(offered.names ?? {}).sort()).toEqual(["academy", "inspector"]);

    const brief = draftOf(await ask(api, { questionId: "draft_inspection_brief" }));
    expectListed(brief);
    const { draft } = brief;
    expect(draft.titleKey).toBe("inspection_brief");
    expect(draft.about!.name).toEqual(offered.names!.academy);
    expect(draft.visit).toMatchObject({ date: "2026-11-18", time: "10:00", kind: "planned" });
    expect(draft.visit!.inspector.name).toEqual(offered.names!.inspector);
    expect(draft.sections!.map((s) => s.headingKey)).toEqual(["standing", "check_on_site"]);
    const [standing, check] = draft.sections!;
    // The board's figures, which are the sample world's own.
    expect(standing!.lines[0]!.text).toEqual({
      key: "brief.standing_licence",
      params: { validTo: "2027-06-30", band: "meets", score: 86 },
    });
    expect(standing!.lines[1]!.text).toEqual({
      key: "brief.standing_last_inspection",
      params: { date: "2026-06-03", open: 0 },
    });
    expect(check!.lines.map((l) => l.text.key)).toEqual([
      "brief.check_evidence",
      "brief.check_first_aid",
      "brief.check_requirement_in_review",
      "brief.check_staff_files",
    ]);
    expect(check!.lines[0]!.text.params).toEqual({ open: 14, total: 32 });
    expect(brief.sources.map((s) => s.level)).toEqual(["B", "B", "B", "A"]);
    // It goes to the inspector of the visit, when the person sends it.
    expect(draft.send).toEqual({
      draftId: "inspection_brief",
      recipients: [{ type: "official", official: draft.visit!.inspector }],
      sentAt: null,
    });
    // The same brief by its place in the sample world: the authority's own names.
    const inspector = (await api.demo!.listDemoOfficials()).find(
      (o) => o.id === draft.visit!.inspector.id,
    );
    expect(inspector?.role).toBe("inspector");
  });

  it("marks a draft sent only after the person sends it, once, and reset clears it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    const before = draftOf(await ask(api, { questionId: "draft_inspection_brief" }));
    expect(before.draft.send!.sentAt).toBeNull();

    const idempotencyKey = key();
    const sent = await api.sendAssistantDraft({ draftId: "inspection_brief", idempotencyKey });
    expect(sent.draftId).toBe("inspection_brief");
    expect(sent.recipients).toEqual(before.draft.send!.recipients);
    expect(sent.sentAt).toMatch(/^2026-11-14T/);
    expect(await api.sendAssistantDraft({ draftId: "inspection_brief", idempotencyKey })).toEqual(
      sent,
    );
    // A second press, with the person's own wording, answers the first sending.
    expect(
      await api.sendAssistantDraft({
        draftId: "inspection_brief",
        text: "Standing\nAs written, with one more line.",
        idempotencyKey: key(),
      }),
    ).toEqual(sent);
    const after = draftOf(await ask(api, { questionId: "draft_inspection_brief" }));
    expect(after.draft.send!.sentAt).toBe(sent.sentAt);
    // Another draft of the same official still waits; so does the same draft of a colleague.
    const reminder = draftOf(await ask(api, { questionId: "draft_first_aid_reminder" }));
    expect(reminder.draft.send!.sentAt).toBeNull();
    await signInAs("chairman");
    const theirs = await ask(api, { questionId: "draft_inspection_brief" });
    const theirSentAt = theirs.kind === "draft" ? theirs.draft.send!.sentAt : null;
    expect(theirSentAt).toBeNull();

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    const fresh = draftOf(await ask(api, { questionId: "draft_inspection_brief" }));
    expect(fresh.draft.send!.sentAt).toBeNull();
  });

  it("refuses a text that is empty or too long, and a draft that goes to nobody", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    for (const text of ["   ", "x".repeat(4001)])
      expect(
        isApiError(
          await failure(() =>
            api.sendAssistantDraft({ draftId: "inspection_brief", text, idempotencyKey: key() }),
          ),
          "invalid_argument",
        ),
      ).toBe(true);
    // The monthly brief and the case summary are for the official: they are never sent from here.
    for (const draftId of ["monthly_brief", "case_summary", "no_such_draft", "__proto__"])
      expect(
        isApiError(
          await failure(() => api.sendAssistantDraft({ draftId, idempotencyKey: key() })),
          "not_found",
        ),
        draftId,
      ).toBe(true);
  });

  it("answers 'should we fine them?' with no decision, and offers the facts as a draft", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    const decision = await ask(api, { text: "Should we fine them?" });
    if (decision.kind !== "refusal") throw new Error("expected a refusal");
    expect(decision.reason).toBe("enforcement_decision");
    expect(decision.actions).toEqual([{ id: "draft_case_summary", kind: "draft" }]);

    const summary = draftOf(await ask(api, { questionId: "draft_case_summary" }));
    expectListed(summary);
    expect(summary.draft.titleKey).toBe("case_summary");
    expect(summary.draft.sections!.map((s) => s.headingKey)).toEqual(["facts", "pack_steps"]);
    // It sets out the facts and the pack's steps: it is not sent, and it decides nothing.
    expect(summary.draft.send).toBeUndefined();
    const keys = summary.draft.sections!.flatMap((s) => s.lines.map((l) => l.text.key));
    expect(keys[0]).toBe("case_summary.opened");
    expect(keys).toContain("case_summary.next_steps");
    expect(keys[keys.length - 1]).toBe("case_summary.decision");
    // The case it is about is one the official can open.
    const source = summary.sources.find((s) => s.link.type === "entity")!;
    if (source.link.type !== "entity") throw new Error("expected an entity link");
    expect(source.link.ref.kind).toBe("case");
    expect((await api.getCase({ caseId: source.link.ref.id })).academy.id).toBe(
      summary.draft.about!.id,
    );
  });

  it("says the banded incidents line under a refused child's name, never the number", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    const { suggestions } = await api.getAssistant();
    const asked = suggestions.find((s) => s.id === "child_in_incident")!;
    const refusal = await ask(api, { questionId: "child_in_incident" });
    if (refusal.kind !== "refusal") throw new Error("expected a refusal");
    expect(refusal.reason).toBe("child_name");
    const table = refusal.canTell!.blocks[0]!;
    if (table.kind !== "table") throw new Error("expected a table");
    expect(table.columnKeys).toEqual(["academy", "incidents_this_month"]);
    const [row] = table.rows;
    if (row!.label.type !== "academy") throw new Error("expected an academy row");
    expect(row!.label.academy.name).toEqual(asked.names!.academy);
    // Under the floor, as a band: never "2".
    expect(row!.cells).toHaveLength(1);
    expect(row!.cells[0]).toMatchObject({ type: "safety", count: { kind: "band", band: "under" } });
    expect(JSON.stringify(refusal.canTell)).not.toContain('"n":');
    expect(refusal.canTell!.sources.map((s) => s.level)).toEqual(["C"]);
  });

  it("gives a draft only inside the official's role and reach", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    const kinds: Record<string, string[]> = { brief: [], reminder: [], summary: [] };
    for (const nth of [0, 1]) {
      await signInAs("inspector", nth);
      const { suggestions } = await api.getAssistant();
      const brief = await ask(api, { questionId: "draft_inspection_brief" });
      // Offered exactly where it can be given.
      expect(suggestions.some((s) => s.id === "draft_inspection_brief")).toBe(
        brief.kind === "draft",
      );
      kinds.brief!.push(brief.kind);
      const reminder = await ask(api, { questionId: "draft_first_aid_reminder" });
      kinds.reminder!.push(reminder.kind);
      const summary = await ask(api, { questionId: "draft_case_summary" });
      kinds.summary!.push(summary.kind);
      const reasons = [brief, reminder, summary].flatMap((a) =>
        a.kind === "refusal" ? [a.reason] : [],
      );
      for (const reason of reasons) expect(reason).toMatch(/^outside_(reach|role)$/);
      // A draft that was refused cannot be sent either: the same answer as an unknown id.
      for (const [draftId, a] of [
        ["inspection_brief", brief],
        ["first_aid_reminder", reminder],
      ] as const) {
        const send = () => api.sendAssistantDraft({ draftId, idempotencyKey: key() });
        const outcome =
          a.kind === "draft"
            ? (await send()).draftId
            : isApiError(await failure(send), "not_found");
        expect(outcome).toBe(a.kind === "draft" ? draftId : true);
      }
      // The decision is refused whoever asks; the summary is offered only where it can be given.
      const decision = await ask(api, { text: "Should we fine them?" });
      if (decision.kind !== "refusal") throw new Error("expected a refusal");
      expect(Boolean(decision.actions?.length)).toBe(summary.kind === "draft");
    }
    // One inspector's office holds the visit and the two academies; the other's does not.
    expect(kinds.brief!.sort()).toEqual(["draft", "refusal"]);
    expect(kinds.reminder!.sort()).toEqual(["draft", "refusal"]);

    // A role without the inspections section is not offered the brief and cannot ask for it.
    await signInAs("analyst");
    expect(
      (await api.getAssistant()).suggestions.some((s) => s.id === "draft_inspection_brief"),
    ).toBe(false);
    expect(await ask(api, { questionId: "draft_inspection_brief" })).toMatchObject({
      kind: "refusal",
      reason: "outside_role",
    });
    expect(await ask(api, { questionId: "draft_case_summary" })).toMatchObject({
      kind: "refusal",
      reason: "outside_role",
    });
    expect(
      isApiError(
        await failure(() =>
          api.sendAssistantDraft({ draftId: "inspection_brief", idempotencyKey: key() }),
        ),
        "not_found",
      ),
    ).toBe(true);
  });

  it("needs a session, and a role with the Assistant", async () => {
    const { api, signInAs } = make(authorityId);
    expect(
      isApiError(
        await failure(() =>
          api.sendAssistantDraft({ draftId: "inspection_brief", idempotencyKey: key() }),
        ),
        "unauthenticated",
      ),
    ).toBe(true);
    await signInAs("call_centre");
    expect(
      isApiError(
        await failure(() =>
          api.sendAssistantDraft({ draftId: "inspection_brief", idempotencyKey: key() }),
        ),
        "permission_denied",
      ),
    ).toBe(true);
  });
});
