import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AI_CONSENT_TEXT_VERSION,
  AI_NOTICE_VERSION,
  CONSENT_CENTER_LABELS,
  consentGrantCurrent,
  consentTextVersion,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import ar from "../../../../assets/lang/ar.json";
import en from "../../../../assets/lang/en.json";
import ru from "../../../../assets/lang/ru.json";

/*
 * ACA-2872 r7 (owner-approved, relayed by the CTO, 30 Nov 2026): the guardian's and the adult
 * athlete's AI consent descriptions (`mobile.safety.consentKind.ai.description` and
 * `.descriptionSelf`, apps/academorix/docs/src/internal/policies/ai-consent-texts.md A2 and A2a) lose the stale ", if Academorix
 * switches to it" clause, the same correction r6 made to the academy notice
 * (ai-notice-model-neutral.test.ts). Neither text named a model, so that clause is the only thing
 * that goes. Every processor, place, hosting and no-training statement is word for word what it
 * was. The texts are versioned consent wording, so the change is exactly one AI_CONSENT_TEXT_VERSION
 * bump: a yes given to the old words is "ask again" through the existing mechanism, which this
 * change does not touch.
 */

type Lang = "en" | "ar" | "ru";

const KEYS = [
  "mobile.safety.consentKind.ai.description",
  "mobile.safety.consentKind.ai.descriptionSelf",
] as const;
type Key = (typeof KEYS)[number];

const OLD_VERSION = "2026-11-23.1";
/**
 * 2026-11-30.1 was r7 on development; the 22d integration (ACA-2630) carries r7 and the ACA-2499
 * match video passage together, one more bump the same day: a yes to either earlier text asks again.
 */
const R7_VERSION = "2026-11-30.1";
const PAIR_VERSION = "2026-11-30.2";
/**
 * 2026-12-03.1 (ACA-3137, the owner-signed interim EU hosting package of 3 Dec 2026, FIG-88, part 4
 * row 8): the r7 text with the location words changed, "which processes it in Sweden and the United
 * States" for "outside Qatar", hosting on Hetzner in Helsinki, Finland, for now, and the
 * match passage's "outside Qatar in the same way" now "in the same way". A yes to 2026-11-30.2 asks
 * again.
 */
const NEW_VERSION = "2026-12-09.1"; // Hetzner pack C4 (ACA-4070)

/** The guardian's text in code at 2026-11-23.1 (ACA-2125 wording), verbatim: the baseline. */
const OLD_GUARDIAN: Record<Lang, string> = {
  en: "Your child's first name, age, teams, squad role and shirt number, attendance and register status, assessment results, and your session balances and invoice lines may be sent to Academorix AI, outside Qatar: Anthropic's Claude API in the United States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it. The data itself is hosted on Google Cloud in Doha, Qatar. It drafts briefs and suggestions for coaches, and answers you read directly in the app. Never medical, safeguarding or message records, and never used to train AI.",
  ar: "قد يُرسَل الاسم الأول لطفلك وعمره وفرقه ودوره في الفريق ورقم قميصه وحضوره وحالته في سجل الحضور ونتائج تقييماته، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء Academorix الاصطناعي خارج قطر: واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon Bedrock في الاتحاد الأوروبي (السويد) إذا انتقلت Academorix إليه. وتُستضاف البيانات نفسها على Google Cloud في الدوحة، قطر. يصوغ موجزات واقتراحات للمدرّبين، وإجابات تقرؤها مباشرة في التطبيق. لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء الاصطناعي.",
  ru: "Имя ребёнка, возраст, команды, роль в составе и номер на футболке, посещаемость и отметки в журнале, результаты оценок, а также ваш остаток занятий и позиции счетов могут передаваться ИИ Academorix за пределы Катара: в Claude API компании Anthropic в США или, если Academorix перейдёт на него, в Amazon Bedrock в ЕС (Швеция). Сами данные размещены в Google Cloud в Дохе, Катар. ИИ готовит сводки и рекомендации для тренеров и ответы, которые вы читаете прямо в приложении. Никогда — медицинские записи, записи о защите детей или сообщения, и никогда для обучения ИИ.",
};

/** The adult athlete's own text in code at 2026-11-23.1, verbatim: the baseline. */
const OLD_SELF: Record<Lang, string> = {
  en: "Your first name, age, teams, squad role and shirt number, attendance and register status, assessment results, and your session balances and invoice lines may be sent to Academorix AI, outside Qatar: Anthropic's Claude API in the United States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Your data itself is hosted on Google Cloud in Doha, Qatar. It drafts briefs and suggestions for your coaches, and answers you read directly in the app. Never medical, safeguarding or message records, and never used to train AI.",
  ar: "قد يُرسَل اسمك الأول وعمرك وفرقك ودورك في الفريق ورقم قميصك وحضورك وحالتك في سجل الحضور ونتائج تقييماتك، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء Academorix الاصطناعي خارج قطر: واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon Bedrock في الاتحاد الأوروبي (السويد) إذا انتقلت Academorix إليه. وتُستضاف بياناتك نفسها على Google Cloud في الدوحة، قطر. يصوغ موجزات واقتراحات لمدرّبيك، وإجابات تقرؤها مباشرة في التطبيق. لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء الاصطناعي.",
  ru: "Ваше имя, возраст, команды, роль в составе и номер на футболке, посещаемость и отметки в журнале, результаты оценок, а также ваш остаток занятий и позиции счетов могут передаваться ИИ Academorix за пределы Катара: в Claude API компании Anthropic в США или, если Academorix перейдёт на него, в Amazon Bedrock в ЕС (Швеция). Сами ваши данные размещены в Google Cloud в Дохе, Катар. ИИ готовит сводки и рекомендации для ваших тренеров и ответы, которые вы читаете прямо в приложении. Никогда — медицинские записи, записи о защите детей или сообщения, и никогда для обучения ИИ.",
};

const OLD: Record<Key, Record<Lang, string>> = {
  "mobile.safety.consentKind.ai.description": OLD_GUARDIAN,
  "mobile.safety.consentKind.ai.descriptionSelf": OLD_SELF,
};

/** The one clause that goes, per language (the Russian one includes its own two commas). */
const SWITCH_CLAUSE: Record<Lang, string> = {
  en: " if Academorix switches to it",
  ar: " إذا انتقلت Academorix إليه",
  ru: ", если Academorix перейдёт на него,",
};

const LANGS: readonly Lang[] = ["en", "ar", "ru"];
/**
 * The catalogues that carry the consent texts. Russian has no native review recorded, so it carries
 * no consent text and its readers get the approved English (CTO ruling 29 Nov, i18n `legalTexts`;
 * services/care/safety/src/__tests__/consent-text.test.ts): the r7 Russian words stay below as the record.
 */
const CARRYING: readonly Lang[] = ["en", "ar"];
/** The ACA-2499 match video passage follows the r7 text, in each carrying catalogue. */
const MATCH_PASSAGE_MARK: Record<Lang, string> = {
  en: " If your academy turns it on, Academorix AI can also answer",
  ar: "«تحليل الفيديو»",
  ru: "",
};
const CATALOGUES: Record<Lang, Record<string, unknown>> = { en, ar, ru };
const text = (lang: Lang, key: Key): string => String(CATALOGUES[lang][key]);

/**
 * The AI's Arabic name (owner, 2 Dec 2026, FIG-88, ACA-2947): «أكاديموريكس AI» replaces «ذكاء Academorix
 * الاصطناعي» in every Arabic text, these consent texts included (the name only; the owner signed the change).
 * The baselines above stay verbatim; the word-for-word comparison renames them first.
 */
const renamed = (lang: Lang, s: string): string =>
  lang === "ar"
    ? s
        .replaceAll("لذكاء Academorix الاصطناعي", "لأكاديموريكس AI")
        .replaceAll("ذكاء Academorix الاصطناعي", "أكاديموريكس AI")
    : s;

/**
 * The interim EU location words (signed package of 3 Dec 2026, part 4 row 8), applied to a text:
 * the only words of the r7 text that 2026-12-03.1 changes before the match passage. Russian carries
 * no consent text, so its record stays as it was.
 */
const INTERIM_EU: Record<Lang, readonly (readonly [string, string])[]> = {
  en: [
    [
      "outside Qatar: Anthropic's",
      "which processes it in Sweden and the United States: Anthropic's",
    ],
    [
      "itself is hosted on Google Cloud in Doha, Qatar.",
      "itself is hosted with Hetzner in Helsinki, Finland, for now.",
    ],
    // The athlete's own text takes the signed sentence verbatim (RULING-e5 2(b)): "The data itself".
    ["Your data itself is hosted with Hetzner", "The data itself is hosted with Hetzner"],
  ],
  ar: [
    ["خارج قطر: واجهة", "الذي يعالجها في السويد والولايات المتحدة: واجهة"],
    ["نفسها على Google Cloud في الدوحة، قطر.", "نفسها حالياً لدى Hetzner في هلسنكي، فنلندا."],
    ["وتُستضاف بياناتك نفسها حالياً", "وتُستضاف البيانات نفسها حالياً"],
  ],
  ru: [],
};
const interimEu = (lang: Lang, s: string): string =>
  INTERIM_EU[lang].reduce((t, [from, to]) => t.replace(from, to), s);

/**
 * The statements the guardian or athlete was told, per language, for the guardian's text and the
 * athlete's own. Each is asserted in the old baseline too, so a typo here fails before it can excuse
 * a change in the catalogue. "Hosted on Google Cloud in Doha, Qatar" and the no-training and
 * never-medical statements are the protected ones; so are both processors and both places.
 */
const PROTECTED: Record<Lang, readonly string[]> = {
  en: [
    "outside Qatar: Anthropic's Claude API in the United States, or Amazon Bedrock in the EU (Sweden)",
    "itself is hosted on Google Cloud in Doha, Qatar.",
    "answers you read directly in the app.",
    "Never medical, safeguarding or message records, and never used to train AI.",
  ],
  ar: [
    "خارج قطر: واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon Bedrock في الاتحاد الأوروبي (السويد)",
    "نفسها على Google Cloud في الدوحة، قطر.",
    "وإجابات تقرؤها مباشرة في التطبيق.",
    "لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء الاصطناعي.",
  ],
  ru: [
    "за пределы Катара: в Claude API компании Anthropic в США",
    "в Amazon Bedrock в ЕС (Швеция).",
    "размещены в Google Cloud в Дохе, Катар.",
    "ответы, которые вы читаете прямо в приложении.",
    "Никогда — медицинские записи, записи о защите детей или сообщения, и никогда для обучения ИИ.",
  ],
};

/** A model name or a clause that makes the processing conditional, in each catalogue's script. */
const STALE: Record<Lang, readonly RegExp[]> = {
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

describe("the AI consent text version is bumped once (ACA-2872 r7)", () => {
  it("the new version is in force, and it is the ledger version of the 'ai' kind", () => {
    expect(AI_CONSENT_TEXT_VERSION).toBe(NEW_VERSION);
    expect(AI_CONSENT_TEXT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d{1,4}$/);
    expect(consentTextVersion("ai")).toBe(NEW_VERSION);
  });

  it("moves after 2026-11-23.1 and after r7's two versions (ACA-2630, then ACA-3137)", () => {
    const [oldDate = ""] = OLD_VERSION.split(".");
    const [newDate = ""] = AI_CONSENT_TEXT_VERSION.split(".");
    const [r7Date = "", r7n = ""] = R7_VERSION.split(".");
    const [pairDate = "", pairN = ""] = PAIR_VERSION.split(".");
    expect(newDate > oldDate).toBe(true);
    expect(pairDate).toBe(r7Date);
    expect(Number(pairN)).toBe(Number(r7n) + 1);
    expect(newDate > pairDate).toBe(true);
    expect(AI_CONSENT_TEXT_VERSION).not.toBe(OLD_VERSION);
    expect(consentGrantCurrent("ai", { granted: true, textVersion: R7_VERSION })).toBe(false);
    expect(consentGrantCurrent("ai", { granted: true, textVersion: PAIR_VERSION })).toBe(false);
  });

  it("leaves the academy notice to its own bump (r6 moved it to 2026-11-30.1, D11 of the Hetzner pack to 2026-12-09.1)", () => {
    expect(AI_NOTICE_VERSION).toBe("2026-12-09.1");
  });

  it("a yes to the old words is 'ask again'; a yes to the new words counts", () => {
    expect(consentGrantCurrent("ai", { granted: true, textVersion: OLD_VERSION })).toBe(false);
    expect(consentGrantCurrent("ai", { granted: true, textVersion: null })).toBe(false);
    expect(consentGrantCurrent("ai", { granted: true, textVersion: NEW_VERSION })).toBe(true);
    expect(consentGrantCurrent("ai", { granted: false, textVersion: NEW_VERSION })).toBe(false);
  });

  it("the source comment records the change and the one it replaces", () => {
    const src = readFileSync(
      join(ROOT, "packages/academorix/domain/src/core/safety/consent.ts"),
      "utf8",
    );
    const line = src.split("\n").find((l) => l.startsWith("export const AI_CONSENT_TEXT_VERSION"));
    expect(line).toBeDefined();
    expect(src).toContain("2026-11-30.1 (ACA-2872 r7)");
    expect(src).toContain("2026-11-30.2 (ACA-2630");
    expect(src).toContain("2026-12-03.1 (3 Dec 2026 (ACA-3137");
    expect(src).toContain("2026-11-23.1 (ACA-2125");
    expect(src).toContain(
      "2026-11-13.1 (apps/academorix/docs/src/internal/policies/ai-consent-texts.md A9)",
    );
  });
});

describe("the consent descriptions carry no conditional clause (ACA-2872 r7)", () => {
  for (const lang of CARRYING)
    for (const key of KEYS)
      it(`${lang} ${key}: no model name, no 'switches to it' clause`, () => {
        for (const re of STALE[lang]) expect(text(lang, key), String(re)).not.toMatch(re);
      });

  it("the guard catches the old text in every language and for both keys", () => {
    for (const lang of LANGS)
      for (const key of KEYS)
        expect(
          STALE[lang].some((re) => re.test(OLD[key][lang])),
          `${lang} ${key}`,
        ).toBe(true);
  });

  it("the domain text the guardian's key must equal carries no conditional clause either", () => {
    const t = CONSENT_CENTER_LABELS.ai.description;
    for (const re of STALE.en) expect(t, String(re)).not.toMatch(re);
  });
});

describe("every processor, place, hosting and no-training statement is word for word (ACA-2872 r7)", () => {
  for (const lang of LANGS)
    for (const key of KEYS)
      it(`${lang} ${key}: each protected statement is in the old text, and in the new one where carried`, () => {
        for (const part of PROTECTED[lang])
          expect(OLD[key][lang], `old ${lang} ${key}: ${part}`).toContain(part);
        for (const part of CARRYING.includes(lang) ? PROTECTED[lang] : [])
          expect(text(lang, key), `new ${lang} ${key}: ${part}`).toContain(interimEu(lang, part));
      });

  for (const lang of CARRYING)
    for (const key of KEYS)
      it(`${lang} ${key}: the old text with the one clause removed, then the ACA-2499 match video passage`, () => {
        const old = OLD[key][lang];
        const clause = SWITCH_CLAUSE[lang];
        expect(old.split(clause), `${lang} ${key}: the clause appears once`).toHaveLength(2);
        const r7 = interimEu(lang, renamed(lang, old.replace(clause, "")));
        expect(text(lang, key).startsWith(r7), `${lang} ${key}: starts with the r7 text`).toBe(
          true,
        );
        expect(text(lang, key).slice(r7.length)).toContain(MATCH_PASSAGE_MARK[lang]);
      });

  it("the Russian clause r7 dropped is still pinned against the old Russian words", () => {
    for (const key of KEYS) expect(OLD[key].ru.split(SWITCH_CLAUSE.ru)).toHaveLength(2);
  });

  it("the domain guardian text is the catalogue's guardian text, word for word", () => {
    expect(CONSENT_CENTER_LABELS.ai.description).toBe(text("en", KEYS[0]));
  });

  it("the English sentence still ends the processors list at 'the EU (Sweden).'", () => {
    for (const key of KEYS)
      expect(text("en", key)).toContain("Amazon Bedrock in the EU (Sweden). ");
  });
});

describe("only the locales that carried the keys carry them still (ACA-2872 r7)", () => {
  const dir = join(ROOT, "packages/figentra/i18n/assets/lang");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const carrying = (key: string): string[] =>
    files
      .filter((f) => {
        const c: Record<string, unknown> = JSON.parse(readFileSync(join(dir, f), "utf8"));
        return key in c;
      })
      .map((f) => f.replace(/\.json$/, ""))
      .sort();

  for (const key of KEYS)
    it(`${key}: en and ar carry the new text; ru and the twelve newer languages fall back to English`, () => {
      // ACA-2125 (data-hosting-claims.test.ts): a translation of a text that says where data is
      // hosted waits for a native reader, so a newer catalogue must not hold old or new words. ru
      // has no native review recorded (CTO ruling 29 Nov), so it falls back as well (ACA-2630).
      expect(carrying(key)).toEqual(["ar", "en"]);
      for (const lang of CARRYING) expect(text(lang, key).length, lang).toBeGreaterThan(150);
    });

  it("the fallback list still names both keys, so the coverage check expects them absent", () => {
    const cfg: { fallbackToEnglish: { keys: string[] } } = JSON.parse(
      readFileSync(join(ROOT, "packages/figentra/i18n/check.config.json"), "utf8"),
    );
    for (const key of KEYS) expect(cfg.fallbackToEnglish.keys).toContain(key);
  });

  it("data-hosting-claims keeps both keys in HOSTING_KEYS", () => {
    const src = readFileSync(
      join(ROOT, "packages/figentra/i18n/src/core/check/__tests__/data-hosting-claims.test.ts"),
      "utf8",
    );
    const start = src.indexOf("const HOSTING_KEYS = [");
    expect(start).toBeGreaterThan(-1);
    const list = src.slice(start, src.indexOf("] as const", start));
    for (const key of KEYS) expect(list).toContain(`"${key}"`);
  });
});
