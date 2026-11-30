import type { BlockInput } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { Handles } from "../../chat/functions/handles.function";
import { resolveBlocks } from "../../chat/functions/blocks.function";
import {
  cleanDraftBlocks,
  cleanDraftText,
  draftAcademyName,
  findPlaceholders,
} from "../functions/draft-placeholders.function";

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
    // Nested brackets are one gap, reported whole.
    expect(findPlaceholders("[[date]]")).toEqual(["[[date]]"]);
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

/** Every square-bracket lookalike pair (Unicode Ps / Pe), as the model might write it. */
const LOOKALIKES: [string, string][] = [
  ["［", "］"], // full-width: NFKC folds to []
  ["﹇", "﹈"], // vertical presentation form: NFKC folds to []
  ["【", "】"],
  ["︻", "︼"], // vertical form of 【】
  ["⟦", "⟧"],
  ["〔", "〕"],
  ["﹝", "﹞"], // small form of 〔〕
  ["︹", "︺"], // vertical form of 〔〕
  ["〖", "〗"],
  ["︗", "︘"], // vertical form of 〖〗
  ["〘", "〙"],
  ["〚", "〛"],
  ["⁅", "⁆"],
  ["⦋", "⦌"],
  ["⦍", "⦎"],
  ["⦏", "⦐"],
  ["⦗", "⦘"],
  ["⟬", "⟭"],
  ["⸢", "⸣"],
  ["⸤", "⸥"],
  ["⹕", "⹖"], // square bracket with stroke (U+2E55 / 2E56)
  ["⹗", "⹘"], // square bracket with double stroke (U+2E57 / 2E58)
  ["⎡", "⎤"], // tall bracket pieces, upper corners (U+23A1 / 23A4)
  ["⎢", "⎥"], // extensions (U+23A2 / 23A5)
  ["⎣", "⎦"], // lower corners (U+23A3 / 23A6)
];

describe("normalised text and bracket lookalikes", () => {
  it("NFKC first: a full-width span is the same gap, in canonical form", () => {
    expect(findPlaceholders("Hello ［Child’s name］, see you.")).toEqual(["[Child’s name]"]);
    expect(cleanDraftText("Welcome to ［Academy name］!", ACADEMY)).toEqual({
      text: "Welcome to Hawks Academy!",
      remaining: [],
    });
  });

  it("every lookalike pair is a gap in a sentence, and a line of only one goes", () => {
    for (const [o, c] of LOOKALIKES) {
      const pair = `${o}${c}`;
      expect(findPlaceholders(`Meet at ${o}Venue${c} at 9.`), pair).toEqual(["[Venue]"]);
      expect(cleanDraftText(`Meet at ${o}Venue${c} at 9.`, ACADEMY).remaining, pair).toEqual([
        "[Venue]",
      ]);
      expect(
        cleanDraftText(`Dear families,\n- ${o}Add reminders here${c}\nSee you.`, NO_ACADEMY),
        pair,
      ).toEqual({ text: "Dear families,\nSee you.", remaining: [] });
      expect(cleanDraftText(`Thanks,\n${o}Your Academy Team${c}`, ACADEMY).text, pair).toBe(
        "Thanks,\nHawks Academy",
      );
    }
  });

  it("mixed and nested lookalikes are one gap", () => {
    expect(findPlaceholders("On 【[date]】 we train.")).toEqual(["[[date]]"]);
    expect(findPlaceholders("On [date】 we train.")).toEqual(["[date]"]);
  });

  it("quotation corner brackets and ceiling / floor signs are not square brackets", () => {
    // 「」 and 『』 quote in Chinese and Japanese (also from half-width ｢｣ through NFKC); ⌈⌉ ⌊⌋ are maths.
    for (const text of [
      "教练说「周六训练」。",
      "コーチは『土曜日に練習』と言った。",
      "Coach said ｢Saturday｣.",
      "Round ⌈x⌉ up and ⌊y⌋ down.",
    ]) {
      expect(findPlaceholders(text), text).toEqual([]);
      expect(cleanDraftText(text, ACADEMY), text).toEqual({ text, remaining: [] });
    }
  });

  it("the academy name never carries a lookalike bracket", () => {
    expect(draftAcademyName("Hawks 【Elite】 ⟦Academy⟧")).toBe("Hawks Elite Academy");
    expect(draftAcademyName("Hawks ［Elite］")).toBe("Hawks Elite");
  });
});

describe("the draft comes back as written", () => {
  it("text with no gap is returned unchanged, symbols and no-break spaces included", () => {
    for (const text of [
      "40 m² — bring ½ litre of water… Ready ? ™",
      "Prêt\u00a0? Rendez-vous samedi\u202f! À 9\u00a0h.",
      "Ｕ１２ training at 9:00 ﬁeld 2, ① then ②.",
      "Café, cafe\u0301 and 한글 stay as typed.",
    ]) {
      expect(cleanDraftText(text, ACADEMY), text).toEqual({ text, remaining: [] });
      expect(cleanDraftText(text, NO_ACADEMY), text).toEqual({ text, remaining: [] });
    }
  });

  it("only a filled filler or a dropped line changes; the rest stays as written", () => {
    expect(cleanDraftText("Bienvenue à ［Academy name］\u00a0! ½ litre…", ACADEMY)).toEqual({
      text: "Bienvenue à Hawks Academy\u00a0! ½ litre…",
      remaining: [],
    });
    expect(
      cleanDraftText("40 m² — water™\n- 【Add reminders here】\nPrêt\u00a0?", NO_ACADEMY),
    ).toEqual({ text: "40 m² — water™\nPrêt\u00a0?", remaining: [] });
    // A gap left is reported in canonical form; the text keeps the bracket as written.
    expect(cleanDraftText("Meet at ⹕Venue⹖ … ½", ACADEMY)).toEqual({
      text: "Meet at ⹕Venue⹖ … ½",
      remaining: ["[Venue]"],
    });
  });

  it("the academy name is used as written, without its brackets", () => {
    expect(draftAcademyName("Ｈawks ½ Academy™")).toBe("Ｈawks ½ Academy™");
    expect(cleanDraftText("Thanks,\n[Your Academy Team]", { academyName: "Ｈawks™" }).text).toBe(
      "Thanks,\nＨawks™",
    );
  });
});

describe("a lone bracket is a gap", () => {
  it("an [ never closed is reported with what follows it on its line", () => {
    expect(findPlaceholders("Hello [name, see you soon.\nThanks")).toEqual([
      "[name, see you soon.",
    ]);
    expect(cleanDraftText("Training at [time on Saturday.", ACADEMY)).toEqual({
      text: "Training at [time on Saturday.",
      remaining: ["[time on Saturday."],
    });
  });

  it("a ] never opened is reported with what comes before it on its line", () => {
    expect(findPlaceholders("See you\nat the venue] on Saturday.")).toEqual(["at the venue]"]);
    expect(cleanDraftText("Kick-off 17:00]", NO_ACADEMY).remaining).toEqual(["Kick-off 17:00]"]);
  });

  it("a lone lookalike, a bracket alone on a line and a long tail are gaps too", () => {
    expect(findPlaceholders("Meet at 【Venue on Saturday")).toEqual(["[Venue on Saturday"]);
    expect(findPlaceholders("Meet at Venue〕 on Saturday")).toEqual(["Meet at Venue]"]);
    expect(cleanDraftText("Dear families,\n[\nSee you.", NO_ACADEMY).remaining).toEqual(["["]);
    expect(cleanDraftText("Dear families,\n- ]\nSee you.", NO_ACADEMY).remaining).toEqual(["- ]"]);
    const long = `[${"x".repeat(100)}`;
    expect(findPlaceholders(long)).toEqual([long.slice(0, 40)]);
  });

  it("a span closed and an orphan on one line: the line stays, both are reported", () => {
    expect(cleanDraftText("[Update] see [date", ACADEMY).remaining).toEqual(["[Update]", "[date"]);
    expect(cleanDraftText("Dear all,\n[Note] ]\nBye.", NO_ACADEMY).remaining).toEqual([
      "[Note]",
      "[Note] ]",
    ]);
  });
});

describe("a dangling closing goes when there is no academy name", () => {
  const BODY = "Dear families,\n\nTraining is on Saturday at 9:00.";

  it("a closing alone at the end, with or without its comma, is dropped", () => {
    for (const closing of [
      "Best regards,",
      "Kind regards,",
      "Warm regards",
      "Regards,",
      "Best wishes,",
      "All the best,",
      "Yours sincerely,",
      "Sincerely,",
      "Cheers,",
      "Thanks,",
      "Many thanks,",
      "Thank you,",
      "مع أطيب التحيات،",
      "مع خالص التحية",
      "شكراً،",
      "С уважением,",
      "Спасибо,",
      "Cordialement,",
      "Saludos cordiales,",
      "Mit freundlichen Grüßen",
    ]) {
      expect(cleanDraftText(`${BODY}\n\n${closing}\n`, NO_ACADEMY), closing).toEqual({
        text: BODY,
        remaining: [],
      });
      // With an academy name nothing is dropped: the closing is the draft's own.
      expect(cleanDraftText(`${BODY}\n\n${closing}`, ACADEMY).text, closing).toBe(
        `${BODY}\n\n${closing}`,
      );
    }
  });

  it("a closing that is a sentence, or not at the end, stays", () => {
    for (const end of ["Thank you.", "Thanks for your support!", "Best regards from the coaches."])
      expect(cleanDraftText(`${BODY}\n\n${end}`, NO_ACADEMY).text, end).toBe(`${BODY}\n\n${end}`);
    const mid = "Best regards,\nSee you Saturday.";
    expect(cleanDraftText(mid, NO_ACADEMY).text).toBe(mid);
  });

  it("a filler under the closing goes first, then the closing it leaves dangling", () => {
    expect(cleanDraftText(`${BODY}\n\nKind regards,\n[Coach's name]`, NO_ACADEMY)).toEqual({
      text: BODY,
      remaining: [],
    });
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

  it("without an academy name the sign-off line is dropped, its dangling closing with it", () => {
    const r = cleanDraftText(SCREENSHOT, NO_ACADEMY);
    expect(r.remaining).toEqual([]);
    expect(r.text).not.toContain("[");
    // CTO, 27 Nov: no "Best regards," left hanging with nobody after it.
    expect(r.text).not.toContain("Best regards");
    expect(r.text.endsWith("Thank you for your support.")).toBe(true);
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
      const signOff = `See you Saturday.\nThanks,\n${filler}`;
      expect(cleanDraftText(signOff, ACADEMY), filler).toEqual({
        text: "See you Saturday.\nThanks,\nHawks Academy",
        remaining: [],
      });
      expect(cleanDraftText(signOff, NO_ACADEMY), filler).toEqual({
        text: "See you Saturday.",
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
