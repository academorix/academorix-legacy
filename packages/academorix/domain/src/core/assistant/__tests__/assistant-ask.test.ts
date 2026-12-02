import { describe, expect, it } from "vitest";

import { ASK_LIMIT_PER_TURN, ASK_TEXT_MAX, AskUserInput } from "../assistant-ask";

/* The question picker's schema (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.4). */

const opts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `o${i}`, label: `Option ${i}` }));
const ok = (v: unknown) => AskUserInput.safeParse(v).success;

describe("AskUserInput", () => {
  it("single and multiple take 2 to 6 options the model writes", () => {
    expect(ok({ question: "Which day suits?", mode: "single", options: opts(2) })).toBe(true);
    expect(ok({ question: "Which days suit?", mode: "multiple", options: opts(6) })).toBe(true);
    expect(ok({ question: "Which day suits?", mode: "single", options: opts(1) })).toBe(false);
    expect(ok({ question: "Which day suits?", mode: "single", options: opts(7) })).toBe(false);
  });

  it("or records the server lists, never both and never neither", () => {
    expect(ok({ question: "Which team?", mode: "single", records: "team" })).toBe(true);
    expect(ok({ question: "Which team?", mode: "single", records: "team", options: opts(2) })).toBe(
      false,
    );
    expect(ok({ question: "Which team?", mode: "single" })).toBe(false);
    expect(ok({ question: "Which team?", mode: "single", records: "invoice" })).toBe(false);
  });

  it("yes_no and text take no options; text takes no default", () => {
    expect(ok({ question: "Book it?", mode: "yes_no", default: "no" })).toBe(true);
    expect(ok({ question: "Book it?", mode: "yes_no", default: "maybe" })).toBe(false);
    expect(ok({ question: "Book it?", mode: "yes_no", options: opts(2) })).toBe(false);
    expect(ok({ question: "What should I focus on?", mode: "text" })).toBe(true);
    expect(ok({ question: "What should I focus on?", mode: "text", default: "x" })).toBe(false);
  });

  it("defaults are option ids; single takes one; record options take none", () => {
    expect(ok({ question: "Which?", mode: "single", options: opts(3), default: "o1" })).toBe(true);
    expect(ok({ question: "Which?", mode: "single", options: opts(3), default: "o9" })).toBe(false);
    expect(ok({ question: "Which?", mode: "single", options: opts(3), default: ["o1"] })).toBe(
      false,
    );
    expect(
      ok({ question: "Which?", mode: "multiple", options: opts(3), default: ["o0", "o2"] }),
    ).toBe(true);
    expect(ok({ question: "Which?", mode: "single", records: "child", default: "ath_1" })).toBe(
      false,
    );
  });

  it("refuses unknown fields, odd option ids, duplicate ids and a too-short question", () => {
    expect(ok({ question: "Which?", mode: "text", approve: true })).toBe(false);
    expect(
      ok({
        question: "Which?",
        mode: "single",
        options: [
          { id: "A B", label: "x" },
          { id: "b", label: "y" },
        ],
      }),
    ).toBe(false);
    expect(
      ok({
        question: "Which?",
        mode: "single",
        options: [
          { id: "a", label: "x" },
          { id: "a", label: "y" },
        ],
      }),
    ).toBe(false);
    expect(ok({ question: "?", mode: "text" })).toBe(false);
  });

  it("limits: two asks per question, 300 characters of text", () => {
    expect(ASK_LIMIT_PER_TURN).toBe(2);
    expect(ASK_TEXT_MAX).toBe(300);
  });
});
