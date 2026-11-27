import type { BlockInput } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { Handles } from "./agent/handles";
import { resolveBlocks } from "./blocks";
import {
  cleanDraftBlocks,
  cleanDraftText,
  draftAcademyName,
  findPlaceholders,
} from "./draft-placeholders";

/*
 * Message drafts never carry a gap to fill (owner screenshot, 27 Nov 2026: a "Family Progress
 * Update" draft with "[Add any additional announcements or reminders here]" and "[Your Academy
 * Team]"). The rule (CTO, 27 Nov): every "[…]" is a gap, whatever its words. Academy and sign-off
 * fillers take the tenant's academy name, lines that are only gaps go, anything left is reported
 * so the draft is rewritten or refused. Pure.
 */

const ACADEMY = { academyName: "Hawks Academy" };
const NO_ACADEMY = { academyName: null };

/** The owner's screenshot, as the model wrote it. */
const SCREENSHOT = [
  "Dear families,",
  "",
  "Here is this month's progress update. Attendance was strong and the U10s worked hard on passing.",
  "",
  "[Add any additional announcements or reminders here]",
  "",
  "Thank you for your support.",
  "",
  "Best regards,",
  "[Your Academy Team]",
].join("\n");

/** Gaps a word list missed (independent verifier, 27 Nov): every one is a gap now. */
const MISSED = [
  "[Child's name]",
  "[Player name]",
  "[First name]",
  "[Parent's name]",
  "[Coach's name]",
  "[Date TBC]",
  "[Time TBC]",
  "[Venue TBD]",
  "[Location to be confirmed]",
  "[Name of venue]",
  "[Training day]",
  "[Day, date]",
  "[DD/MM]",
  "[Recipient]",
];

/** Bracketed words a word list let through or flagged by chance: a draft has no brackets at all. */
const ANY_WORDS = ["[Update]", "[Event]", "[Coach]", "[Venue]", "[If wet: indoor hall]", "[U12]"];

describe("every square-bracketed span is a gap", () => {
  it("catches each span the word list missed, in a sentence, with or without an academy", () => {
    for (const gap of [...MISSED, ...ANY_WORDS]) {
      const text = `Hello ${gap}, training is on as usual.`;
      expect(findPlaceholders(text), gap).toEqual([gap]);
      for (const o of [ACADEMY, NO_ACADEMY])
        expect(cleanDraftText(text, o), gap).toEqual({ text, remaining: [gap] });
    }
  });

  it("other languages, empty brackets and a span broken across lines are gaps too", () => {
    for (const gap of ["[أضف أي ملاحظات هنا]", "[Укажите дату]", "[]", "[Add\nhere]"])
      expect(findPlaceholders(`See you ${gap} soon.`), gap).toEqual([gap]);
    expect(findPlaceholders("Training on [date] at [time] in [U12] colours.")).toEqual([
      "[date]",
      "[time]",
      "[U12]",
    ]);
    expect(findPlaceholders("[[date]]")).toEqual(["[date]"]);
    expect(findPlaceholders("No brackets here.")).toEqual([]);
  });

  it("a line that is only a gap goes, bullet, numbering and punctuation with it", () => {
    for (const gap of [...MISSED, ...ANY_WORDS]) {
      for (const line of [gap, `- ${gap}`, `• ${gap}.`, `2. ${gap}`, `${gap} ${gap}`, `[${gap}]`]) {
        const r = cleanDraftText(`Dear families,\n${line}\nSee you Saturday.`, NO_ACADEMY);
        expect(r, line).toEqual({ text: "Dear families,\nSee you Saturday.", remaining: [] });
      }
    }
  });

  it("a word or a figure beside a gap keeps the line, so the gap is reported", () => {
    const update = cleanDraftText("[Update] Training moved to Thursday", ACADEMY);
    expect(update).toEqual({
      text: "[Update] Training moved to Thursday",
      remaining: ["[Update]"],
    });
    expect(cleanDraftText("Kick-off: [Time] 17:00", ACADEMY).remaining).toEqual(["[Time]"]);
    expect(cleanDraftText("Date: [date]", ACADEMY).remaining).toEqual(["[date]"]);
    const r = cleanDraftText("Training moves to [date] at [time].\nSee you there.", ACADEMY);
    expect(r.remaining).toEqual(["[date]", "[time]"]);
  });
});

describe("the academy's name fills academy and sign-off fillers", () => {
  it("the screenshot: the optional line goes and the sign-off is the tenant's academy", () => {
    const r = cleanDraftText(SCREENSHOT, ACADEMY);
    expect(r.remaining).toEqual([]);
    expect(r.text).not.toMatch(/\[|\]/);
    expect(r.text).not.toContain("Add any additional");
    expect(r.text.endsWith("Best regards,\nHawks Academy")).toBe(true);
    // No double gap where the line was.
    expect(r.text).not.toMatch(/\n{3,}/);
  });

  it("without an academy name the sign-off line is dropped, never shipped", () => {
    const r = cleanDraftText(SCREENSHOT, NO_ACADEMY);
    expect(r.remaining).toEqual([]);
    expect(r.text).not.toContain("[");
    expect(r.text.endsWith("Best regards,")).toBe(true);
  });

  it("[Academy Team] and its kin: filled with a name; with none, dropped alone or a gap mid-text", () => {
    for (const filler of [
      "[Academy Team]",
      "[Your Academy Team]",
      "[Academy name]",
      "[Academy's name]",
      "[The Academy]",
      "[Club name]",
      "[Name of the academy]",
      "[اسم الأكاديمية]",
      "[Название академии]",
    ]) {
      const signOff = `Thanks,\n${filler}`;
      expect(cleanDraftText(signOff, ACADEMY), filler).toEqual({
        text: "Thanks,\nHawks Academy",
        remaining: [],
      });
      expect(cleanDraftText(signOff, NO_ACADEMY), filler).toEqual({
        text: "Thanks,",
        remaining: [],
      });
      const mid = `Welcome to ${filler} this season!`;
      expect(cleanDraftText(mid, ACADEMY).text, filler).toBe(
        "Welcome to Hawks Academy this season!",
      );
      expect(cleanDraftText(mid, NO_ACADEMY), filler).toEqual({ text: mid, remaining: [filler] });
    }
  });

  it("a sign-off filler is the academy only on its own line near the end", () => {
    const r = cleanDraftText(
      "[Your name]\nHello all,\nSee you Saturday.\n\nThanks,\n[Your name]",
      ACADEMY,
    );
    // High up, "[Your name]" is an optional line: it goes.
    expect(r).toEqual({
      text: "Hello all,\nSee you Saturday.\n\nThanks,\nHawks Academy",
      remaining: [],
    });
    // In a sentence it is a gap, not the academy.
    expect(cleanDraftText("Thanks,\nFrom [Your name]", ACADEMY).remaining).toEqual(["[Your name]"]);
  });

  it("clean text passes unchanged", () => {
    const text = "Dear families,\n\nThe U12 squad trains on Saturday at 9:00.\n\nHawks Academy";
    expect(cleanDraftText(text, ACADEMY)).toEqual({ text, remaining: [] });
    expect(cleanDraftText(text, NO_ACADEMY)).toEqual({ text, remaining: [] });
  });

  it("the academy name is one safe line: no brackets, markup or line breaks", () => {
    expect(draftAcademyName("  Hawks [Elite]\nAcademy <b> ")).toBe("Hawks Elite Academy b");
    expect(draftAcademyName("")).toBeNull();
    expect(draftAcademyName(null)).toBeNull();
    expect(draftAcademyName("x".repeat(200))).toHaveLength(80);
  });
});

describe("cleaning the model's blocks", () => {
  const draft = (title: string, body: string): BlockInput => ({
    kind: "message_draft",
    title,
    body,
    audience: ["guardian"],
    channels: ["push", "email"],
  });

  it("cleans message drafts and leaves other blocks as they are", () => {
    const kpi: BlockInput = {
      kind: "kpi",
      label: "Said yes [U10]",
      value: { call: "my_schedule", path: "today[0].rsvpYes" },
    };
    const r = cleanDraftBlocks([draft("Family Progress Update", SCREENSHOT), kpi], ACADEMY);
    expect(r.remaining).toEqual([]);
    expect(r.blocks[1]).toBe(kpi);
    expect(r.blocks[0]).toMatchObject({ kind: "message_draft", title: "Family Progress Update" });
  });

  it("a gap in the title or the body is reported", () => {
    expect(cleanDraftBlocks([draft("[Update] Training", "See you Thursday.")], ACADEMY)).toEqual(
      expect.objectContaining({ remaining: ["[Update]"] }),
    );
    expect(cleanDraftBlocks([draft("Training", "On [DD/MM].")], ACADEMY).remaining).toEqual([
      "[DD/MM]",
    ]);
  });

  it("a title or body that was only a gap counts as a gap (it can't be emptied silently)", () => {
    const r = cleanDraftBlocks([draft("[Title]", "[Add the message here]")], ACADEMY);
    expect(r.remaining).toEqual(["[Title]", "[Add the message here]"]);
  });

  it("clean drafts pass unchanged", () => {
    const d = draft(
      "Saturday training",
      "Dear families,\n\nTraining is on at 9:00.\n\nHawks Academy",
    );
    expect(cleanDraftBlocks([d], ACADEMY)).toEqual({ blocks: [d], remaining: [] });
  });

  it("resolveBlocks drops any draft that still has a square-bracketed span (defence in depth)", () => {
    const opts = { drafts: true };
    for (const body of [
      "Training on [date].",
      "[Update] Training moved to Thursday",
      "The [U12] squad trains Saturday.",
      "See you at [Venue TBD].",
      "Bring a coat [If wet: indoor hall].",
    ])
      expect(resolveBlocks([draft("Update", body)], {}, new Handles(), [], opts), body).toEqual({
        blocks: [],
        dropped: 1,
      });
    expect(
      resolveBlocks([draft("[Event]", "Training on Saturday.")], {}, new Handles(), [], opts),
    ).toEqual({ blocks: [], dropped: 1 });
    const ok = resolveBlocks(
      [draft("Update", "Training on Saturday.")],
      {},
      new Handles(),
      [],
      opts,
    );
    expect(ok.blocks).toEqual([
      {
        kind: "message_draft",
        draft: {
          title: "Update",
          body: "Training on Saturday.",
          audience: ["guardian"],
          channels: ["push", "email"],
        },
      },
    ]);
  });
});
