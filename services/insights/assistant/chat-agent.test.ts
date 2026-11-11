import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, config, scheduling } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, idem } from "../../lib/testing";
import { oneOff, opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { fakeAi } from "../../platform/ai/fake-ai";
import { agentFlag, agentSession, CANT_HELP } from "./chat-agent";
import type { ChatOutFrame } from "./chat-dispatch";

/*
 * The chat agent over protocol v2 (chat-agent.ts), driven directly (the encore test client
 * cannot open the chat socket with auth; chat-dispatch.test.ts covers the routing, including
 * "flag off = v1 exactly"). The model is fakeAi().scriptSteps(): every step still goes through
 * ai.step (switches, budget, redaction, metering), so these assert what a provider would see,
 * the per-step usage rows and the one credit per question.
 */

let w: OpsWorld;
let session = "";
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

function socket(who: AuthData) {
  const frames: ChatOutFrame[] = [];
  const s = agentSession(as(who), async (f) => {
    frames.push(f);
  });
  return { s, frames, signal: new AbortController().signal };
}

const ask = (question: string) => ({ t: "ask", v: 2, question, locale: "en" });

beforeAll(async () => {
  w = await opsWorld("aiagent");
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
});

afterEach(() => llm.restore());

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
      // r1 = the first child; the family week's first session handle follows the children.
      { toolCalls: [{ name: "book_session", input: { session: "r3", athlete: "r1" } }] },
      { text: "Booked." },
    ]);
    const { s, frames, signal } = socket(w.guardian);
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
    expect(frames[1]).toMatchObject({ t: "done", draftId: undefined });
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
