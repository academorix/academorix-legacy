import { describe, expect, it } from "vitest";

import {
  ASSISTANT_SENSITIVE_WORDS,
  assistantKpiChange,
  assistantRecordTarget,
  assistantStudioTarget,
  assistantToolKey,
  groupAssistantBlocks,
  isSafeAssistantRecordId,
  ASSISTANT_SENSITIVE_STEMS_AR,
  isSensitiveAssistantKey,
  normaliseArabic,
  isSensitiveAssistantText,
} from "../assistant-view";

/* The assistant's answer view rules shared by the console and the mobile app. */

describe("assistantToolKey", () => {
  it("maps known tools and folds the UI tools into one name", () => {
    expect(assistantToolKey("my_teams")).toBe("assistant.tool.my_teams");
    expect(assistantToolKey("send_guardian_note")).toBe("assistant.tool.send_guardian_note");
    expect(assistantToolKey("navigate")).toBe("assistant.tool.ui_action");
    expect(assistantToolKey("switch_scope")).toBe("assistant.tool.ui_action");
  });

  it("reads an unknown name, an empty name and an inherited property as a generic lookup", () => {
    expect(assistantToolKey("nope")).toBe("assistant.tool.other");
    expect(assistantToolKey("")).toBe("assistant.tool.other");
    expect(assistantToolKey("toString")).toBe("assistant.tool.other");
    expect(assistantToolKey("__proto__")).toBe("assistant.tool.other");
  });
});

describe("assistantRecordTarget", () => {
  it("names the screen for a known kind; an event opens as a session", () => {
    expect(assistantRecordTarget({ kind: "athlete", id: "ath_1" })).toEqual({
      type: "athlete",
      id: "ath_1",
    });
    expect(assistantRecordTarget({ kind: "event", id: "evt_1" })?.type).toBe("session");
    expect(assistantRecordTarget({ kind: "session", id: "evt_1" })?.type).toBe("session");
    expect(assistantRecordTarget({ kind: "team", id: "team_1" })?.type).toBe("team");
    expect(assistantRecordTarget({ kind: "invoice", id: "inv_1" })?.type).toBe("invoice");
    expect(assistantRecordTarget({ kind: "board", id: "brd_1" })?.type).toBe("board");
  });

  it("has no target for a booking, a tool, an empty or unsafe id, or an inherited name", () => {
    expect(assistantRecordTarget({ kind: "booking", id: "bkg_1" })).toBeNull();
    expect(assistantRecordTarget({ kind: "tool", id: "my_teams" })).toBeNull();
    expect(assistantRecordTarget({ kind: "event", id: "" })).toBeNull();
    expect(assistantRecordTarget({ kind: "athlete", id: "../safety/x" })).toBeNull();
    expect(assistantRecordTarget({ kind: "athlete", id: "a".repeat(65) })).toBeNull();
    expect(assistantRecordTarget({ kind: "toString", id: "x" })).toBeNull();
  });

  it("accepts only ids made of letters, digits, underscore and hyphen", () => {
    expect(isSafeAssistantRecordId("evt_1-A")).toBe(true);
    expect(isSafeAssistantRecordId("a/b")).toBe(false);
    expect(isSafeAssistantRecordId("")).toBe(false);
  });
});

describe("assistantStudioTarget", () => {
  it("opens the board; the instruction is only checked, never returned", () => {
    expect(assistantStudioTarget({ kind: "board", id: "brd_1" }, "  Add a 4v4 rondo ")).toEqual({
      type: "board",
      id: "brd_1",
    });
  });

  it("has no target for another kind, an unsafe id or an empty instruction", () => {
    expect(assistantStudioTarget({ kind: "session", id: "evt_1" }, "Add a rondo")).toBeNull();
    expect(assistantStudioTarget({ kind: "board", id: "../x" }, "Add a rondo")).toBeNull();
    expect(assistantStudioTarget({ kind: "board", id: "brd_1" }, "   ")).toBeNull();
  });
});

describe("groupAssistantBlocks", () => {
  const item = (kind: string, id: string, label = "") => ({ kind, id, label });

  it("groups consecutive figures, keeps other blocks in order and sets sources apart", () => {
    const blocks = [
      { kind: "kpi", label: "a" },
      { kind: "kpi", label: "b" },
      { kind: "trend", label: "t" },
      { kind: "kpi", label: "c" },
      { kind: "source", items: [item("tool", "my_teams")] },
    ];
    const { groups, sources, pages } = groupAssistantBlocks(blocks);
    expect(groups.map((g) => g.map((b) => b.kind))).toEqual([["kpi", "kpi"], ["trend"], ["kpi"]]);
    expect(sources).toEqual(["my_teams"]);
    expect(pages).toEqual([]);
  });

  it("lists each tool once, drops empty names and keeps http(s) web pages once", () => {
    const { groups, sources, pages } = groupAssistantBlocks([
      {
        kind: "source",
        items: [
          item("tool", "my_teams"),
          item("tool", "my_teams"),
          item("tool", "", "Label only"),
          item("tool", ""),
          item("web", "https://example.com/a", "A"),
          item("web", "https://example.com/a", "A again"),
          item("web", "javascript:alert(1)", "Bad"),
          item("web", "http://example.com/b"),
        ],
      },
    ]);
    expect(groups).toEqual([]);
    expect(sources).toEqual(["my_teams", "Label only"]);
    expect(pages).toEqual([
      { url: "https://example.com/a", label: "A" },
      { url: "http://example.com/b", label: "http://example.com/b" },
    ]);
  });

  it("handles no blocks", () => {
    expect(groupAssistantBlocks([])).toEqual({ groups: [], sources: [], pages: [] });
  });
});

describe("assistantKpiChange", () => {
  it("gives a direction and the signed number", () => {
    expect(assistantKpiChange(3)).toEqual({ direction: "up", delta: 3 });
    expect(assistantKpiChange(-2.5)).toEqual({ direction: "down", delta: -2.5 });
    expect(assistantKpiChange(0)).toEqual({ direction: "neutral", delta: 0 });
  });

  it("has nothing for a missing or non-finite change", () => {
    expect(assistantKpiChange(undefined)).toBeNull();
    expect(assistantKpiChange(Number.NaN)).toBeNull();
    expect(assistantKpiChange(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("sensitive words", () => {
  it("refuses medical, safeguarding and welfare key names by substring", () => {
    for (const key of [
      "medicalNote",
      "allergies",
      "injuryType",
      "concerns",
      "safeguardingLead",
      "caseId",
      "incident",
      "disclosure",
      "diagnosis",
      "healthStatus",
      "condition",
      "clearanceDate",
      "welfare",
      "safety",
      "wellbeing",
      "MEDICAL",
    ])
      expect(isSensitiveAssistantKey(key), key).toBe(true);
    for (const key of ["label", "name", "kind", "recordId", "teamName"])
      expect(isSensitiveAssistantKey(key), key).toBe(false);
  });

  it("refuses the same words in free text, on word boundaries", () => {
    for (const text of [
      "Omar – injury update",
      "Medical clearance for Sara",
      "Allergies list",
      "A safeguarding concern",
      "New cases this week",
      "Health check",
      "his condition",
      "Welfare visit",
    ])
      expect(isSensitiveAssistantText(text), text).toBe(true);
    for (const text of ["Casey", "Casey's team", "U10 Boys", "Today's sessions", "Showcase night"])
      expect(isSensitiveAssistantText(text), text).toBe(false);
  });

  it("holds one list: every word is caught by both checks", () => {
    for (const word of ASSISTANT_SENSITIVE_WORDS) {
      const w = word.replace("*", "");
      expect(isSensitiveAssistantKey(w), w).toBe(true);
      expect(isSensitiveAssistantText(`about ${w} today`), w).toBe(true);
    }
  });

  it("keeps the stricter rule: the union of both apps' words, plural endings included", () => {
    expect(isSensitiveAssistantText("clearances")).toBe(true);
    expect(isSensitiveAssistantText("welfares")).toBe(true);
    expect(isSensitiveAssistantText("incidents")).toBe(true);
  });
});

describe("the refusal list reads Arabic too (lead F68)", () => {
  const sensitive = [
    "تقرير طبي لللاعب", // a medical report
    "الحالة الصحية", // the health condition
    "إصابة في الركبة", // a knee injury
    "وبالإصابات", // with prefixes
    "بلاغ حماية الطفل", // a child-protection report
    "ملاحظات عن السلامة", // notes on safety
    "تَشْخِيص", // with diacritics
    "حساسيّة", // allergy, shadda
    "حساسیت", // Persian spelling
    "ﻋﻼج", // presentation forms
    "ـطـبـي", // with tatweel
  ];
  const fine = ["عمر", "أحمد العلي", "فاطمة", "جدول التمرين", "موعد المباراة", "Omar Ali"];

  it("refuses Arabic medical and safeguarding talk, however it is spelled", () => {
    for (const text of sensitive) {
      expect(isSensitiveAssistantText(text), text).toBe(true);
      expect(isSensitiveAssistantKey(text), text).toBe(true);
    }
  });

  it("reads presentation forms (they only become letters after normalising), even with no base letter", () => {
    // "طبي" and "حساسية" written entirely in presentation forms (U+FB50 to U+FEFF), no base letter.
    const medical = "\uFEC1\uFE8F\uFEF1";
    const allergy = "\uFEA1\uFEB1\uFE8D\uFEB1\uFEF1\uFE93";
    for (const text of [medical, allergy]) {
      expect(/[\u0600-\u06FF\u0750-\u077F]/.test(text), text).toBe(false);
      expect(isSensitiveAssistantText(text), text).toBe(true);
      expect(isSensitiveAssistantKey(text), text).toBe(true);
    }
  });

  it("covers the case, concern, medical and welfare nouns the first list missed", () => {
    for (const text of [
      "قضية الطفل", // a case
      "قضايا مفتوحة", // cases
      "لدينا مخاوف", // we have concerns
      "قلقنا على اللاعب", // our concern
      "واقعة في الملعب", // an incident
      "نُقل إلى المستشفى", // taken to hospital
      "موعد العيادة", // the clinic
      "إسعاف أولي", // first aid
      "ارتجاج", // concussion
      "لقاح الحصبة", // measles vaccine
      "رفاهية اللاعبين", // players' welfare
      "العافية", // wellbeing
      "جراحة الركبة", // knee surgery
    ]) {
      expect(isSensitiveAssistantText(text), text).toBe(true);
    }
  });

  it("matches a feminine-ending word that takes a suffix (teh instead of the ending)", () => {
    for (const text of ["سلامتك", "حالتي", "صحتها", "إصابتهم", "حمايتنا", "رعايتكم"]) {
      expect(isSensitiveAssistantText(text), text).toBe(true);
      expect(isSensitiveAssistantKey(text), text).toBe(true);
    }
  });

  it("refuses the plurals: the sound -at plurals and the broken ones (lead Z3b)", () => {
    const plurals = [
      "حالات", // cases
      "حوادث", // incidents
      "أمراض", // illnesses
      "أطباء", // doctors
      "جروح", // wounds
      "شكاوى", // complaints
      "وقائع", // incidents
      "عقاقير", // drugs
      "عيادات", // clinics
      "جراحات", // surgeries
      "أعراض", // symptoms
      "مصابين", // injured people
      "كسور", // fractures
      "مستشفيات", // hospitals
      "إصابات", // injuries
      "أدوية", // medicines
    ];
    for (const text of plurals) {
      expect(isSensitiveAssistantText(text), text).toBe(true);
      expect(isSensitiveAssistantKey(text), text).toBe(true);
      // Also with a prefix (and, "وال"), as they appear in a sentence.
      expect(isSensitiveAssistantText(`عن ${"وال" + text}`), text).toBe(true);
    }
  });

  it("every stem that ends in the feminine ending also matches its -at plural", () => {
    for (const stem of ASSISTANT_SENSITIVE_STEMS_AR) {
      if (!stem.endsWith("\u0647")) continue;
      const plural = `${stem.slice(0, -1)}\u0627\u062A`;
      expect(isSensitiveAssistantText(plural), plural).toBe(true);
    }
  });

  it("reads through zero-width and bidi marks inside a word (follow-up 3)", () => {
    for (const text of [
      "ح\u200Cساسي",
      "إصا\u200Fبة",
      "ط\u200Dبي",
      "ط\u061Cبي",
      "\u200Fعلاج\u200F",
    ]) {
      expect(isSensitiveAssistantText(text), text).toBe(true);
      expect(isSensitiveAssistantKey(text), text).toBe(true);
    }
  });

  it("reads Persian and the Arabic gaps (follow-ups 2 and 6)", () => {
    for (const text of [
      "گزارش پزشکی", // medical report
      "آسیب دیدگی", // injury
      "درمان", // treatment
      "بیماری‌ها", // illnesses (ZWNJ)
      "سلامت", // health
      "بیمارستان", // hospital
      "داروها", // medicines
      "اورژانس", // emergency
      "طوارئ", // emergency
      "كسر في الساق", // a fracture
      "ارتجاج", // concussion
      "تنمر", // bullying
      "مستشفى", // hospital
      "طبيب الفريق", // the team doctor
      "ممرضة", // nurse
      "الدواء", // the medicine
    ]) {
      expect(isSensitiveAssistantText(text), text).toBe(true);
    }
  });

  it("free text matches on words: ordinary words that contain a stem pass (follow-ups 4 and 5)", () => {
    for (const text of [
      "تطبيق", // app
      "دوام", // working hours
      "محادثة", // conversation
      "صحيح", // correct
      "طبيعة", // nature
      "طبيعي", // natural
      "أصابع", // fingers
      "تطبيق الجدول", // the schedule app
      "عمر أحمد", // names
    ]) {
      expect(isSensitiveAssistantText(text), text).toBe(false);
    }
  });

  it("free text still refuses real words with ordinary prefixes and suffixes", () => {
    for (const text of [
      "الطبية",
      "وبالإصابات",
      "حالاتهم",
      "للطبيب",
      "بالمستشفى",
      "وسلامتهم",
      "رعايتك",
    ]) {
      expect(isSensitiveAssistantText(text), text).toBe(true);
    }
  });

  it("a plural and then a pronoun is one word: their injuries, her reports, their cases (check-4)", () => {
    const forms: Record<string, string[]> = {
      injury: ["إصابات", "إصابتهم", "إصاباتهم", "إصاباتها", "الإصاباتهم", "وإصاباتنا"],
      report: ["بلاغات", "بلاغتهم", "بلاغاتهم", "بلاغاتها", "ببلاغاتكم"],
      case: ["حالات", "حالتهم", "حالاتهم", "حالاتها", "حالاتنا"],
    };
    for (const [, words] of Object.entries(forms))
      for (const w of words) {
        expect(isSensitiveAssistantText(w), w).toBe(true);
        expect(isSensitiveAssistantText(`عن ${w} اليوم`), w).toBe(true);
        expect(isSensitiveAssistantText(`${w}.`), w).toBe(true);
        expect(isSensitiveAssistantText(`ل${w}`), w).toBe(true);
      }
  });

  it("the plural-plus-pronoun suffix does not turn the promised ordinary words into refusals", () => {
    for (const w of ["تطبيق", "دوام", "محادثة", "صحيح", "طبيعة", "أصابع"])
      expect(isSensitiveAssistantText(`عن ${w} اليوم`), w).toBe(false);
  });

  it("patient, disorder, injured (a person) and the Persian plural and safety are refused (check-4 coverage)", () => {
    for (const w of ["مريض", "مريضه", "اضطراب", "اضطرابات", "مصدوم", "بیماران", "بیمار", "ایمنی"]) {
      expect(isSensitiveAssistantText(w), w).toBe(true);
      expect(isSensitiveAssistantText(`درباره ${w} امروز`), w).toBe(true);
    }
  });

  it("a surname that is itself a listed word stays refused (the accepted cost, follow-up 4)", () => {
    expect(isSensitiveAssistantText("محمد سلامة")).toBe(true);
  });

  it("keys stay broad: a stem anywhere in a key refuses it", () => {
    expect(isSensitiveAssistantKey("تطبيق")).toBe(true);
  });

  it("lets ordinary Arabic names and schedule words through", () => {
    for (const text of fine) {
      expect(isSensitiveAssistantText(text), text).toBe(false);
      expect(isSensitiveAssistantKey(text), text).toBe(false);
    }
  });

  it("the stems are written already normalised, so every one matches itself", () => {
    for (const stem of ASSISTANT_SENSITIVE_STEMS_AR) {
      expect(normaliseArabic(stem), stem).toBe(stem);
      expect(isSensitiveAssistantText(`عن ${stem} اليوم`), stem).toBe(true);
    }
  });

  it("normalises hamza, maqsura, marbuta, Persian letters, marks and tatweel", () => {
    expect(normaliseArabic("أإآ")).toBe("ااا");
    expect(normaliseArabic("ىی")).toBe("يي");
    expect(normaliseArabic("ة")).toBe("ه");
    expect(normaliseArabic("ک")).toBe("ك");
    expect(normaliseArabic("طِـبِّـي")).toBe("طبي");
  });

  it("the English behaviour is unchanged", () => {
    expect(isSensitiveAssistantText("Omar – injury update")).toBe(true);
    expect(isSensitiveAssistantText("Casey and Showcase")).toBe(false);
  });

  it("a long run of Arabic prefix letters cannot stall the gate (the pattern is bounded, check-2 must-fix)", () => {
    const timed = (text: string) => {
      const started = performance.now();
      const hit = isSensitiveAssistantText(text);
      return { hit, ms: performance.now() - started };
    };
    // Before the bound, 42 "ل" then a letter that does not match took about 39 seconds.
    for (const run of [
      "ل".repeat(42) + "x",
      "ل".repeat(60) + "x",
      "ول".repeat(40) + "ز",
      "ب".repeat(500) + "ز",
    ]) {
      const { hit, ms } = timed(run);
      expect(hit).toBe(false);
      expect(ms, run.slice(0, 8)).toBeLessThan(50);
    }
    // A long ordinary Arabic text is read in linear time, and a listed word at its end is still found.
    const long = "ذهبنا إلى الملعب اليوم ".repeat(1500);
    const plain = timed(long);
    expect(plain.hit).toBe(false);
    expect(plain.ms).toBeLessThan(500);
    expect(isSensitiveAssistantText(`${long} عن الإصابات`)).toBe(true);
  });

  it("two or three stacked prefixes still read as the word (the bound does not lose real forms)", () => {
    for (const w of ["وبالإصابات", "وللطبيب", "فبالمستشفى", "والإصابة"])
      expect(isSensitiveAssistantText(`عن ${w} اليوم`), w).toBe(true);
  });
});
