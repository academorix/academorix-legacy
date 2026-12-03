import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { AI_NOTICE_VERSION } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import ar from "../../../../assets/lang/ar.json";
import en from "../../../../assets/lang/en.json";
import ru from "../../../../assets/lang/ru.json";

/*
 * ACA-2872 r6 (CTO Idris, 30 Nov 2026, option c): the academy AI notice's "To whom" line
 * (`console.assistant.notice.to`, apps/academorix/docs/src/internal/policies/ai-consent-texts.md A9) names no model and has no
 * "if Academorix switches to it" clause, so it stays true however the model tiers change. Every
 * processor, place, hosting and no-training statement is word for word what it was; only the model
 * clause went. The text is versioned legal text, so the change is exactly one AI_NOTICE_VERSION
 * bump: an academy that accepted the old version re-accepts in Settings, AI (addendum decision D3).
 */

type Lang = "en" | "ar" | "ru";

const KEY = "console.assistant.notice.to";
const OLD_VERSION = "2026-11-23.1";
const NEW_VERSION = "2026-11-30.1";

/** The text in code at 2026-11-23.1 (ACA-2125 wording), verbatim: the baseline the new text is held to. */
const OLD: Record<Lang, string> = {
  en: "To whom: your data is hosted on Google Cloud in Doha, Qatar. To answer a request, the facts it needs are processed outside Qatar by Academorix's sub-processors: Anthropic (the Claude API) in the United States, or Amazon Bedrock (AWS, running the GLM-5 model) in the EU (Sweden), if Academorix switches to it. It is not used to train AI models.",
  ar: "إلى من: تُستضاف بياناتك على Google Cloud في الدوحة، قطر. وللإجابة عن الطلب، تُعالَج الحقائق التي يحتاجها خارج قطر لدى معالجين فرعيين لـ Academorix: Anthropic (واجهة Claude البرمجية) في الولايات المتحدة، أو Amazon Bedrock (من AWS، بنموذج GLM-5) في الاتحاد الأوروبي (السويد) إذا انتقلت Academorix إليه. ولا تُستخدم لتدريب نماذج الذكاء الاصطناعي.",
  ru: "Кому: ваши данные размещены в Google Cloud в Дохе, Катар. Чтобы ответить на запрос, нужные факты обрабатываются за пределами Катара субобработчиками Academorix: Anthropic (Claude API) в США или Amazon Bedrock (AWS, модель GLM-5) в ЕС (Швеция), если Academorix перейдёт на него. Данные не используются для обучения моделей ИИ.",
};

/** The two clauses that go, per language: the model, and the "if Academorix switches" condition. */
const MODEL_CLAUSE: Record<Lang, readonly [string, string]> = {
  en: [", running the GLM-5 model", ", if Academorix switches to it"],
  ar: ["، بنموذج GLM-5", " إذا انتقلت Academorix إليه"],
  ru: [", модель GLM-5", ", если Academorix перейдёт на него"],
};

const LANGS: readonly Lang[] = ["en", "ar", "ru"];
const CATALOGUES: Record<Lang, Record<string, unknown>> = { en, ar, ru };
const text = (lang: Lang): string => String(CATALOGUES[lang][KEY]);
/**
 * The catalogues that carry the notice. Russian has no native review recorded, so it carries no
 * legal or hosting text and its readers get the approved English (CTO ruling 29 Nov, i18n
 * `legalTexts`, ACA-2630): the r6 Russian words stay below as the record.
 */
const CARRYING: readonly Lang[] = ["en", "ar"];

/**
 * The brand in Arabic text (owner, 30 Nov 2026; the ACA-2947 brand sweep, 2 Dec 2026): «أكاديموريكس»
 * replaces the Latin "Academorix", the notice included (the name only, non-material: the version is
 * unchanged). The baselines stay verbatim; the word-for-word comparison renames them first.
 */
const renamed = (lang: Lang, s: string): string =>
  lang === "ar" ? s.replaceAll("لـ Academorix", "لأكاديموريكس") : s;

/**
 * The statements the owner and the guardians were told, per language. Each one is asserted in the
 * old baseline too, so a typo here fails before it can excuse a change in the catalogue.
 */
const PROTECTED: Record<Lang, readonly string[]> = {
  en: [
    "your data is hosted on Google Cloud in Doha, Qatar.",
    "processed outside Qatar by Academorix's sub-processors:",
    "Anthropic (the Claude API) in the United States,",
    "Amazon Bedrock (AWS",
    ") in the EU (Sweden)",
    "It is not used to train AI models.",
  ],
  ar: [
    "تُستضاف بياناتك على Google Cloud في الدوحة، قطر.",
    "تُعالَج الحقائق التي يحتاجها خارج قطر لدى معالجين فرعيين لـ Academorix:",
    "Anthropic (واجهة Claude البرمجية) في الولايات المتحدة،",
    "Amazon Bedrock (من AWS",
    ") في الاتحاد الأوروبي (السويد)",
    "ولا تُستخدم لتدريب نماذج الذكاء الاصطناعي.",
  ],
  ru: [
    "ваши данные размещены в Google Cloud в Дохе, Катар.",
    "обрабатываются за пределами Катара субобработчиками Academorix:",
    "Anthropic (Claude API) в США",
    "Amazon Bedrock (AWS",
    ") в ЕС (Швеция)",
    "Данные не используются для обучения моделей ИИ.",
  ],
};

/** A model name or a clause that ties the notice to one, in the script each catalogue uses. */
const NAMES_A_MODEL: Record<Lang, readonly RegExp[]> = {
  en: [
    /GLM/i,
    /Kimi/i,
    /MiniMax/i,
    /Qwen|DeepSeek|Llama|Mistral|Gemini|Nova/i,
    /\bGPT/i,
    /Sonnet|Opus|Haiku/i,
    /Z\.ai/i,
    /running the\b/i,
    /\bthe [A-Za-z0-9-]+ model\b/i,
    /switch(?:es)? to\b/i,
  ],
  ar: [/GLM|Kimi|MiniMax|Qwen|DeepSeek|GPT/i, /بنموذج/, /إذا انتقلت/],
  ru: [/GLM|Kimi|MiniMax|Qwen|DeepSeek|GPT/i, /модель/i, /перейд[её]т/i],
};

const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));

describe("the AI notice version is bumped once (ACA-2872 r6)", () => {
  it("the new version is in force", () => {
    expect(AI_NOTICE_VERSION).toBe(NEW_VERSION);
    expect(AI_NOTICE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d{1,4}$/);
  });

  it("moves one bump after 2026-11-23.1: a later date, the first version of that day", () => {
    const [oldDate = ""] = OLD_VERSION.split(".");
    const [newDate = "", n] = AI_NOTICE_VERSION.split(".");
    expect(newDate > oldDate).toBe(true);
    expect(n).toBe("1");
    expect(AI_NOTICE_VERSION).not.toBe(OLD_VERSION);
  });

  it("the source comment records the change and the one it replaces", () => {
    const src = readFileSync(
      join(ROOT, "packages/academorix/domain/src/core/assistant/assistant.ts"),
      "utf8",
    );
    const line = src.split("\n").find((l) => l.startsWith("export const AI_NOTICE_VERSION"));
    expect(line).toBeDefined();
    for (const re of NAMES_A_MODEL.en) expect(line, String(re)).not.toMatch(re);
    expect(src).toContain("// 2026-11-30.1 (ACA-2872 r6)");
    expect(src).toContain("// 2026-11-23.1 (ACA-2125");
  });
});

describe("the notice names no model (ACA-2872 r6)", () => {
  for (const lang of CARRYING)
    it(`${lang}: no model name, no 'running the ... model', no 'switches to it' clause`, () => {
      for (const re of NAMES_A_MODEL[lang]) expect(text(lang), String(re)).not.toMatch(re);
    });

  it("the guard catches the old text in every language", () => {
    for (const lang of LANGS)
      expect(
        NAMES_A_MODEL[lang].some((re) => re.test(OLD[lang])),
        lang,
      ).toBe(true);
  });

  it("Claude appears only as the processor's API, never as a model", () => {
    expect(text("en").replace("Anthropic (the Claude API)", "")).not.toMatch(/Claude/);
    expect(OLD.ru).toContain("Anthropic (Claude API)");
    expect(CATALOGUES.ru[KEY]).toBeUndefined();
    expect(text("ar").replace("Anthropic (واجهة Claude البرمجية)", "")).not.toMatch(/Claude/);
  });
});

describe("every processor, place, hosting and no-training statement is word for word (ACA-2872 r6)", () => {
  for (const lang of LANGS)
    it(`${lang}: each protected statement is in the old text, and in the new one where carried`, () => {
      for (const part of PROTECTED[lang]) expect(OLD[lang], `old ${lang}: ${part}`).toContain(part);
      for (const part of CARRYING.includes(lang) ? PROTECTED[lang] : [])
        expect(text(lang), `new ${lang}: ${part}`).toContain(renamed(lang, part));
    });

  for (const lang of CARRYING)
    it(`${lang}: the new text is the old text with the two model clauses removed, nothing else`, () => {
      const [model, switches] = MODEL_CLAUSE[lang];
      const old = OLD[lang];
      expect(old).toContain(model);
      expect(old).toContain(switches);
      expect(text(lang)).toBe(renamed(lang, old.replace(model, "").replace(switches, "")));
    });
});

describe("every locale that must carry the key has it (ACA-2872 r6)", () => {
  const dir = join(ROOT, "packages/figentra/i18n/assets/lang");
  const carrying = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .filter((f) => {
      const c: Record<string, unknown> = JSON.parse(readFileSync(join(dir, f), "utf8"));
      return KEY in c;
    })
    .map((f) => f.replace(/\.json$/, ""))
    .sort();

  it("en and ar carry the new text as a non-empty string", () => {
    for (const lang of CARRYING) expect(text(lang).length, lang).toBeGreaterThan(100);
  });

  it("only en and ar carry it: ru and the newer languages fall back to English for a hosting text", () => {
    // ACA-2125 (data-hosting-claims.test.ts): a translation of a text that says where data is hosted
    // waits for a native reader, so a newer catalogue must not hold the old words (or new ones). ru
    // has no native review recorded (CTO ruling 29 Nov), so it falls back as well (ACA-2630).
    expect(carrying).toEqual(["ar", "en"]);
  });

  it("the fallback list still names the key, so the coverage check expects it to be absent", () => {
    const cfg: { fallbackToEnglish: { keys: string[] } } = JSON.parse(
      readFileSync(join(ROOT, "packages/figentra/i18n/check.config.json"), "utf8"),
    );
    expect(cfg.fallbackToEnglish.keys).toContain(KEY);
  });
});
