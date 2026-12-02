import {
  AI_TURN_BUDGET_MESSAGE,
  applyError,
  applyFrame,
  newTurn,
  type Turn,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import { stoppedAnswer } from "../stopped-model";

const asked = () =>
  newTurn(1, "Who missed Saturday?", {
    about: { kind: null, label: null },
    capability: null,
    subjectId: null,
  });

const written = (text: string): Turn => applyFrame(asked(), { t: "delta", turnId: "t1", text }, 0);

const failWith = (turn: Turn, code: string, message = ""): Turn =>
  applyError(turn, { code, message, open: false }, 0);

describe("stoppedAnswer (ACA-2616)", () => {
  it("partial text then a provider error: the text and Try again in the notice", () => {
    const turn = failWith(written("Two players missed Saturday:\n- Omar"), "unavailable");
    expect(stoppedAnswer(turn, true)).toEqual({
      partial: "Two players missed Saturday:\n- Omar",
      retry: true,
    });
  });

  it("an earlier turn keeps its partial text without Try again (the sheet retries the last only)", () => {
    const turn = failWith(written("Two players"), "unavailable");
    expect(stoppedAnswer(turn, false)).toEqual({ partial: "Two players", retry: false });
  });

  it("no partial text keeps today's view (no stopped notice)", () => {
    expect(stoppedAnswer(failWith(asked(), "unavailable"), true)).toBeNull();
    expect(stoppedAnswer(failWith(written("  \n"), "unavailable"), true)).toBeNull();
  });

  it("a budget stop never offers Try again, even after some text", () => {
    const turn = failWith(written("Two players"), "unavailable", AI_TURN_BUDGET_MESSAGE);
    expect(turn.failure).toBe("budget");
    expect(stoppedAnswer(turn, true)).toEqual({ partial: "Two players", retry: false });
  });

  it("a running, finished or cancelled answer, a refusal of the files or an answer not kept is not stopped", () => {
    const running = written("Two");
    expect(stoppedAnswer(running, true)).toBeNull();
    expect(
      stoppedAnswer(
        applyFrame(running, { t: "done", turnId: "t1", id: "aic", model: "m" }, 0),
        true,
      ),
    ).toBeNull();
    expect(stoppedAnswer(failWith(running, "cancelled"), true)).toBeNull();
    const refused: Turn = {
      ...running,
      status: "failed",
      failure: "generic",
      attachmentRefusal: "scan",
    };
    expect(stoppedAnswer(refused, true)).toBeNull();
    const notKept: Turn = { ...running, status: "failed", failure: "generic", notKept: true };
    expect(stoppedAnswer(notKept, true)).toBeNull();
  });
});
