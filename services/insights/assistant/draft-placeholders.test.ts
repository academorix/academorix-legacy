import type { BlockInput } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { Handles } from "./agent/handles";
import { resolveBlocks } from "./blocks";
import {
  cleanDraftBlocks,
  cleanDraftText,
  draftAcademyName,
  findPlaceholders,
  isPlaceholder,
} from "./draft-placeholders";

/*
 * Message drafts never carry a gap to fill (owner screenshot, 27 Nov 2026: a "Family Progress
 * Update" draft with "[Add any additional announcements or reminders here]" and "[Your Academy
 * Team]"). The pattern is precise: instructions, "your …" fillers, filler nouns, bare fillers and
 * the Arabic / Russian openers are gaps; any other bracketed text is the person's and stays. Pure.
 */

const ACADEMY = { academyName: "Hawks Academy" };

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

describe("the placeholder pattern", () => {
  it("instructions, your-fillers, filler nouns and bare fillers are gaps", () => {
    for (const inner of [
      "Add any additional announcements or reminders here",
      "INSERT DATE",
      "Insert venue",
      "Optional: kit reminder",
      "Enter the time",
      "If applicable, add parking details",
      "Your Academy Team",
      "Your name",
      "Sender's name",
      "date",
      "Date and time",
      "time/venue",
      "Team name",
      "Academy name",
      "Name",
      "…",
      "...",
      "XX",
      "TBD",
      "placeholder",
      "أضف أي ملاحظات هنا",
      "اسم الأكاديمية",
      "التاريخ",
      "Укажите дату",
      "Название академии",
      "время",
    ])
      expect(isPlaceholder(inner), inner).toBe(true);
  });

  it("other bracketed text is the person's own and stays", () => {
    for (const inner of [
      "U12",
      "Team A",
      "Session 2 of 4",
      "1",
      "Updated",
      "Hawks Cup final",
      "photo",
      "الفريق الأول",
      "Группа Б",
    ])
      expect(isPlaceholder(inner), inner).toBe(false);
    expect(findPlaceholders("U12 [Team A] play on Saturday [1].")).toEqual([]);
  });

  it("finds every gap on its line, never across lines or nested brackets", () => {
    expect(findPlaceholders("Training on [date] at [time] in [U12] colours.")).toEqual([
      "[date]",
      "[time]",
    ]);
    expect(findPlaceholders("[Add\nhere]")).toEqual([]);
    expect(findPlaceholders("[[date]]")).toEqual(["[date]"]);
  });
});

describe("cleaning a draft", () => {
  it("the screenshot: the optional line goes and the sign-off is the tenant's academy", () => {
    const r = cleanDraftText(SCREENSHOT, ACADEMY);
    expect(r.remaining).toEqual([]);
    expect(r.text).not.toMatch(/\[|\]/);
    expect(r.text).not.toContain("Add any additional");
    expect(r.text.endsWith("Best regards,\nHawks Academy")).toBe(true);
    // No double gap where the line was.
    expect(r.text).not.toMatch(/\n{3,}/);
  });

  it("without an academy name the sign-off placeholder line is dropped, never shipped", () => {
    const r = cleanDraftText(SCREENSHOT, { academyName: null });
    expect(r.remaining).toEqual([]);
    expect(r.text).not.toContain("[");
    expect(r.text.endsWith("Best regards,")).toBe(true);
  });

  it("an academy filler mid-sentence becomes the name; a sign-off filler only near the end", () => {
    expect(cleanDraftText("Welcome to [Academy name] this season!", ACADEMY)).toEqual({
      text: "Welcome to Hawks Academy this season!",
      remaining: [],
    });
    // "[Your name]" on its own line high up is not a sign-off: the line goes.
    const r = cleanDraftText(
      "[Your name]\nHello all,\nSee you Saturday.\n\nThanks,\n[Your name]",
      ACADEMY,
    );
    expect(r.text).toBe("Hello all,\nSee you Saturday.\n\nThanks,\nHawks Academy");
  });

  it("a gap in the middle of a sentence is reported, not stripped", () => {
    const r = cleanDraftText("Training moves to [date] at [time].\nSee you there.", ACADEMY);
    expect(r.remaining).toEqual(["[date]", "[time]"]);
    expect(r.text).toContain("[date]");
    // A label with its gap is a sentence with a gap too.
    expect(cleanDraftText("Date: [date]", ACADEMY).remaining).toEqual(["[date]"]);
  });

  it("bulleted optional lines go with their bullet", () => {
    const r = cleanDraftText(
      "Reminders:\n- Bring water\n- [Add more reminders]\n• [Optional]",
      ACADEMY,
    );
    expect(r).toEqual({ text: "Reminders:\n- Bring water", remaining: [] });
  });

  it("clean text passes unchanged, legitimate brackets included", () => {
    const text = "Dear families,\n\nThe [U12] squad trains on Saturday at 9:00.\n\nHawks Academy";
    expect(cleanDraftText(text, ACADEMY)).toEqual({ text, remaining: [] });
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

  it("resolveBlocks drops a draft that still has a gap (defence in depth)", () => {
    const gap = resolveBlocks([draft("Update", "Training on [date].")], {}, new Handles(), [], {
      drafts: true,
    });
    expect(gap).toEqual({ blocks: [], dropped: 1 });
    const ok = resolveBlocks([draft("Update", "Training on Saturday.")], {}, new Handles(), [], {
      drafts: true,
    });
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
