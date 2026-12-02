import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, assistant, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  AiDraftRow,
  AiFeedbackRow,
  AssistantConnectorGrantRow,
  AssistantMessageRow,
  AssistantRequestRow,
  AssistantThreadRow,
  AssistantWorkflowOptInRow,
  AssistantWorkflowRunRow,
} from "../database/entities/entities";
import { hashConnectorToken } from "../modules/connectors/actions/connectors.action";
import { onAccountErased } from "../modules/data_lifecycle/listeners/member-erasure.listener";
import { getOrm } from "../database/orm";
import { beginThreadTurn, answerMessage } from "../modules/threads/functions/thread-turns.function";
import { threadStore } from "../modules/threads/actions/threads.action";
import { NEW_CHAT } from "../modules/threads/functions/title.function";

/*
 * Interest capture (api.ts): the denial rule, the caller's own requests only, the launch list,
 * and tenant isolation — another academy sees nothing; RLS fails closed without the tenant.
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  return { ...t, owner: as("owner"), coach: as("coach") };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
const ask = (who: AuthData, over: Record<string, unknown> = {}) =>
  assistant.assistantInterest(
    {
      idempotencyKey: idem(),
      context: { route: "/people/athletes/ath_x", kind: "athlete", recordId: "ath_x" },
      prompt: "Summarise this athlete's attendance",
      assistant: "coach",
      notify: false,
      ...over,
    },
    { authData: who },
  );

beforeAll(async () => {
  A = await academy("asst");
  B = await academy("asstb");
});

describe("assistant interest", () => {
  it("saves an ask; the caller reads back only their own prompts, newest first", async () => {
    const r = await ask(A.owner);
    expect(r.notifying).toBe(false);
    await ask(A.owner, { prompt: "Second", notify: true });
    await ask(A.coach, { prompt: "Someone else's" });
    await ask(A.owner, { prompt: "", notify: true }); // a plain "notify me" isn't listed
    const mine = await assistant.assistantRequests({}, { authData: A.owner });
    expect(mine.requests.map((x) => x.prompt)).toEqual([
      "Second",
      "Summarise this athlete's attendance",
    ]);
    expect(mine.requests[0]).toMatchObject({ route: "/people/athletes/ath_x", kind: "athlete" });
    expect((await assistant.assistantWaitlist({ authData: A.owner })).notifying).toBe(true);
    expect((await assistant.assistantWaitlist({ authData: A.coach })).notifying).toBe(false);
  });

  it("refuses safeguarding / medical kinds, a missing route and an over-long prompt", async () => {
    for (const kind of ["safeguarding-case", "medical", "medical-profile", "injury"])
      await expect(
        ask(A.owner, { context: { route: "/health", kind, recordId: "x" } }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(ask(A.owner, { context: { route: "athletes" } })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(ask(A.owner, { prompt: "x".repeat(2001) })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  // Ported from the retired fixture adapter's assistant tests.
  it("replays the same request for the same Idempotency-Key; limit caps the list; incident is refused too", async () => {
    const who = authAs({
      tenantID: A.tenantId,
      userID: newPublicId("user"),
      grants: [grant("owner", A.rootPath)],
    });
    const key = idem();
    const first = await ask(who, { idempotencyKey: key, prompt: "Summarise Adam" });
    const again = await ask(who, { idempotencyKey: key, prompt: "Summarise Adam" });
    expect(again.id).toBe(first.id);
    await ask(who, { prompt: "Who's missing this week?" });
    expect((await assistant.assistantRequests({}, { authData: who })).requests).toHaveLength(2);
    expect(
      (await assistant.assistantRequests({ limit: 1 }, { authData: who })).requests,
    ).toHaveLength(1);
    for (const kind of ["safeguarding", "incident"])
      await expect(
        ask(who, { context: { route: "/health/x", kind, recordId: "x" } }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("isolation", () => {
  it("another academy sees none of these requests or the launch list", async () => {
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    expect((await assistant.assistantRequests({}, { authData: other })).requests).toEqual([]);
    expect((await assistant.assistantWaitlist({ authData: other })).notifying).toBe(false);
  });

  it("RLS fails closed: without the tenant set, no rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_requests");
    expect(rows[0]!.n).toBe("0");
    const mine = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.count(AssistantRequestRow, {}),
    );
    expect(mine).toBeGreaterThan(0);
  });
});

describe("AI drafts", () => {
  const runAsk = (who: AuthData) =>
    assistant.assistantRun(
      { idempotencyKey: idem(), capability: "assistant.ask", locale: "en", text: "Plan next week" },
      { authData: who },
    );
  const feedback = (who: AuthData, id: string, verdict: string, note?: string) =>
    assistant.assistantDraftFeedback(
      { idempotencyKey: idem(), id, verdict, note },
      { authData: who },
    );

  it("stores each answer with its check results; only the asker reads it or leaves feedback", async () => {
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: A.owner },
    );
    const r = await runAsk(A.owner);
    expect(r.draftId).toMatch(/^aid_/);
    const d = await assistant.assistantDraft({ id: r.draftId }, { authData: A.owner });
    expect(d).toMatchObject({
      id: r.draftId,
      capability: "assistant.ask",
      locale: "en",
      status: "generated",
      checks: {
        pass: true,
        attempts: 1,
        leak: { pass: true, terms: [] },
        ratings: { pass: true, phrases: [] },
        language: { pass: true, expected: "en" },
      },
      feedback: null,
    });
    expect(d.content).toContain("Plan next week");

    await expect(
      assistant.assistantDraft({ id: r.draftId }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(feedback(A.coach, r.draftId, "useful")).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(feedback(A.owner, r.draftId, "great")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(feedback(A.owner, r.draftId, "wrong", "x".repeat(501))).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      assistant.assistantDraft({ id: "air_nope" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    await feedback(A.owner, r.draftId, "wrong", "Missed the Friday session");
    await feedback(A.owner, r.draftId, "tone"); // a second verdict replaces the first
    const again = await assistant.assistantDraft({ id: r.draftId }, { authData: A.owner });
    expect(again.feedback).toEqual({ verdict: "tone", note: "" });
  });

  it("another academy can't see a draft; RLS fails closed; drafts go after 90 days", async () => {
    const r = await runAsk(A.owner);
    await feedback(A.owner, r.draftId, "useful");
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    await expect(
      assistant.assistantDraft({ id: r.draftId }, { authData: other }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(feedback(other, r.draftId, "useful")).rejects.toMatchObject({
      code: "not_found",
    });

    const orm = await getOrm();
    for (const table of [
      "ai_drafts",
      "ai_feedback",
      "match_report_drafts",
      "assistant_story_drafts",
    ]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
      expect(rows[0]!.n).toBe("0");
    }
    const count = () =>
      withTenant(orm, { tenantID: A.tenantId }, async (em) => ({
        drafts: await em.count(AiDraftRow, {}),
        feedback: await em.count(AiFeedbackRow, {}),
      }));
    expect((await count()).drafts).toBeGreaterThan(0);

    const day = 86_400_000;
    await assistant.purgeOldDrafts({ at: new Date(Date.now() + 89 * day).toISOString() });
    expect((await count()).drafts).toBeGreaterThan(0);
    await assistant.purgeOldDrafts({ at: new Date(Date.now() + 91 * day).toISOString() });
    expect(await count()).toEqual({ drafts: 0, feedback: 0 });
  });
});

describe("saved prompt retention (DPIA C7)", () => {
  it("keeps saved prompts for 90 days, then the daily purge deletes them", async () => {
    const R = await academy("asstret");
    await ask(R.coach, { prompt: "Draft a reminder for Saturday" });
    const orm = await getOrm();
    const count = () =>
      withTenant(orm, { tenantID: R.tenantId }, (em) => em.count(AssistantRequestRow, {}));
    expect(await count()).toBe(1);
    const day = 86_400_000;
    await assistant.purgeOldPrompts({ at: new Date(Date.now() + 89 * day).toISOString() });
    expect(await count()).toBe(1);
    await assistant.purgeOldPrompts({ at: new Date(Date.now() + 91 * day).toISOString() });
    expect(await count()).toBe(0);
  });
});

describe("member account erased (DPIA C8)", () => {
  it("deletes the member's saved prompts and waitlist entry in every academy; others stay", async () => {
    const E = await academy("asster");
    await ask(E.coach, { prompt: "Draft a team update", notify: true });
    await ask(E.owner, { prompt: "Draft a welcome message" });
    const orm = await getOrm();
    const mine = (userId: string) =>
      withTenant(orm, { tenantID: E.tenantId }, (em) => em.count(AssistantRequestRow, { userId }));
    expect(await mine(E.coach.userID)).toBe(1);
    await onAccountErased({ version: 1, userId: E.coach.userID });
    expect(await mine(E.coach.userID)).toBe(0);
    expect(await mine(E.owner.userID)).toBe(1);
    // Idempotent: a redelivery deletes nothing more.
    expect(await onAccountErased({ version: 1, userId: E.coach.userID })).toMatchObject({
      prompts: 0,
    });
  });
});

describe("saved conversations: isolation, retention, erasure (ai.threads)", () => {
  type Caller = AuthData & { tenantID: string; userID: string };
  const operator: AuthData = {
    ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
    secondFactor: "totp",
  };
  const threadsOn = (tenantId: string) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId,
        key: "ai.threads",
        value: true,
        reason: "test",
      },
      { authData: operator },
    );
  /** One conversation (a question and its answer) written as the chat socket writes it. */
  async function conversation(who: AuthData, question: string): Promise<string> {
    const store = threadStore(who as Caller);
    const t = await beginThreadTurn(store, {
      t: "ask",
      locale: "en",
      parsed: { question, history: [] },
      special: () => false,
    });
    await store.append(t.threadId, answerMessage({ status: "done", text: `About: ${question}` }));
    return t.threadId;
  }
  const rename = (who: AuthData, id: string) =>
    assistant.renameAssistantThread(
      { idempotencyKey: idem(), id, title: "Taken" },
      { authData: who },
    );
  const remove = (who: AuthData, id: string) =>
    assistant.deleteAssistantThread({ idempotencyKey: idem(), id }, { authData: who });

  beforeAll(async () => {
    await threadsOn(A.tenantId);
    await threadsOn(B.tenantId);
  });

  it("another academy cannot list, read, rename or delete A's threads (same person, other tenant)", async () => {
    const id = await conversation(A.owner, "Who is missing on Tuesday?");
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    expect((await assistant.assistantThreads({}, { authData: other })).threads).toEqual([]);
    await expect(assistant.assistantThread({ id }, { authData: other })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(rename(other, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(remove(other, id)).rejects.toMatchObject({ code: "not_found" });
    // The socket cannot continue it from the other academy either.
    await expect(
      beginThreadTurn(threadStore(other as Caller), {
        t: "ask",
        threadId: id,
        locale: "en",
        parsed: { question: "Continue", history: [] },
        special: () => false,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    // Untouched for the owner.
    const mine = await assistant.assistantThread({ id }, { authData: A.owner });
    expect(mine.thread.title).toBe("Who is missing on Tuesday?");
    expect(mine.messages).toHaveLength(2);
  });

  it("another person in the same academy gets not_found; the list is the caller's own", async () => {
    const id = await conversation(A.owner, "Fees due this month");
    await expect(assistant.assistantThread({ id }, { authData: A.coach })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(rename(A.coach, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(remove(A.coach, id)).rejects.toMatchObject({ code: "not_found" });
    const coachList = await assistant.assistantThreads({ limit: 50 }, { authData: A.coach });
    expect(coachList.threads.map((t) => t.id)).not.toContain(id);
  });

  it("RLS fails closed: without the tenant set, no thread or message rows", async () => {
    await conversation(A.coach, "Plan the U10 week");
    const orm = await getOrm();
    for (const table of ["assistant_threads", "assistant_messages"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
      expect(rows[0]!.n).toBe("0");
    }
    const inA = await withTenant(orm, { tenantID: A.tenantId }, async (em) => ({
      threads: await em.count(AssistantThreadRow, {}),
      messages: await em.count(AssistantMessageRow, {}),
    }));
    expect(inA.threads).toBeGreaterThan(0);
    expect(inA.messages).toBeGreaterThan(0);
  });

  it("a thread idle for 90 days is purged with its messages; a newer one stays", async () => {
    const R = await academy("asstthr");
    await threadsOn(R.tenantId);
    await conversation(R.coach, "Saturday plan");
    const orm = await getOrm();
    const count = () =>
      withTenant(orm, { tenantID: R.tenantId }, async (em) => ({
        threads: await em.count(AssistantThreadRow, {}),
        messages: await em.count(AssistantMessageRow, {}),
      }));
    expect(await count()).toEqual({ threads: 1, messages: 2 });
    const day = 86_400_000;
    await assistant.purgeOldThreads({ at: new Date(Date.now() + 89 * day).toISOString() });
    expect(await count()).toEqual({ threads: 1, messages: 2 });
    await assistant.purgeOldThreads({ at: new Date(Date.now() + 91 * day).toISOString() });
    expect(await count()).toEqual({ threads: 0, messages: 0 });
  });

  it("each message goes 90 days after it was written, even in a thread still in use", async () => {
    const R = await academy("asstmsg");
    await threadsOn(R.tenantId);
    const id = await conversation(R.coach, "How did Sami do on Tuesday?");
    const orm = await getOrm();
    const day = 86_400_000;
    const later = new Date(Date.now() + 60 * day);
    // The same thread used again 60 days later.
    await withTenant(orm, { tenantID: R.tenantId }, async (em) => {
      em.create(AssistantMessageRow, {
        id: newPublicId("aiMessage"),
        tenantId: R.tenantId,
        threadId: id,
        userId: R.coach.userID,
        role: "user",
        kind: "message",
        text: "Plan Saturday",
        status: "done",
        toolNames: [],
        createdAt: later,
      });
      const t = await em.findOneOrFail(AssistantThreadRow, { id });
      em.assign(t, { lastMessageAt: later });
      await em.flush();
    });
    const r = await assistant.purgeOldThreads({
      at: new Date(Date.now() + 91 * day).toISOString(),
    });
    expect(r.messages).toBeGreaterThanOrEqual(2);
    const left = await withTenant(orm, { tenantID: R.tenantId }, async (em) => ({
      thread: await em.findOne(AssistantThreadRow, { id }),
      texts: (await em.find(AssistantMessageRow, { threadId: id })).map((m) => m.text),
    }));
    expect(left.texts).toEqual(["Plan Saturday"]);
    // The title drawn from the purged first question goes with it.
    expect(left.thread?.title).toBe("Plan Saturday");
  });

  it("C9: a turn that read a child without AI consent is deleted before it is re-sent, shown or listed", async () => {
    const R = await academy("asstc9");
    await threadsOn(R.tenantId);
    const store = threadStore(R.owner as Caller);
    const first = await beginThreadTurn(store, {
      t: "ask",
      locale: "en",
      parsed: { question: "How did Sami do this month?", history: [] },
      special: () => false,
    });
    await store.append(
      first.threadId,
      answerMessage({ status: "done", text: "Sami came to 9 of 10 sessions." }),
    );
    // The turn read Sami's record; no AI "yes" is recorded for him (no decision = no).
    await store.tagTurn(first.threadId, first.questionId!, [newPublicId("athlete")]);
    const next = await beginThreadTurn(store, {
      t: "ask",
      threadId: first.threadId,
      locale: "en",
      parsed: { question: "What is on Saturday?", history: [] },
      special: () => false,
    });
    // Nothing of Sami's turn goes back to the model.
    expect(next.history).toEqual([]);
    await store.append(first.threadId, answerMessage({ status: "done", text: "A friendly." }));
    const shown = await assistant.assistantThread({ id: first.threadId }, { authData: R.owner });
    expect(shown.messages.map((m) => m.text)).toEqual(["What is on Saturday?", "A friendly."]);
    // The title drawn from the deleted question goes with it (no question was left then).
    expect(shown.thread.title).toBe(NEW_CHAT.en);
    const listed = await assistant.assistantThreads({}, { authData: R.owner });
    expect(listed.threads.map((x) => x.title)).toEqual([NEW_CHAT.en]);
    // Deleted, not hidden.
    const left = await withTenant(await getOrm(), { tenantID: R.tenantId }, (em) =>
      em.find(AssistantMessageRow, { threadId: first.threadId }),
    );
    expect(left.map((m) => m.text).join(" ")).not.toContain("Sami");
  });

  it("a member's account erased: their threads and messages go in every academy; others stay", async () => {
    const E = await academy("asstthe");
    await threadsOn(E.tenantId);
    await conversation(E.coach, "Draft a team update");
    await conversation(E.owner, "Draft a welcome message");
    const orm = await getOrm();
    const mine = (userId: string) =>
      withTenant(orm, { tenantID: E.tenantId }, async (em) => ({
        threads: await em.count(AssistantThreadRow, { userId }),
        messages: await em.count(AssistantMessageRow, { userId }),
      }));
    expect(await mine(E.coach.userID)).toEqual({ threads: 1, messages: 2 });
    const r = await onAccountErased({ version: 1, userId: E.coach.userID });
    expect(r.threads).toBe(1);
    expect(await mine(E.coach.userID)).toEqual({ threads: 0, messages: 0 });
    expect(await mine(E.owner.userID)).toEqual({ threads: 1, messages: 2 });
    expect((await onAccountErased({ version: 1, userId: E.coach.userID })).threads).toBe(0);
  });
});

describe("scheduled workflow opt-ins and runs: isolation (ai.workflows.*)", () => {
  const operator: AuthData = {
    ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
    secondFactor: "totp",
  };
  const briefOn = (tenantId: string) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId,
        key: "ai.workflows.coachBrief",
        value: true,
        reason: "test",
      },
      { authData: operator },
    );
  const setBrief = (who: AuthData, optedIn: boolean) =>
    assistant.setAssistantWorkflow(
      { idempotencyKey: idem(), kind: "coach_brief", optedIn },
      { authData: who },
    );
  const brief = async (who: AuthData) =>
    (await assistant.assistantWorkflows({ authData: who })).workflows.find(
      (x) => x.kind === "coach_brief",
    );
  /** A run row written as the runner writes it (the runner has no endpoint that lists runs). */
  async function run(tenantId: string, subjectId: string): Promise<string> {
    return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const now = new Date();
      const row = em.create(AssistantWorkflowRunRow, {
        id: newPublicId("aiWorkflowRun"),
        tenantId,
        kind: "coach_brief",
        subjectId,
        periodKey: `iso-${newPublicId("aiWorkflowRun").slice(-6)}`,
        status: "skipped",
        reason: "not_member",
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
      return row.id;
    });
  }
  const optInsOf = async (tenantId: string, userId: string) =>
    withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.count(AssistantWorkflowOptInRow, { userId }),
    );

  beforeAll(async () => {
    await briefOn(A.tenantId);
    await briefOn(B.tenantId);
  });
  // The runner visits every academy: leave no opt-in or flag behind for workflows.test.ts.
  afterAll(async () => {
    for (const t of [A, B]) {
      await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
        em.nativeDelete(AssistantWorkflowOptInRow, {}),
      );
      await config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: t.tenantId,
          key: "ai.workflows.coachBrief",
          value: null,
          reason: "test",
        },
        { authData: operator },
      );
    }
  });

  it("another academy cannot list or delete A's opt-in (same person, other tenant)", async () => {
    expect(await setBrief(A.coach, true)).toMatchObject({ optedIn: true });
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.coach.userID,
      grants: [grant("coach", B.rootPath)],
    });
    expect(await brief(other)).toMatchObject({ optedIn: false });
    // Opting out from B touches B's rows only.
    expect(await setBrief(other, false)).toMatchObject({ optedIn: false });
    expect(await optInsOf(A.tenantId, A.coach.userID)).toBe(1);
    expect(await brief(A.coach)).toMatchObject({ optedIn: true });
    // Nor another member of A.
    expect(await brief(A.owner)).toMatchObject({ optedIn: false });
  });

  it("another academy cannot read or delete A's run rows", async () => {
    const id = await run(A.tenantId, A.coach.userID);
    const orm = await getOrm();
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, async (em) => ({
      seen: await em.count(AssistantWorkflowRunRow, { id }),
      deleted: await em.nativeDelete(AssistantWorkflowRunRow, { id }),
    }));
    expect(fromB).toEqual({ seen: 0, deleted: 0 });
    const inA = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.count(AssistantWorkflowRunRow, { id }),
    );
    expect(inA).toBe(1);
  });

  it("RLS fails closed: without the tenant set, no opt-in or run rows", async () => {
    await setBrief(A.coach, true);
    await run(A.tenantId, A.coach.userID);
    const orm = await getOrm();
    for (const table of ["assistant_workflow_optins", "assistant_workflow_runs"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
      expect(rows[0]!.n).toBe("0");
    }
    const inA = await withTenant(orm, { tenantID: A.tenantId }, async (em) => ({
      optIns: await em.count(AssistantWorkflowOptInRow, {}),
      runs: await em.count(AssistantWorkflowRunRow, {}),
    }));
    expect(inA.optIns).toBeGreaterThan(0);
    expect(inA.runs).toBeGreaterThan(0);
  });
});

describe("outside assistant consents: isolation (ai.connectors.consent)", () => {
  const operator: AuthData = {
    ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
    secondFactor: "totp",
  };
  const consentFlag = (tenantId: string, value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId,
        key: "ai.connectors.consent",
        value,
        reason: "test",
      },
      { authData: operator },
    );
  const guardianIn = (t: typeof A, userID: string) =>
    authAs({ tenantID: t.tenantId, userID, grants: [grant("guardian", t.rootPath)] });
  /** A live grant written as createConnectorGrant writes it. */
  async function seedGrant(tenantId: string, userId: string): Promise<string> {
    return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const now = new Date();
      const row = em.create(AssistantConnectorGrantRow, {
        id: newPublicId("aiConnectorGrant"),
        tenantId,
        userId,
        clientId: "claude",
        clientName: "Claude",
        scopes: ["billing.read"],
        tokenHash: hashConnectorToken(`acn_${newPublicId("aiConnectorGrant")}`),
        createdAt: now,
        expiresAt: new Date(now.getTime() + 90 * 86_400_000),
        lastUsedAt: null,
        revokedAt: null,
      });
      await em.flush();
      return row.id;
    });
  }
  let userId: string;
  let grantId: string;

  beforeAll(async () => {
    await consentFlag(A.tenantId, true);
    await consentFlag(B.tenantId, true);
    userId = newPublicId("user");
    grantId = await seedGrant(A.tenantId, userId);
  });
  afterAll(async () => {
    await consentFlag(A.tenantId, null);
    await consentFlag(B.tenantId, null);
  });

  it("the owner of the grant lists it; another academy (same person) cannot list or revoke it", async () => {
    const mine = await assistant.connectorGrants({ authData: guardianIn(A, userId) });
    expect(mine.grants.map((g) => g.id)).toEqual([grantId]);
    const fromB = guardianIn(B, userId);
    expect((await assistant.connectorGrants({ authData: fromB })).grants).toEqual([]);
    await expect(
      assistant.revokeConnectorGrant({ id: grantId }, { authData: fromB }),
    ).rejects.toMatchObject({ code: "not_found" });
    const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOneOrFail(AssistantConnectorGrantRow, { id: grantId }),
    );
    expect(row.revokedAt).toBeNull();
  });

  it("another member of the same academy gets not_found and an empty list", async () => {
    const other = guardianIn(A, newPublicId("user"));
    expect((await assistant.connectorGrants({ authData: other })).grants).toEqual([]);
    await expect(
      assistant.revokeConnectorGrant({ id: grantId }, { authData: other }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("RLS fails closed: without the tenant set, no grant rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_connector_grants");
    expect(rows[0]!.n).toBe("0");
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, async (em) => ({
      seen: await em.count(AssistantConnectorGrantRow, { id: grantId }),
      deleted: await em.nativeDelete(AssistantConnectorGrantRow, { id: grantId }),
    }));
    expect(fromB).toEqual({ seen: 0, deleted: 0 });
  });
});
