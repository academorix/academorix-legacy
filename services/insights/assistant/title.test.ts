import { describe, expect, it } from "vitest";

import { cleanTitle, NEW_CHAT, QUESTION_TITLE_MAX, threadTitle } from "./title";

describe("thread titles", () => {
  it("a short question is its own title, whitespace collapsed", () => {
    expect(threadTitle("  Who is   missing\non Tuesday? ", "en")).toBe(
      "Who is missing on Tuesday?",
    );
  });

  it("never empty: a blank question gets the neutral title in the person's language", () => {
    expect(threadTitle("   ", "en")).toBe(NEW_CHAT.en);
    expect(threadTitle("", "ar")).toBe(NEW_CHAT.ar);
    expect(threadTitle("\u0000\u0007", "ru")).toBe(NEW_CHAT.ru);
    expect(threadTitle("", "xx")).toBe(NEW_CHAT.en);
  });

  it("a long question is cut to at most 60 characters, at a word when one ends near the limit", () => {
    const q =
      "Which of my players have missed more than two sessions this month and what should I do next";
    const t = threadTitle(q, "en");
    expect([...t].length).toBeLessThanOrEqual(QUESTION_TITLE_MAX);
    expect(t.endsWith("…")).toBe(true);
    expect(q.startsWith(t.slice(0, -1))).toBe(true);
    expect(t.slice(0, -1).endsWith(" ")).toBe(false);
    // One long word: cut at the limit.
    const w = threadTitle("x".repeat(200), "en");
    expect([...w].length).toBe(QUESTION_TITLE_MAX);
  });

  it("counts characters, not UTF-16 units (Arabic, emoji)", () => {
    const ar = "متى التدريب القادم لفريق تحت عشر سنوات وما هي الأدوات المطلوبة للحصة";
    expect([...threadTitle(ar, "ar")].length).toBeLessThanOrEqual(QUESTION_TITLE_MAX);
    const emoji = "⚽".repeat(80);
    expect([...threadTitle(emoji, "en")].length).toBe(QUESTION_TITLE_MAX);
  });

  it("cleanTitle strips control characters", () => {
    expect(cleanTitle("a\u0000b\tc")).toBe("a b c");
  });
});
