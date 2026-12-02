import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ai, config } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { bufferedStepSocket } from "../../../../platform/service-kit/ai/remote-model";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { opsWorld, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import { fakeAi } from "../../../../platform/ai/src/__tests__/fake-ai";
import { QUALITY_MODE_LOCKED } from "../../../../platform/ai/src/modules/ai/functions/quality-modes";
import { agentSession, setStepOpenerForTests } from "../modules/chat/services/chat-agent.service";
import type { ChatInFrame, ChatOutFrame } from "../modules/chat/functions/chat-dispatch.function";

/*
 * Assistant quality as named modes in the chat (AI-L7, ACA-1515), driven through the agent session
 * (chat-agent.ts) and the engine's buffered step: the person's mode travels with the question to
 * every engine step (Fast reaches the Claude API's small model, Balanced its main model), a mode
 * the academy locked out is refused before the question is stored or any step runs, and with modes
 * off a mode sent changes nothing. The engine's own rules are in platform/ai quality-modes.test.ts.
 */

const SMALL = "claude-haiku-5-5";
const MAIN = "claude-sonnet-5-5";

let w: OpsWorld;
const llm = fakeAi();

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const globalFlag = (key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );
const tenantFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

/** One question on a fresh agent session; resolves with every frame the person received. */
async function askIn(who: AuthData, qualityMode?: string): Promise<ChatOutFrame[]> {
  const frames: ChatOutFrame[] = [];
  const tenantID = who.tenantID ?? "";
  const userID = who.userID ?? "";
  const s = agentSession({ ...who, tenantID, userID }, async (f) => {
    frames.push(f);
  });
  const f: ChatInFrame = {
    t: "ask",
    v: 2,
    question: "Who missed training this week?",
    locale: "en",
    ...(qualityMode !== undefined ? { qualityMode } : {}),
  };
  await s.startTurn(f, new AbortController().signal);
  return frames;
}

beforeAll(async () => {
  setStepOpenerForTests((a) =>
    Promise.resolve(bufferedStepSocket((req) => ai.stepOnce(req, { authData: a }))),
  );
  w = await opsWorld("aimodes");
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
  await globalFlag("ai.agent", true);
  await globalFlag("ai.routing.smallModel", true);
  await globalFlag("ai.anthropic.smallModel", SMALL);
  await tenantFlag("ai.threads", false);
  await tenantFlag("ai.assistant.qualityModes", true);
});

afterEach(() => llm.restore());
afterAll(async () => {
  setStepOpenerForTests(null);
  await tenantFlag("ai.assistant.qualityModes", null);
  for (const k of ["ai.agent", "ai.routing.smallModel", "ai.anthropic.smallModel"])
    await globalFlag(k, null);
});

describe("quality modes in the chat (ACA-1515)", () => {
  it("the person's mode reaches the engine on the question's steps", async () => {
    llm.scriptSteps([{ text: "Two players." }]);
    const fast = await askIn(w.coach, "fast");
    expect(fast.at(-1)).toMatchObject({ t: "done", model: SMALL });
    llm.scriptSteps([{ text: "Two players." }]);
    const balanced = await askIn(w.coach, "balanced");
    expect(balanced.at(-1)).toMatchObject({ t: "done", model: MAIN });
    // Nothing picked: the academy's default (Balanced).
    llm.scriptSteps([{ text: "Two players." }]);
    expect((await askIn(w.coach)).at(-1)).toMatchObject({ t: "done", model: MAIN });
  });

  it("a locked academy refuses another mode before the question runs", async () => {
    await ai.updateAiQualityModes(
      { idempotencyKey: idem(), academyDefault: "fast", locked: true },
      { authData: w.owner },
    );
    try {
      llm.scriptSteps([]);
      const refused = await askIn(w.coach, "smart");
      expect(refused).toEqual([
        { t: "error", code: "failed_precondition", message: QUALITY_MODE_LOCKED },
      ]);
      expect(llm.stepCalls()).toHaveLength(0);
      // The academy's own mode (or none picked) runs, on the small model.
      llm.scriptSteps([{ text: "Two players." }]);
      expect((await askIn(w.coach, "fast")).at(-1)).toMatchObject({ t: "done", model: SMALL });
      llm.scriptSteps([{ text: "Two players." }]);
      expect((await askIn(w.coach)).at(-1)).toMatchObject({ t: "done", model: SMALL });
    } finally {
      await ai.updateAiQualityModes(
        { idempotencyKey: idem(), academyDefault: "balanced", locked: false },
        { authData: w.owner },
      );
    }
  });

  it("modes off: a mode sent changes nothing", async () => {
    await tenantFlag("ai.assistant.qualityModes", false);
    try {
      llm.scriptSteps([{ text: "Two players." }]);
      expect((await askIn(w.coach, "fast")).at(-1)).toMatchObject({ t: "done", model: MAIN });
    } finally {
      await tenantFlag("ai.assistant.qualityModes", true);
    }
  });
});
