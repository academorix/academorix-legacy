import { AI_TURN_BUDGET_MESSAGE } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { TURN_BUDGET_SPENT } from "../../../../../../../platform/ai/src/modules/ai/functions/step-call.function";
import { TURN_BUDGET } from "../functions/turn.function";

/*
 * ACA-2435: the apps tell a question's budget stop apart from a rate limit by this exact message
 * (`aiFailure` → "budget"). The engine (step-call.ts), the assistant loop (agent/turn.ts) and the
 * client (@academorix/api) each hold it; they must stay word for word the same.
 */

describe("the question budget message", () => {
  it("is the same in the engine, the assistant loop and the apps' client", () => {
    expect(TURN_BUDGET_SPENT).toBe(AI_TURN_BUDGET_MESSAGE);
    expect(TURN_BUDGET).toBe(AI_TURN_BUDGET_MESSAGE);
  });
});
