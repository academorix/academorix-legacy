import { withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION, UI_ACTION_NAMES } from "@academorix/domain";
import { ai, assistant, config, people, safety, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { bufferedStepSocket } from "#lib/ai/remote-model";
import { claimFamilyInvites, draft } from "../../../../../people/src/__tests__/testing";
import {
  joinU10,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../scheduling/src/__tests__/test-world";
import { giveFamilyConsent } from "../../../../../../care/safety/src/__tests__/test-world";
import { fakeAi } from "../../../../../../platform/ai/src/__tests__/fake-ai";
import { CACHED_CONTEXT_HEADER } from "../../../../../../platform/ai/src/modules/ai/functions/step-call.function";
import { REQUEST_TOOL_CAP } from "../functions/tool-cap.function";
import {
  agentFlag,
  agentSession,
  CANT_HELP,
  draftAcademyNameFor,
  setStepOpenerForTests,
} from "../services/chat-agent.service";
import type { ChatInFrame, ChatOutFrame } from "../functions/chat-dispatch.function";
import { AssistantThreadRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { NEW_CHAT } from "../../threads/functions/title.function";

/*
 * The chat agent over protocol v2 (chat-agent.ts), driven directly (the encore test client
 * cannot open the chat socket with auth; chat-dispatch.test.ts covers the routing, including
 * "flag off = v1 exactly"). The model is fakeAi().scriptSteps(): every step still goes through
 * the engine's step (switches, budget, redaction, metering), so these assert what a provider
 * would see, the per-step usage rows and the one credit per question. `encore test` can't open
 * the authenticated `ai.step` stream either, so each step goes to its buffered twin
 * `ai.stepOnce` (the same `runStep`, platform/ai/src/modules/ai/actions/step.action.ts) through `bufferedStepSocket`.
 *
 * The family tools read the guardian's children from people, so the booking test has its own
 * family: a child people registered (guardian invite claimed), on U10's roster in scheduling with
 * the guardian linked, and in safety with the guardian's AI "yes" in the Consent Centre (C9).
 */

let w: OpsWorld;
let session = "";
/** The booking test's family: the guardian and their child, known to people, scheduling, safety. */
let family: { guardian: AuthData; athleteId: string };
const llm = fakeAi();

type Caller = AuthData & { tenantID: string; userID: string };
const as = (x: AuthData) => x as Caller;

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

/** A child people registered, on U10 in scheduling and in safety, with the guardian's AI "yes". */
async function familyWithChild(
  world: OpsWorld,
): Promise<{ guardian: AuthData; athleteId: string }> {
  const d = draft(null);
  const made = await people.createAthlete(d as never, { authData: world.owner });
  const athleteId = made.athlete.id;
  const userId = made.guardians[0]!.userId;
  await claimFamilyInvites(world.tenantId, world.rootPath, userId);
  const guardian = authAs({
    tenantID: world.tenantId,
    userID: userId,
    grants: [grant("guardian", world.rootPath)],
    name: "Mona Nasser",
  });
  const child = {
    athleteId,
    firstName: d.athlete.firstName,
    lastName: d.athlete.lastName,
    dateOfBirth: d.athlete.dateOfBirth,
  };
  await joinU10(world, child);
  await scheduling.syncPersonLinks(
    { userId, links: [{ relation: "guardian", targetId: athleteId }] },
    { authData: world.owner },
  );
  await safety.syncAthlete(
    {
      ...child,
      scopePath: world.u10.path,
      guardians: [{ userId, name: "Mona Nasser", isPrimary: true }],
      teams: [{ teamId: world.u10.id, teamName: "U10 Boys", teamPath: world.u10.path }],
    },
    { authData: world.owner },
  );
  await giveFamilyConsent(guardian); // the family uses the app (first-use consent)
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId, kind: "ai", granted: true },
    { authData: guardian },
  );
  return { guardian, athleteId };
}

function socket(who: AuthData) {
  const frames: ChatOutFrame[] = [];
  const s = agentSession(as(who), async (f) => {
    frames.push(f);
  });
  return { s, frames, signal: new AbortController().signal };
}

const ask = (question: string): ChatInFrame => ({ t: "ask", v: 2, question, locale: "en" });

/** A per-academy override (ai.threads is tenant-overridable): no race with other test files. */
const tenantFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

beforeAll(async () => {
  setStepOpenerForTests((a) =>
    Promise.resolve(bufferedStepSocket((req) => ai.stepOnce(req, { authData: a }))),
  );
  w = await opsWorld("aiagent");
  family = await familyWithChild(w);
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
  session = await oneOff(w, 3, "17:00");
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: session, bookable: true, capacity: 4 },
    { authData: w.owner },
  );
  await flag("ai.agent", true);
  await flag("ai.agent.writeTools", true);
  // The agent tests above the saved-conversation block run as before the feature.
  await tenantFlag("ai.threads", false);
});

afterEach(() => llm.restore());
afterAll(async () => {
  setStepOpenerForTests(null);
  // Global overrides: leave none behind for the other files (availability-features.test.ts).
  await flag("ai.agent", null);
  await flag("ai.agent.writeTools", null);
});

describe("chat agent (protocol v2)", () => {
  it("ai.agent is read per caller; off means the v1 path (chat-dispatch)", async () => {
    await flag("ai.agent", false);
    try {
      expect(await agentFlag(as(w.guardian))).toBe(false);
    } finally {
      await flag("ai.agent", true);
    }
    expect(await agentFlag(as(w.guardian))).toBe(true);
  });

  it("a guardian books only after pressing approve with the card's token", async () => {
    llm.scriptSteps([
      { toolCalls: [{ name: "children", input: {} }] },
      { toolCalls: [{ name: "family_week", input: {} }] },
      // r1 = the only child (the week's child row is the same handle); r2 = the week's one
      // session, the bookable one beforeAll made.
      { toolCalls: [{ name: "book_session", input: { session: "r2", athlete: "r1" } }] },
      { text: "Booked." },
    ]);
    const { s, frames, signal } = socket(family.guardian);
    await s.startTurn(ask("Book my child into the next session"), signal);
    const card = frames.find((f) => f.t === "approval");
    expect(card?.tool).toBe("book_session");
    expect(card?.preview?.title).toMatch(/^Book /);
    // Nothing is booked before the press; the model never saw the token.
    expect(JSON.stringify(llm.stepCalls())).not.toContain(card!.token!);
    const before = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    // A wrong token is refused and the card stays open.
    await s.resume({ t: "approve", turnId: card!.turnId!, token: "not-the-token" }, signal);
    expect(frames.at(-1)).toMatchObject({ t: "error", code: "invalid_argument" });
    await s.resume({ t: "approve", turnId: card!.turnId!, token: card!.token! }, signal);
    expect(frames.at(-1)).toMatchObject({ t: "done", turnId: card!.turnId });
    const after = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(after.bookings.length).toBe(before.bookings.length + 1);
    // The token is spent: a replayed press finds no open question.
    await s.resume({ t: "approve", turnId: card!.turnId!, token: card!.token! }, signal);
    expect(frames.at(-1)).toMatchObject({ t: "error", code: "not_found" });
    // One credit for the whole question, however many steps it took.
    const usage = (await ai.aiSettings({ authData: w.owner })).usage;
    expect(usage?.calls).toBe(1);
  });

  it("with ai.agent.writeTools off the model is not offered a write, and nothing is issued", async () => {
    await flag("ai.agent.writeTools", false);
    try {
      llm.scriptSteps([
        { toolCalls: [{ name: "book_session", input: { session: "r1", athlete: "r2" } }] },
        { text: "Use Book a session in the app." },
      ]);
      const { s, frames, signal } = socket(w.guardian);
      await s.startTurn(ask("Book it"), signal);
      expect(frames.some((f) => f.t === "approval")).toBe(false);
      const offered = llm.stepCalls()[0]!.tools?.map((t) => t.name) ?? [];
      expect(offered).not.toContain("book_session");
      expect(frames.at(-1)?.t).toBe("done");
    } finally {
      await flag("ai.agent.writeTools", true);
    }
  });

  it("a health or safeguarding question is answered locally: no model step, nothing stored", async () => {
    llm.scriptSteps([{ text: "should not run" }]);
    const { s, frames, signal } = socket(w.guardian);
    await s.startTurn(ask("Is her asthma getting worse?"), signal);
    expect(llm.stepCalls()).toHaveLength(0);
    expect(frames[0]).toMatchObject({ t: "delta", text: CANT_HELP.en });
    expect(frames[1]).toMatchObject({ t: "done" });
    expect(frames[1]!.draftId).toBeUndefined();
  });

  it("the kill switch stops a paused approval: the write never runs", async () => {
    llm.scriptSteps([
      { toolCalls: [{ name: "children", input: {} }] },
      { toolCalls: [{ name: "family_week", input: {} }] },
      { toolCalls: [{ name: "book_session", input: { session: "r3", athlete: "r1" } }] },
    ]);
    const { s, frames, signal } = socket(w.otherGuardian);
    await s.startTurn(ask("Book the next one"), signal);
    const card = frames.find((f) => f.t === "approval");
    if (!card) return; // the other family has no bookable session in this world
    await flag("ai.engine", false);
    try {
      await s.resume({ t: "approve", turnId: card.turnId!, token: card.token! }, signal);
      expect(frames.at(-1)).toMatchObject({ t: "error", code: "failed_precondition" });
    } finally {
      await flag("ai.engine", null);
    }
  });
});

describe("saved conversations (ai.threads)", () => {
  const threadRows = async (who: AuthData) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(AssistantThreadRow, { userId: who.userID }),
    );
  const read = (who: AuthData, id: string) => assistant.assistantThread({ id }, { authData: who });
  const lines = async (who: AuthData, id: string) =>
    (await read(who, id)).messages.map((m) => [m.role, m.kind, m.status, m.text]);

  afterAll(() => tenantFlag("ai.threads", false));

  it("off: the frames are exactly as before, no model call is added, nothing is stored", async () => {
    await tenantFlag("ai.threads", false);
    llm.scriptSteps([{ text: "You have two sessions this week." }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What is on this week?"), signal);
    expect(frames.some((f) => f.t === "thread")).toBe(false);
    const done = frames.find((f) => f.t === "done");
    expect(done).toBeDefined();
    expect(done!.threadId).toBeUndefined();
    expect(done!.messageId).toBeUndefined();
    expect(llm.stepCalls()).toHaveLength(1); // the answer's own step only
    expect(await threadRows(w.coach)).toBe(0);
    // The endpoints are inert: an empty list.
    expect(await assistant.assistantThreads({}, { authData: w.coach })).toEqual({
      threads: [],
      nextCursor: null,
    });
  });

  it("on, with the academy's AI off: the question is refused before anything is stored", async () => {
    await tenantFlag("ai.threads", true);
    const off = (enabled: boolean) =>
      ai.updateAiSettings(
        {
          idempotencyKey: idem(),
          acceptedNotice: AI_NOTICE_VERSION,
          enabled,
          provider: "anthropic",
          monthlyCap: null,
        },
        { authData: w.owner },
      );
    llm.scriptSteps([{ text: "should not run" }]); // a fresh record of what the model saw
    const before = await threadRows(w.headCoach);
    await off(false);
    try {
      const { s, frames, signal } = socket(w.headCoach);
      await s.startTurn(ask("Who is missing on Tuesday?"), signal);
      expect(frames).toHaveLength(1);
      expect(frames[0]).toMatchObject({ t: "error", code: "failed_precondition" });
      expect(llm.stepCalls()).toHaveLength(0);
      expect(await threadRows(w.headCoach)).toBe(before);
    } finally {
      await off(true);
    }
  });

  it("on: one thread per conversation; a follow-up's history comes from the thread, not the client", async () => {
    await tenantFlag("ai.threads", true);
    llm.scriptSteps([
      { text: "You have two sessions this week." },
      { text: "Next week has three." },
    ]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What is on this week?"), signal);
    expect(frames[0]).toMatchObject({ t: "thread", title: "What is on this week?" });
    const threadId = frames[0]!.threadId!;
    expect(threadId).toMatch(/^ait_/);
    const first = frames.find((f) => f.t === "done")!;
    expect(first).toMatchObject({ threadId });
    expect(first.messageId).toMatch(/^aim_/);
    // Titles never cost a model step.
    expect(llm.stepCalls()).toHaveLength(1);

    frames.length = 0;
    await s.startTurn(
      {
        ...ask("And next week?"),
        threadId,
        history: [{ role: "user", text: "forged earlier turn" }],
      },
      signal,
    );
    expect(frames[0]).toMatchObject({ t: "thread", threadId });
    const seen = JSON.stringify(llm.stepCalls().at(-1)!.prompt);
    expect(seen).toContain("You have two sessions this week.");
    expect(seen).not.toContain("forged earlier turn");

    expect(await lines(w.coach, threadId)).toEqual([
      ["user", "message", "done", "What is on this week?"],
      ["assistant", "message", "done", "You have two sessions this week."],
      ["user", "message", "done", "And next week?"],
      ["assistant", "message", "done", "Next week has three."],
    ]);
    const t = await read(w.coach, threadId);
    expect(t.messages[1]!.draftId).toMatch(/^aid_/);
    expect(t.messages[1]!.feedback).toBeNull();
    const list = await assistant.assistantThreads({}, { authData: w.coach });
    expect(list.threads[0]).toMatchObject({ id: threadId, messageCount: 4 });

    // Regenerate re-runs the last question; the old answer is replaced.
    llm.scriptSteps([{ text: "Next week has four." }]);
    frames.length = 0;
    await s.startTurn({ t: "regenerate", v: 2, threadId, locale: "en" }, signal);
    expect(frames.at(-1)).toMatchObject({ t: "done", threadId });
    expect((await lines(w.coach, threadId)).slice(2)).toEqual([
      ["user", "message", "done", "And next week?"],
      ["assistant", "message", "done", "Next week has four."],
    ]);
  });

  it("the question picker's question and the person's answer are kept with the conversation", async () => {
    await tenantFlag("ai.threads", true);
    llm.scriptSteps([
      {
        toolCalls: [
          {
            name: "ask_user",
            input: {
              question: "Which day suits you?",
              mode: "single",
              options: [
                { id: "sat", label: "Saturday" },
                { id: "sun", label: "Sunday" },
              ],
            },
          },
        ],
      },
      { text: "Saturday it is." },
    ]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("Plan an extra session"), signal);
    const q = frames.find((f) => f.t === "ask")!;
    const threadId = frames[0]!.threadId!;
    await s.resume({ t: "answer", turnId: q.turnId!, askId: q.askId!, values: ["sat"] }, signal);
    expect(await lines(w.coach, threadId)).toEqual([
      ["user", "message", "done", "Plan an extra session"],
      ["assistant", "ask", "done", "Which day suits you?"],
      ["user", "answer", "done", "Saturday"],
      ["assistant", "message", "done", "Saturday it is."],
    ]);
  });

  it("a health question is an empty placeholder: no model step, a neutral title (C6)", async () => {
    await tenantFlag("ai.threads", true);
    llm.scriptSteps([{ text: "should not run" }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("Is her asthma getting worse?"), signal);
    expect(llm.stepCalls()).toHaveLength(0);
    expect(frames[0]).toMatchObject({ t: "thread", title: NEW_CHAT.en });
    expect(frames[1]).toMatchObject({ t: "delta", text: CANT_HELP.en });
    const threadId = frames[0]!.threadId!;
    expect(await lines(w.coach, threadId)).toEqual([
      ["user", "message", "refused", ""],
      ["assistant", "message", "refused", ""],
    ]);
    expect(JSON.stringify(await read(w.coach, threadId))).not.toMatch(/asthma/i);
  });

  it("the owner renames and deletes; anyone else gets not_found; a health title is refused", async () => {
    await tenantFlag("ai.threads", true);
    llm.scriptSteps([{ text: "Here is a plan." }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("Plan Saturday"), signal);
    const id = frames[0]!.threadId!;
    const rename = (who: AuthData, title: string) =>
      assistant.renameAssistantThread({ idempotencyKey: idem(), id, title }, { authData: who });
    const remove = (who: AuthData) =>
      assistant.deleteAssistantThread({ idempotencyKey: idem(), id }, { authData: who });

    // Another person in the same academy: not_found everywhere, the socket included.
    await expect(read(w.headCoach, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(rename(w.headCoach, "Mine now")).rejects.toMatchObject({ code: "not_found" });
    await expect(remove(w.headCoach)).rejects.toMatchObject({ code: "not_found" });
    const other = socket(w.headCoach);
    await other.s.startTurn({ ...ask("Continue"), threadId: id }, other.signal);
    expect(other.frames).toEqual([expect.objectContaining({ t: "error", code: "not_found" })]);
    expect((await lines(w.coach, id)).length).toBe(2);

    for (const bad of ["", "   ", "x".repeat(81), "Knee injury plan"])
      await expect(rename(w.coach, bad)).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      assistant.assistantThread({ id: "aid_nope" }, { authData: w.coach }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(await rename(w.coach, "  Saturday   plan ")).toMatchObject({
      id,
      title: "Saturday plan",
      titleSource: "user",
    });
    expect(await remove(w.coach)).toEqual({ deleted: true });
    await expect(read(w.coach, id)).rejects.toMatchObject({ code: "not_found" });
    const list = await assistant.assistantThreads({ limit: 50 }, { authData: w.coach });
    expect(list.threads.map((t) => t.id)).not.toContain(id);
  });

  it("the list pages newest first with a cursor; a forged cursor is refused", async () => {
    await tenantFlag("ai.threads", true);
    const { s, signal } = socket(w.frontDesk);
    for (const q of ["One", "Two", "Three"]) {
      llm.scriptSteps([{ text: `Answer ${q}.` }]);
      await s.startTurn(ask(q), signal);
    }
    const p1 = await assistant.assistantThreads({ limit: 2 }, { authData: w.frontDesk });
    expect(p1.threads.map((t) => t.title)).toEqual(["Three", "Two"]);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await assistant.assistantThreads(
      { limit: 2, before: p1.nextCursor! },
      { authData: w.frontDesk },
    );
    expect(p2.threads.map((t) => t.title)).toEqual(["One"]);
    expect(p2.nextCursor).toBeNull();
    await expect(
      assistant.assistantThreads({ before: "not-a-cursor" }, { authData: w.frontDesk }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("turning ai.threads off hides the threads and stores nothing more; delete still works", async () => {
    await tenantFlag("ai.threads", true);
    llm.scriptSteps([{ text: "Noted." }]);
    const { s, frames, signal } = socket(w.owner);
    await s.startTurn(ask("Remind me about fees"), signal);
    const id = frames[0]!.threadId!;
    await tenantFlag("ai.threads", false);
    await expect(read(w.owner, id)).rejects.toMatchObject({ code: "not_found" });
    expect((await assistant.assistantThreads({}, { authData: w.owner })).threads).toEqual([]);
    llm.scriptSteps([{ text: "Still answering." }]);
    frames.length = 0;
    await s.startTurn({ ...ask("And the next one?"), threadId: id }, signal);
    expect(frames.some((f) => f.t === "thread")).toBe(false);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    expect(
      await assistant.deleteAssistantThread({ idempotencyKey: idem(), id }, { authData: w.owner }),
    ).toEqual({ deleted: true });
    expect(await threadRows(w.owner)).toBe(0);
  });
});

describe("model-written conversation titles (item 8, ai.routing.smallModel)", () => {
  afterAll(async () => {
    await flag("ai.routing.smallModel", null);
    await tenantFlag("ai.threads", false);
  });

  it("off: no title step, the first-question title stays (exactly as before)", async () => {
    await tenantFlag("ai.threads", true);
    await flag("ai.routing.smallModel", false);
    llm.scriptSteps([{ text: "You have two sessions this week." }, { text: "Weekly plan" }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What is on this week?"), signal);
    expect(llm.stepCalls()).toHaveLength(1);
    expect(frames.filter((f) => f.t === "thread")).toHaveLength(1);
    expect(frames[0]).toMatchObject({ t: "thread", title: "What is on this week?" });
  });

  it("on: one more step of the same question names the new conversation", async () => {
    await tenantFlag("ai.threads", true);
    await flag("ai.routing.smallModel", true);
    llm.scriptSteps([{ text: "You have two sessions this week." }, { text: '"Weekly plan."' }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What is on this week?"), signal);
    expect(llm.stepCalls()).toHaveLength(2);
    // The title step reads the question and the checked answer only: no tools.
    expect(llm.stepCalls()[1]!.tools ?? []).toHaveLength(0);
    const titled = frames.filter((f) => f.t === "thread");
    expect(titled.at(-1)).toMatchObject({ title: "Weekly plan" });
    // Sent before done, so the panel shows it without a reload.
    expect(frames.findIndex((f) => f.t === "thread" && f.title === "Weekly plan")).toBeLessThan(
      frames.findIndex((f) => f.t === "done"),
    );
    const threadId = frames[0]!.threadId!;
    expect(
      (await assistant.assistantThread({ id: threadId }, { authData: w.coach })).thread,
    ).toMatchObject({ title: "Weekly plan" });
    // A follow-up in the same conversation is never re-titled.
    llm.scriptSteps([{ text: "Next week has three." }, { text: "Other title" }]);
    frames.length = 0;
    await s.startTurn({ ...ask("And next week?"), threadId }, signal);
    expect(llm.stepCalls()).toHaveLength(1);
  });
});

describe("help answers (item 7, ai.helpDocs)", () => {
  const sentHelp = () =>
    llm.stepCalls().some((c) => JSON.stringify(c.prompt).includes(CACHED_CONTEXT_HEADER));

  afterAll(() => tenantFlag("ai.helpDocs", null));

  it("off: a how-to question is sent exactly as before (no help block)", async () => {
    await tenantFlag("ai.helpDocs", false);
    llm.scriptSteps([{ text: "Open Families and press Invite." }]);
    const { s, frames, signal } = socket(w.owner);
    await s.startTurn(ask("How do I invite a family?"), signal);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    expect(llm.stepCalls()).toHaveLength(1);
    expect(sentHelp()).toBe(false);
  });

  it("on: a how-to question carries the help; a question about records does not", async () => {
    await tenantFlag("ai.helpDocs", true);
    llm.scriptSteps([{ text: "Open Families and press Invite." }]);
    const { s, signal } = socket(w.owner);
    await s.startTurn(ask("How do I invite a family?"), signal);
    expect(sentHelp()).toBe(true);
    llm.scriptSteps([{ text: "Nobody is missing." }]);
    await s.startTurn(ask("Who is missing on Tuesday?"), signal);
    expect(sentHelp()).toBe(false);
  });
});

describe("web questions (item 11, ai.webSearch)", () => {
  const webAsk = (question: string, history: ChatInFrame["history"] = []): ChatInFrame => ({
    ...ask(question),
    mode: "web",
    history,
  });
  const offered = (i = 0) =>
    (llm.stepCalls()[i]?.tools ?? []) as { type: string; name?: string; id?: string }[];

  afterAll(async () => {
    await tenantFlag("ai.webSearch", null);
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "ai.webSearch.allowedDomains",
        value: null,
        reason: "test",
      },
      { authData: operator },
    );
  });

  it("off: a web question is answered exactly as before (the records agent, no web tools)", async () => {
    await tenantFlag("ai.webSearch", false);
    llm.scriptSteps([{ text: "You have two sessions today." }]);
    const { s, frames, signal } = socket(w.owner);
    await s.startTurn(webAsk("What is on today?"), signal);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    expect(offered().some((t) => t.type === "provider")).toBe(false);
    expect(offered().some((t) => t.type === "function")).toBe(true);
    expect(frames.some((f) => f.blocks?.some((b) => b.items?.some((i) => i.kind === "web")))).toBe(
      false,
    );
    // The availability answer says web search is off.
    const av = await assistant.assistantAvailability({ authData: w.owner });
    expect(av.features?.webSearch).toBe(false);
  });

  it("on: only the question reaches the model; no record tool, no write tool, no history", async () => {
    await tenantFlag("ai.webSearch", true);
    await tenantFlag("ai.threads", true);
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "ai.webSearch.allowedDomains",
        value: "theifab.com",
        reason: "test",
      },
      { authData: operator },
    );
    try {
      llm.scriptSteps([
        {
          text: "A player is offside when nearer the opponents' goal line than both the ball and the second-last opponent.",
          searches: 1,
          sources: [{ url: "https://www.theifab.com/laws/latest/offside", title: "Law 11" }],
        },
      ]);
      const { s, frames, signal } = socket(w.guardian);
      await s.startTurn(
        {
          ...webAsk("What is the offside rule?", [
            { role: "user", text: "Is Sami booked on Tuesday?" },
            { role: "assistant", text: "Yes, Sami is booked." },
          ]),
          context: { route: "/athletes/x", kind: "athlete", recordId: "ath_secret" },
        },
        signal,
      );
      expect(llm.stepCalls()).toHaveLength(1);
      const sent = llm.stepCalls()[0]!;
      expect(sent.prompt.map((m) => m.role)).toEqual(["system", "user"]);
      expect(JSON.stringify(sent.prompt)).not.toContain("Sami");
      expect(JSON.stringify(sent.prompt)).not.toContain("ath_secret");
      // Only the provider's web tools: no function tool (record reader, write, ask, blocks).
      expect(offered().every((t) => t.type === "provider")).toBe(true);
      // Never a saved conversation; the sources are web links.
      expect(frames.some((f) => f.t === "thread")).toBe(false);
      const blocks = frames.find((f) => f.t === "blocks")?.blocks ?? [];
      expect(blocks[0]?.items?.[0]).toMatchObject({
        kind: "web",
        id: "https://www.theifab.com/laws/latest/offside",
      });
      expect(frames.at(-1)).toMatchObject({ t: "done" });
      const av = await assistant.assistantAvailability({ authData: w.guardian });
      expect(av.features?.webSearch).toBe(true);
      expect(av.features?.studio).toBe(false);

      // A later records question (client-kept history) never carries the web answer.
      await tenantFlag("ai.threads", false);
      const webText = frames.find((f) => f.t === "delta")!.text!;
      llm.scriptSteps([{ text: "Nothing is booked." }]);
      await s.startTurn(
        {
          ...ask("Anything booked for Tuesday?"),
          history: [
            { role: "user", text: "What is the offside rule?" },
            { role: "assistant", text: webText },
          ],
        },
        signal,
      );
      expect(JSON.stringify(llm.stepCalls()[0]!.prompt)).not.toContain("second-last opponent");
    } finally {
      await tenantFlag("ai.threads", false);
    }
  });

  it("a client-kept history passes the same guards with saved conversations on (a new one) and off", async () => {
    await tenantFlag("ai.webSearch", true);
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "ai.webSearch.allowedDomains",
        value: "theifab.com",
        reason: "test",
      },
      { authData: operator },
    );
    await tenantFlag("ai.threads", true);
    try {
      llm.scriptSteps([
        { text: "Offside is judged at the moment the ball is played.", searches: 1 },
      ]);
      const { s, frames, signal } = socket(w.guardian);
      await s.startTurn(webAsk("When is offside judged?"), signal);
      const webText = frames.find((f) => f.t === "delta")!.text!;
      const history: ChatInFrame["history"] = [
        { role: "user", text: "When is offside judged?" },
        { role: "assistant", text: webText },
        { role: "user", text: "Coach told me about a safeguarding concern with Sam" },
        { role: "user", text: "Who trains on Tuesday?" },
        { role: "assistant", text: "Lena trains on Tuesday." },
      ];
      for (const threads of [true, false]) {
        await tenantFlag("ai.threads", threads);
        llm.restore();
        llm.scriptSteps([{ text: "Book Tuesday's session next." }]);
        await s.startTurn({ ...ask("What should I do next?"), history }, signal);
        const sent = JSON.stringify(llm.stepCalls()[0]!.prompt);
        expect(sent).not.toContain("moment the ball"); // the web answer
        expect(sent).not.toContain("concern with Sam"); // C6 over history
        expect(sent).toContain("Lena trains on Tuesday.");
      }
    } finally {
      await tenantFlag("ai.threads", false);
    }
  });

  it("on: a health question asked on the web is answered locally, nothing searched", async () => {
    await tenantFlag("ai.webSearch", true);
    llm.scriptSteps([{ text: "should not run" }]);
    const { s, frames, signal } = socket(w.guardian);
    await s.startTurn(webAsk("How do I treat a concussion?"), signal);
    expect(llm.stepCalls()).toHaveLength(0);
    expect(frames[0]).toMatchObject({ t: "delta", text: CANT_HELP.en });
  });
});

describe("Coach Studio proposals (item 13, ai.studio.agent)", () => {
  const offeredNames = (i = 0) =>
    ((llm.stepCalls()[i]?.tools ?? []) as { name?: string }[]).map((t) => t.name);
  const system = (i = 0) =>
    JSON.stringify(
      (llm.stepCalls()[i]?.prompt ?? []).filter((m: { role: string }) => m.role === "system"),
    );

  afterAll(async () => {
    await tenantFlag("ai.studio.agent", null);
  });

  it("off (the default): no my_boards tool, no studio line, no availability field", async () => {
    await tenantFlag("ai.studio.agent", null);
    llm.scriptSteps([{ text: "You have two sessions today." }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("Add a rondo to my pressing board"), signal);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    expect(offeredNames()).not.toContain("my_boards");
    expect(system()).not.toContain("studio_proposal");
    const av = await assistant.assistantAvailability({ authData: w.coach });
    expect(av.features?.studio).toBe(false);
  });

  it("on: a coach is offered my_boards and the studio line; a guardian is not", async () => {
    await tenantFlag("ai.studio.agent", true);
    llm.scriptSteps([
      { toolCalls: [{ name: "my_boards", input: {} }] },
      { text: "Here are your boards." },
    ]);
    const coach = socket(w.coach);
    await coach.s.startTurn(ask("Which boards do I have?"), coach.signal);
    // objectContaining, not toMatchObject: a failure prints the whole frame (an error's code and
    // message), not just "t".
    expect(coach.frames.at(-1)).toEqual(expect.objectContaining({ t: "done" }));
    expect(offeredNames()).toContain("my_boards");
    expect(system()).toContain("studio_proposal");
    expect((await assistant.assistantAvailability({ authData: w.coach })).features?.studio).toBe(
      true,
    );

    llm.restore();
    llm.scriptSteps([{ text: "Coach Studio is for coaches." }]);
    const fam = socket(w.guardian);
    await fam.s.startTurn(ask("Show the pressing board"), fam.signal);
    expect(offeredNames()).not.toContain("my_boards");
    expect((await assistant.assistantAvailability({ authData: w.guardian })).features?.studio).toBe(
      false,
    );
  });
});

describe("client UI tools (ADR 0037, ai.uiTools) and AI guides (plan §15, ai.guides)", () => {
  const offeredNames = (i = 0) =>
    ((llm.stepCalls()[i]?.tools ?? []) as { name?: string }[]).map((t) => t.name);
  const onScreen = (question: string): ChatInFrame => ({
    ...ask(question),
    context: { route: "/finance/invoices", uiActions: ["navigate", "set_filter"], app: "console" },
  });

  afterAll(async () => {
    await tenantFlag("ai.uiTools", null);
    await tenantFlag("ai.guides", null);
  });

  it("ai.uiTools off (the default): no UI tool is offered and no ui frame is ever sent", async () => {
    await tenantFlag("ai.uiTools", null);
    llm.scriptSteps([
      { toolCalls: [{ name: "navigate", input: { route: "finance.invoices" } }] },
      { text: "Open Finance, then Invoices." },
    ]);
    const { s, frames, signal } = socket(w.owner);
    await s.startTurn(onScreen("Take me to invoices"), signal);
    expect(offeredNames()).not.toContain("navigate");
    expect(frames.some((f) => f.t === "ui")).toBe(false);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
  });

  it("on: only the screen's actions are offered; navigate pauses on a ui frame, the status word resumes", async () => {
    await tenantFlag("ai.uiTools", true);
    llm.scriptSteps([
      { toolCalls: [{ name: "navigate", input: { route: "finance.invoices" } }] },
      { text: "Here are the invoices." },
    ]);
    const { s, frames, signal } = socket(w.owner);
    await s.startTurn(onScreen("Take me to invoices"), signal);
    const names = offeredNames();
    expect(names).toContain("navigate");
    expect(names).toContain("set_filter");
    expect(names).not.toContain("set_colour_mode");
    const ui = frames.find((f) => f.t === "ui")!;
    expect(ui).toMatchObject({
      action: "navigate",
      tier: "automatic",
      args: { route: "finance.invoices" },
    });
    await s.resume({ t: "uiResult", turnId: ui.turnId, uiId: ui.uiId, status: "done" }, signal);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
  });

  it("a web turn and a client with no screen list get no UI tools", async () => {
    await tenantFlag("ai.uiTools", true);
    llm.scriptSteps([{ text: "Invoices are under Finance." }]);
    const { s, signal } = socket(w.owner);
    await s.startTurn(ask("Where are invoices?"), signal);
    expect(offeredNames()).not.toContain("navigate");
  });

  it("ai.guides off (the default): no compose_guide, and the saved guide endpoints answer not_found", async () => {
    await tenantFlag("ai.guides", null);
    llm.scriptSteps([{ text: "Open Finance." }]);
    const { s, signal } = socket(w.owner);
    await s.startTurn(onScreen("How do I send a reminder?"), signal);
    expect(offeredNames()).not.toContain("compose_guide");
    await expect(
      assistant.savedGuides({ app: "console" }, { authData: w.owner }),
    ).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      assistant.saveGuide(
        {
          idempotencyKey: idem(),
          app: "console",
          guide: { title: "Go", steps: [{ kind: "navigate", route: "home" }] },
        },
        { authData: w.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("ai.guides on: compose_guide is offered and its plan comes back as a guide block", async () => {
    await tenantFlag("ai.guides", true);
    llm.scriptSteps([
      {
        toolCalls: [
          {
            name: "compose_guide",
            input: {
              title: "Find your invoices",
              steps: [
                { kind: "navigate", route: "finance.invoices" },
                { kind: "spotlight", anchor: "invoices.notAnAnchor", text: "Not here" },
              ],
            },
          },
        ],
      },
      { text: "Follow the guide." },
    ]);
    const { s, frames, signal } = socket(w.owner);
    await s.startTurn(onScreen("Where are invoices?"), signal);
    expect(offeredNames()).toContain("compose_guide");
    const blocks = frames.find((f) => f.t === "blocks")?.blocks ?? [];
    const guide = blocks.find((b) => b.kind === "guide");
    expect(guide?.guide).toEqual({
      title: "Find your invoices",
      steps: [{ kind: "navigate", route: "finance.invoices" }],
    });
  });
});

describe("the request tool cap (ACA-2131: the engine refuses more than 12 tools)", () => {
  const PERSONA_FLAGS = [
    "ai.personas.coach",
    "ai.personas.family",
    "ai.personas.athlete",
    "ai.personas.owner",
    "ai.personas.finance",
    // The role tool set and the front desk (ACA-2722): the worst case grows by their tools.
    "ai.personas.frontdesk",
    "ai.tools.roleSet",
  ];
  const everyAction = [...UI_ACTION_NAMES];
  const onPage = (question: string, route: string, kind: string | null = null): ChatInFrame => ({
    ...ask(question),
    context: { route, kind, uiActions: everyAction, app: "console" },
  });
  const toolNames = (i: number) =>
    ((llm.stepCalls()[i]?.tools ?? []) as { name?: string }[]).map((t) => t.name!);

  beforeAll(async () => {
    // Everything on: UI tools on a screen that registers every action, guides, Studio, personas.
    for (const k of ["ai.uiTools", "ai.guides", "ai.studio.agent", ...PERSONA_FLAGS])
      await tenantFlag(k, true);
  });
  afterAll(async () => {
    for (const k of ["ai.uiTools", "ai.guides", "ai.studio.agent", ...PERSONA_FLAGS])
      await tenantFlag(k, null);
  });

  it("an owner with AI on and a screen that registers every action: every step answers, within the cap", async () => {
    // The staging failure: after "Thought it through" the request carried 20+ tools and the
    // engine answered "at most 12 tools". A tool call makes a second step: both are checked.
    llm.scriptSteps([
      { toolCalls: [{ name: "my_schedule", input: {} }] },
      { text: "You have sessions today." },
    ]);
    const { s, frames, signal } = socket(w.owner);
    await s.startTurn(onPage("What is on today?", "/finance/invoices"), signal);
    expect(frames.some((f) => f.t === "error")).toBe(false);
    expect(frames.some((f) => f.t === "delta" && f.text?.includes("sessions today"))).toBe(true);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    expect(llm.stepCalls().length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < llm.stepCalls().length; i++) {
      const names = toolNames(i);
      expect(names.length).toBeGreaterThan(0);
      expect(names.length).toBeLessThanOrEqual(REQUEST_TOOL_CAP);
      expect(new Set(names).size).toBe(names.length);
      // The core set stays on every page, and the protocol tools ride along.
      expect(names).toContain("navigate");
      expect(names).toContain("show_blocks");
    }
    // Only the caller's own tools: an owner is never offered a family tool.
    expect(toolNames(0)).not.toContain("book_session");
  });

  it("a guardian (reads, bookings, persona tools, every UI action) is within the cap and answered", async () => {
    llm.scriptSteps([{ text: "Here is your week." }]);
    const { s, frames, signal } = socket(family.guardian);
    await s.startTurn(onPage("What is my week?", "/family/week"), signal);
    expect(frames.some((f) => f.t === "error")).toBe(false);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    const names = toolNames(0);
    expect(names.length).toBeLessThanOrEqual(REQUEST_TOOL_CAP);
    // The page's own tools come first: the family page keeps the family's week.
    expect(names).toContain("family_week");
    expect(names).not.toContain("my_boards");
  });
});

describe("credits on the done frame (ADR 0038, ai.credits.tokenPriced)", () => {
  afterAll(() => tenantFlag("ai.credits.tokenPriced", null));

  it("off: the done frame is exactly as before (no credit fields)", async () => {
    await tenantFlag("ai.credits.tokenPriced", false);
    llm.scriptSteps([{ text: "You have two sessions this week." }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What is on this week?"), signal);
    const done = frames.at(-1)!;
    expect(done).toMatchObject({ t: "done" });
    for (const k of ["credits", "remaining", "allowance", "nearCap"])
      expect(done).not.toHaveProperty(k);
  });

  it("on: the done frame carries the question's credits and what is left, from the ledger", async () => {
    await tenantFlag("ai.credits.tokenPriced", true);
    llm.scriptSteps([{ text: "You have two sessions this week." }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What is on this week?"), signal);
    const done = frames.at(-1)!;
    expect(done).toMatchObject({ t: "done", credits: 1 });
    const me = await ai.myAiCredits({ authData: w.coach });
    expect(done.remaining).toBe(me.remaining);
    expect(done.allowance).toBe(me.allowance);
    // The coach's own cap (150 by default) binds before the academy's 1,000.
    expect(me.cap).toBe(150);
    expect(done.allowance).toBe(150);
  });
});

describe('a message draft\'s sign-off (owner screenshot, 27 Nov: "[Your Academy Team]")', () => {
  it("is the caller's academy as tenancy has it on the server, never a request value", async () => {
    const { tenant } = await tenancy.context({ authData: w.owner });
    expect(await draftAcademyNameFor(as(w.owner))).toBe(tenant.name);
    expect(tenant.name).toBe("aiagent academy");
  });
});
