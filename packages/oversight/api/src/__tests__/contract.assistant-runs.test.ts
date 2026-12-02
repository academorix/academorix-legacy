import { describe, expect, it } from "vitest";

import { AUTHORITIES, failure, key, makeAuth, reasonOf } from "../testing/auth-test-kit";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  type AssistantRun,
} from "../index";

/*
 * ASSISTANT runs (apps/academorix/docs/src/internal/specs/oversight-api.md, ASSISTANT): a question is started, polled while it
 * is written, stopped, refused or failed; the screening that askAssistant does applies at the start.
 */

type T = ReturnType<typeof makeAuth>;
const QUESTION = { questionId: "licences_expiring" } as const;

const start = (
  t: T,
  question: { questionId: string } | { text: string } = QUESTION,
  context?: object,
) => t.api.startAssistantRun({ question, ...(context ? { context } : {}), idempotencyKey: key() });

describe.each(AUTHORITIES)("assistant runs (%s)", (authorityId) => {
  async function ready(role = "head_of_licensing") {
    const t = makeAuth(authorityId);
    await t.signInAs(role);
    const on = (await t.api.getAssistant()).enabled;
    return { t, on };
  }

  it("is in the registry; askAssistant stays beside it", () => {
    for (const m of [
      "startAssistantRun",
      "getAssistantRun",
      "stopAssistantRun",
      "askAssistant",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("assistant");
    for (const m of ["startAssistantRun", "stopAssistantRun", "askAssistant"] as const)
      expect(OVERSIGHT_WRITES).toContain(m);
    expect(OVERSIGHT_WRITES).not.toContain("getAssistantRun");
  });

  it("answers `assistant_off` where the authority has not agreed, and writes where it has", async () => {
    const { t, on } = await ready();
    // Where the authority has not agreed the start is refused; where it has, the checks below run.
    const refusal = on ? undefined : await failure(() => start(t));
    expect(on || isApiError(refusal, "failed_precondition")).toBe(true);
    expect(on ? "assistant_off" : reasonOf(refusal)).toBe("assistant_off");
    if (!on) return;
    const { runId } = await start(t, QUESTION, { route: "/academies" });
    const thinking = await t.api.getAssistantRun({ runId });
    expect(thinking).toMatchObject({
      runId,
      state: "running",
      blocks: [],
      context: { route: "/academies" },
    });
    expect(thinking.retryAfterSeconds).toBeGreaterThan(0);
    expect(thinking.answer).toBeUndefined();

    // Blocks arrive one at a time and the sources of what is written are the `Looking at` list.
    t.advance(1000);
    const first = await t.api.getAssistantRun({ runId });
    expect(first.state === "running" || first.state === "answered").toBe(true);
    expect(first.blocks.length).toBeGreaterThanOrEqual(1);
    expect(first.lookingAt.length).toBeGreaterThanOrEqual(1);
    for (const s of first.lookingAt) expect(["A", "B", "C"]).toContain(s.level);

    t.advance(10_000);
    const done = await t.api.getAssistantRun({ runId });
    expect(done.state).toBe("answered");
    expect(done.retryAfterSeconds).toBeUndefined();
    expect(done.answer?.kind).toBe("answer");
    // The run's answer is the one askAssistant gives, written out.
    const direct = await t.api.askAssistant({ ...QUESTION, idempotencyKey: key() });
    expect(done.answer).toEqual(direct);
    expect(done.blocks).toEqual(direct.kind === "answer" ? direct.blocks : []);
    expect(done.blocks.length).toBeGreaterThan(1);
    // Each poll is a read: blocks only ever grow.
    expect(first.blocks.length).toBeLessThanOrEqual(done.blocks.length);
  });

  it("stops a run: what is written stays, nothing more comes, and a finished run is left as it is", async () => {
    const { t, on } = await ready();
    if (!on) return;
    const { runId } = await start(t);
    t.advance(850);
    const stopped = await t.api.stopAssistantRun({ runId, idempotencyKey: key() });
    expect(stopped.state).toBe("stopped");
    expect(stopped.answer).toBeUndefined();
    expect(stopped.blocks.length).toBeGreaterThanOrEqual(1);
    t.advance(30_000);
    const later = await t.api.getAssistantRun({ runId });
    expect(later.state).toBe("stopped");
    expect(later.blocks).toEqual(stopped.blocks);
    // A second Stop answers the run as it is.
    expect(await t.api.stopAssistantRun({ runId, idempotencyKey: key() })).toEqual(later);
    const finished = await start(t);
    t.advance(30_000);
    expect(
      (await t.api.stopAssistantRun({ runId: finished.runId, idempotencyKey: key() })).state,
    ).toBe("answered");
  });

  it("refuses at once for a child's name, a place outside reach and a decision; a draft carries its ref", async () => {
    const { t, on } = await ready();
    if (!on) return;
    const child = await start(t, {
      text: "Give me the name of the child in the incident at the pool.",
    });
    const refused = await t.api.getAssistantRun({ runId: child.runId });
    expect(refused.state).toBe("refused");
    expect(refused.answer).toMatchObject({ kind: "refusal", reason: "child_name" });
    const decision = await start(t, { text: "Should we fine them for that?" });
    expect((await t.api.getAssistantRun({ runId: decision.runId })).answer).toMatchObject({
      kind: "refusal",
      reason: "enforcement_decision",
    });
    const unknown = await start(t, { text: "What is the weather like in the harbour?" });
    t.advance(10_000);
    expect((await t.api.getAssistantRun({ runId: unknown.runId })).answer?.kind).toBe("unknown");
    // A draft is written like an answer; one that can go to someone carries the id to send it with.
    const brief = await start(t, { questionId: "draft_monthly_brief" });
    t.advance(60_000);
    const written = await t.api.getAssistantRun({ runId: brief.runId });
    expect(written).toMatchObject({ state: "answered", answer: { kind: "draft" } });
    const reminder = await start(t, { questionId: "draft_first_aid_reminder" });
    t.advance(60_000);
    const drafted = await t.api.getAssistantRun({ runId: reminder.runId });
    expect(drafted.state).toBe("answered");
    expect(drafted.answer?.kind).toBe("draft");
    expect(drafted.draftRef?.draftId).toBe("first_aid_reminder");
    const sent = await t.api.sendAssistantDraft({
      draftId: drafted.draftRef!.draftId,
      idempotencyKey: key(),
    });
    expect(sent.draftId).toBe("first_aid_reminder");
  });

  it("screens the question for a person at the start, and keeps the question nowhere", async () => {
    const { t, on } = await ready();
    if (!on) return;
    const e = await failure(() =>
      start(t, { text: "Tell me about ATH-•••• 7731 and call 0501234567" }),
    );
    expect(isApiError(e, "invalid_argument")).toBe(true);
    expect(reasonOf(e)).toBe("person_in_text");
    const ctx = await failure(() => start(t, QUESTION, { route: "/academies/ATH-•••• 7731" }));
    expect(reasonOf(ctx)).toBe("person_in_text");
    expect(
      isApiError(
        await failure(() => start(t, QUESTION, { route: "academies" })),
        "invalid_argument",
      ),
    ).toBe(true);
    expect(isApiError(await failure(() => start(t, { text: "" })), "invalid_argument")).toBe(true);
    expect(isApiError(await failure(() => start(t, { questionId: "nope" })), "not_found")).toBe(
      true,
    );
    const { runId } = await start(t, { text: "How many licences expire soon?" });
    t.advance(10_000);
    const run: AssistantRun = await t.api.getAssistantRun({ runId });
    expect(JSON.stringify(run)).not.toContain("How many licences");
  });

  it("limits the starts and keeps a run its own official's", async () => {
    const { t, on } = await ready();
    if (!on) return;
    for (let n = 0; n < 6; n += 1) await start(t);
    const limited = await failure(() => start(t));
    expect(isApiError(limited, "resource_exhausted")).toBe(true);
    expect((limited as { retryAfterSeconds?: number }).retryAfterSeconds).toBeGreaterThan(0);
    t.advance(61_000);
    const { runId } = await start(t);
    await t.signInAs("chairman");
    expect(isApiError(await failure(() => t.api.getAssistantRun({ runId })), "not_found")).toBe(
      true,
    );
    expect(
      isApiError(
        await failure(() => t.api.stopAssistantRun({ runId, idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
  });

  it("fails when the provider is lost (the demo's connection lost) after a moment", async () => {
    const { t, on } = await ready();
    if (!on) return;
    await t.api.demo!.setDemoShow({ show: "connectionLost", on: true, idempotencyKey: key() });
    const { runId } = await start(t);
    expect((await t.api.getAssistantRun({ runId })).state).toBe("running");
    t.advance(2000);
    const failed = await t.api.getAssistantRun({ runId });
    expect(failed).toMatchObject({
      state: "failed",
      failed: { reason: "provider_unavailable" },
      blocks: [],
    });
  });

  it("is for the roles that may use the Assistant", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("call_centre");
    expect(isApiError(await failure(() => start(t)))).toBe(true);
  });
});
