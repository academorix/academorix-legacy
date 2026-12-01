import { describe, expect, it } from "vitest";

import {
  cleanTitle,
  modelTitle,
  NEW_CHAT,
  QUESTION_TITLE_MAX,
  threadTitle,
  titleRequest,
  wantsModelTitle,
} from "../functions/title.function";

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

describe("model-written titles (item 8)", () => {
  const special = (t: string) => /injur|medical|safeguard/i.test(t);

  it("are asked for only with routing on, for a new thread, with a step left", () => {
    const base = { routingOn: true, newThread: true, stepsUsed: 2, maxSteps: 6 };
    expect(wantsModelTitle(base)).toBe(true);
    // The flag off: no title call at all (the first-question title stays).
    expect(wantsModelTitle({ ...base, routingOn: false })).toBe(false);
    expect(wantsModelTitle({ ...base, newThread: false })).toBe(false);
    expect(wantsModelTitle({ ...base, stepsUsed: 6 })).toBe(false);
  });

  it("send only the question and a capped answer, in the person's language", () => {
    const r = titleRequest("Who is   missing on Tuesday?", "x".repeat(2_000), "ar");
    expect(r.system).toContain("Modern Standard Arabic");
    expect(r.user).toContain("Question: Who is missing on Tuesday?");
    expect(r.user.length).toBeLessThan(700);
  });

  it("clean the model's answer and refuse what isn't a short, safe title", () => {
    expect(modelTitle('"Tuesday absences."\n', special)).toBe("Tuesday absences");
    expect(modelTitle("Title: Weekly schedule", special)).toBe("Weekly schedule");
    expect(modelTitle("Название: Расписание недели", special)).toBe("Расписание недели");
    expect(modelTitle("", special)).toBeNull();
    expect(modelTitle("   \n  ", special)).toBeNull();
    expect(modelTitle("x".repeat(61), special)).toBeNull();
    expect(modelTitle("<b>Schedule</b>", special)).toBeNull();
    expect(modelTitle("Medical forms due", special)).toBeNull();
  });
});
