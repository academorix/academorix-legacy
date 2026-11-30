import { describe, expect, it } from "vitest";

import {
  CLASSIFY_SYSTEM,
  classifyWithModel,
  helpByKind,
  parseQuestionKind,
} from "../functions/question-kind.function";

/* Help vs records on the small model, with the local guess as the fallback. */

describe("question kind", () => {
  it("accepts only the one word", () => {
    expect(parseQuestionKind(" Help.")).toBe("help");
    expect(parseQuestionKind("RECORDS")).toBe("records");
    expect(parseQuestionKind("Task")).toBe("task");
    expect(parseQuestionKind("I think it is help")).toBeNull();
    expect(parseQuestionKind(undefined)).toBeNull();
  });

  it("asks the model only with help docs and small-model routing both on", () => {
    expect(classifyWithModel({ helpOn: true, routingOn: true })).toBe(true);
    expect(classifyWithModel({ helpOn: true, routingOn: false })).toBe(false);
    expect(classifyWithModel({ helpOn: false, routingOn: true })).toBe(false);
  });

  it("falls back to the local guess when the model gave no clear word", () => {
    expect(helpByKind("How do I invite a family?", null)).toBe(true);
    expect(helpByKind("Who missed training?", null)).toBe(false);
    expect(helpByKind("Who missed training?", "help")).toBe(true);
    expect(helpByKind("How do I invite a family?", "records")).toBe(false);
  });

  it("sends no help block with a drafting request (ACA-2435)", () => {
    expect(helpByKind("Draft a welcome message", "task")).toBe(false);
    expect(helpByKind("Draft a welcome message", null)).toBe(false);
    // A how-to the model called a task still gets the help.
    expect(helpByKind("How do I write a message to all parents?", "task")).toBe(true);
    expect(helpByKind("Help me set up a welcome message", "task")).toBe(true);
    expect(CLASSIFY_SYSTEM).toMatch(/"task" if it asks you to write or draft something/);
  });
});
