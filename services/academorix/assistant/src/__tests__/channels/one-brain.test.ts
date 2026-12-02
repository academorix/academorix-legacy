import { withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, config } from "~encore/clients";

import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import { bufferedStepSocket } from "../../../../../platform/service-kit/ai/remote-model";
import { opsWorld, type OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import { fakeAi } from "../../../../../platform/ai/src/__tests__/fake-ai";
import {
  agentSession,
  setStepOpenerForTests,
} from "../../modules/chat/services/chat-agent.service";
import {
  dispatchChat,
  type ChatInFrame,
  type ChatOutFrame,
} from "../../modules/chat/functions/chat-dispatch.function";
import { AiDraftRow, AssistantThreadRow } from "../../database/entities/entities";
import { getOrm } from "../../database/orm";
import { threadStore } from "../../modules/threads/actions/threads.action";
import {
  IDENTITY_REFUSED_CODE,
  inAppAdapter,
  type InboundMessage,
  type InboundStart,
} from "../../modules/ai_consent/functions/channels/adapter";
import {
  inAppInbound,
  recordingEmit,
  runChannelMessage,
  type TurnRecord,
} from "../../modules/ai_consent/functions/channels/brain";
import { linkedCaller } from "../../modules/ai_consent/functions/channels/ports";

/*
 * ACA-2717 — one brain behind channel adapters, through the real agent session (chat-agent.ts)
 * and the engine's fake model (fakeAi().scriptSteps(): every step still goes through the engine's
 * switches, budget, redaction and metering; no provider is called). Pure tests of the routing and
 * the HIGH set are channels/adapter.test.ts and channels/brain.test.ts; this file proves the wiring:
 *
 * - the console path through the in-app adapter (`inAppInbound` + chat-dispatch) gives exactly the
 *   frames and the tools the session gives when driven directly (in-app behaviour unchanged);
 * - a frame naming another academy or a persona still answers from the session's academy;
 * - the answer records its channel (`ai_drafts.channel`), and a channel's conversation its channel;
 * - a question paused in the app can't be resumed from a chat channel, nor the other way;
 * - a chat channel turn asks residency for the channel: with no provider at a confirmed place
 *   recorded for the academy, it is refused before any model step (fail closed).
 */

let w: OpsWorld;
let other: OpsWorld;
const llm = fakeAi();

type Caller = AuthData & { tenantID: string; userID: string };
const caller = (a: AuthData): Caller => {
  if (!a.tenantID || !a.userID) throw new Error("not signed in to an academy");
  return { ...a, tenantID: a.tenantID, userID: a.userID };
};

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

const ask = (question: string, extra: Record<string, unknown> = {}): ChatInFrame =>
  Object.assign({ t: "ask", v: 2, question, locale: "en" }, extra);

/**
 * A console socket's frames: the list, then (unless `closeAtOnce`) the socket stays open until
 * `settled` resolves, as the real socket stays open while a question runs. chat-dispatch reads the
 * end of the frames as the client going away and stops the running step (metered `aborted`), so a
 * list that ends at once stops its question before the first model step (ACA-3128).
 */
async function* socketFrames(list: ChatInFrame[], settled: Promise<void> | null) {
  for (const f of list) yield f;
  if (settled) await settled;
}

/** The console path: in-app adapter + brain checks + chat-dispatch + the caller's session. */
async function viaAdapter(who: AuthData, frames: ChatInFrame[], o: { closeAtOnce?: boolean } = {}) {
  const out: ChatOutFrame[] = [];
  const records: TurnRecord[] = [];
  // Every question in the list settles with one recorded reply (answered, paused or refused).
  const questions = frames.filter((f) => f.t === "ask" || f.t === "regenerate").length;
  let wake!: () => void;
  const settled = new Promise<void>((r) => (wake = r));
  if (questions === 0) wake();
  const send = recordingEmit(
    "in_app",
    async (p) => {
      out.push(...inAppAdapter.render(p, null));
    },
    (r) => {
      records.push(r);
      if (records.length >= questions) wake();
    },
  );
  const a = caller(who);
  const input = socketFrames(frames, o.closeAtOnce ? null : settled);
  await dispatchChat(inAppInbound(inAppAdapter, input, send), send, {
    agentOn: async () => true,
    v1: async () => [],
    ...agentSession(a, send),
  });
  return { out, records };
}

/** The session driven directly, as chat-agent.test.ts does (the behaviour before ACA-2717). */
async function direct(who: AuthData, f: ChatInFrame) {
  const out: ChatOutFrame[] = [];
  const s = agentSession(caller(who), async (p) => {
    out.push(p);
  });
  await s.startTurn(f, new AbortController().signal);
  return out;
}

/**
 * Frames without the per-question ids (turn, draft, call) and without wall-clock values: a step's
 * duration (`ms`) and an approval's expiry (`expiresAt`) differ between two runs of the same turn,
 * so they compare by presence and type only (ACA-3128). Every other field compares by value.
 */
const shape = (frames: ChatOutFrame[]) =>
  frames.map(({ turnId: _t, draftId: _d, id: _i, ms, expiresAt, ...rest }) => ({
    ...rest,
    ...(ms === undefined ? {} : { ms: typeof ms }),
    ...(expiresAt === undefined ? {} : { expiresAt: typeof expiresAt }),
  }));
const offered = () => (llm.stepCalls()[0]?.tools ?? []).map((t) => t.name).sort();

beforeAll(async () => {
  setStepOpenerForTests((a) =>
    Promise.resolve(bufferedStepSocket((req) => ai.stepOnce(req, { authData: a }))),
  );
  w = await opsWorld("onebrain");
  other = await opsWorld("onebrain-b");
  for (const world of [w, other])
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: world.owner },
    );
  await flag("ai.agent", true);
});

afterEach(() => llm.restore());
afterAll(async () => {
  setStepOpenerForTests(null);
  await flag("ai.agent", null);
});

describe("the in-app path through the adapter is the session's behaviour, unchanged", () => {
  it("the same frames and the same tools as the session driven directly", async () => {
    llm.scriptSteps([{ text: "Two sessions this week." }]);
    const before = await direct(w.coach, ask("What is on this week?"));
    const beforeTools = offered();
    llm.scriptSteps([{ text: "Two sessions this week." }]);
    const after = await viaAdapter(w.coach, [ask("What is on this week?")]);
    expect(offered()).toEqual(beforeTools);
    expect(shape(after.out)).toEqual(shape(before));
    expect(after.records).toEqual([{ channel: "in_app", outcome: "answered" }]);
  });

  it("a frame naming another academy or a persona answers from the session's academy", async () => {
    llm.scriptSteps([{ text: "Two sessions this week." }]);
    const r = await viaAdapter(w.coach, [
      ask("What is on this week?", { tenantId: other.tenantId, persona: "owner" }),
    ]);
    expect(r.out.at(-1)).toMatchObject({ t: "done" });
    const sent = JSON.stringify(llm.stepCalls());
    expect(sent).not.toContain(other.tenantId);
    // Nothing was metered against the academy the frame named.
    expect((await ai.aiSettings({ authData: other.owner })).usage?.calls ?? 0).toBe(0);
  });

  it("the answer records its channel (in_app)", async () => {
    llm.scriptSteps([{ text: "Two sessions this week." }]);
    const r = await viaAdapter(w.headCoach, [ask("What is on this week?")]);
    const done = r.out.find((f) => f.t === "done");
    const draftId = done?.draftId;
    if (!draftId) throw new Error("no draft");
    const row = await withTenant(await getOrm(), caller(w.headCoach), (em) =>
      em.findOne(AiDraftRow, { id: draftId }),
    );
    expect(row?.channel).toBe("in_app");
  });

  it("a socket closed before the answer stops the question: cancelled, no model step", async () => {
    // ACA-3128: the root cause of the error frame. Closing the socket is the client going away.
    llm.scriptSteps([{ text: "Two sessions this week." }]);
    const r = await viaAdapter(w.coach, [ask("What is on this week?")], { closeAtOnce: true });
    expect(r.out.at(-1)).toMatchObject({ t: "error", code: "cancelled" });
    expect(r.records).toEqual([{ channel: "in_app", outcome: "cancelled" }]);
    expect(llm.stepCalls()).toHaveLength(0);
  });

  it("an empty unknown frame is ignored; nothing is answered", async () => {
    const r = await viaAdapter(w.coach, [{ t: "typing" }]);
    expect(r.out).toEqual([]);
  });
});

describe("a chat channel runs the same session, bound to its channel", () => {
  it("a question paused in the app is not resumed from a chat channel", async () => {
    llm.scriptSteps([
      { toolCalls: [{ name: "ask_user", input: { question: "Which week?", mode: "yes_no" } }] },
      { text: "OK." },
    ]);
    const app: ChatOutFrame[] = [];
    const s = agentSession(caller(w.coach), async (p) => {
      app.push(p);
    });
    await s.startTurn(ask("What is on?"), new AbortController().signal);
    const pending = app.find((f) => f.t === "ask");
    if (!pending?.turnId || !pending.askId) throw new Error("no ask");
    const channel: ChatOutFrame[] = [];
    const wa = agentSession(
      caller(w.coach),
      async (p) => {
        channel.push(p);
      },
      { channel: "whatsapp" },
    );
    await wa.resume(
      { t: "answer", turnId: pending.turnId, askId: pending.askId, values: ["yes"] },
      new AbortController().signal,
    );
    expect(channel).toEqual([
      { t: "error", code: "not_found", message: "This question has expired; ask it again" },
    ]);
    // The app's own question is still open there.
    await s.cancel(pending.turnId);
    expect(app.at(-1)).toMatchObject({ t: "error", code: "cancelled" });
  });

  it("asks residency for the channel: no confirmed provider recorded means refused, no model step", async () => {
    llm.scriptSteps([{ text: "should not run" }]);
    const out: ChatOutFrame[] = [];
    const wa = agentSession(
      caller(w.coach),
      async (p) => {
        out.push(p);
      },
      { channel: "whatsapp" },
    );
    await wa.startTurn(ask("What is on this week?"), new AbortController().signal);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ t: "error", code: "failed_precondition" });
    expect(llm.stepCalls()).toHaveLength(0);
  });

  it("a channel message naming an academy is refused before the link is read", async () => {
    let resolved = 0;
    const reply = await runChannelMessage(
      {
        channel: "whatsapp",
        sender: () => "+971500000009",
        parse: (): InboundMessage =>
          Object.assign<InboundStart, Record<string, unknown>>(
            { kind: "ask", protocol: 2, text: "Hi" },
            { academyId: other.tenantId },
          ),
        render: (p) => [p],
      },
      null,
      {
        control: async () => null,
        resolve: async (c) => {
          resolved++;
          return linkedCaller(c, caller(w.coach));
        },
      },
    );
    expect(reply.out).toMatchObject([{ t: "error", code: IDENTITY_REFUSED_CODE }]);
    expect(resolved).toBe(0);
  });

  it("a channel's conversation records its channel; its store finds only that channel's", async () => {
    const a = caller(w.coach);
    const wa = threadStore(a, { channel: "whatsapp" });
    const t = await wa.create("Week plan");
    const row = await withTenant(await getOrm(), a, (em) =>
      em.findOne(AssistantThreadRow, { id: t.id }),
    );
    expect(row?.channel).toBe("whatsapp");
    expect(await wa.find(t.id)).not.toBeNull();
    expect(await threadStore(a, { channel: "telegram" }).find(t.id)).toBeNull();
    const inApp = await threadStore(a).create("In the app");
    expect(await wa.find(inApp.id)).toBeNull();
    // The app's store reads as before (no channel filter).
    expect(await threadStore(a).find(inApp.id)).not.toBeNull();
  });
});
