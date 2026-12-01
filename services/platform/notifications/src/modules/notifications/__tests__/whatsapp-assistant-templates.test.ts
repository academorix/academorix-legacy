import { CHANNEL_LOCALES, channelLocale } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ASSISTANT_TEMPLATE_COPY,
  ASSISTANT_TEMPLATE_KEYS,
  ASSISTANT_TEMPLATE_LANGUAGES,
  ASSISTANT_TEMPLATE_WAVES,
  ASSISTANT_TEMPLATES,
  assistantTemplateKey,
  assistantTemplateProblems,
  assistantTemplateSubmission,
  assistantTemplateSubmissions,
  catalogueLanguage,
  isAssistantTemplateLanguage,
  pickAssistantTemplate,
  renderAssistantTemplate,
  templateParamProblem,
  templateUsable,
  type CatalogueRow,
} from "../actions/whatsapp-assistant-templates";

/*
 * ACA-2734, pure: the assistant's WhatsApp templates. Outside the 24-hour window only these may go,
 * and only when Meta approved them as UTILITY in the language; English and Arabic first, then the
 * other thirteen of the fifteen languages; every text keeps Meta's template rules.
 */

const approved = (name: string, code: string, extra: Partial<CatalogueRow> = {}): CatalogueRow => ({
  name,
  language: catalogueLanguage(code),
  status: "APPROVED",
  category: "UTILITY",
  ...extra,
});

const ANSWER = ASSISTANT_TEMPLATES.answer_ready.name;

/** The script each language's copy must be written in (besides the brand name and digits). */
const SCRIPT: Readonly<Record<string, RegExp>> = {
  ar: /[؀-ۿ]/,
  ur: /[؀-ۿ]/,
  fa: /[؀-ۿ]/,
  hi: /[ऀ-ॿ]/,
  bn: /[ঀ-৿]/,
  ml: /[ഀ-ൿ]/,
  ru: /[Ѐ-ӿ]/,
  "zh-Hans": /[一-鿿]/,
};

describe("the templates' texts keep Meta's rules in all fifteen languages", () => {
  it("has every template in every language", () => {
    expect(Object.keys(ASSISTANT_TEMPLATE_COPY).sort()).toEqual([...CHANNEL_LOCALES].sort());
    for (const l of CHANNEL_LOCALES)
      expect(Object.keys(ASSISTANT_TEMPLATE_COPY[l]).sort()).toEqual(
        [...ASSISTANT_TEMPLATE_KEYS].sort(),
      );
  });

  it("numbers the parameters from {{1}}, never at the very start or end, within the length caps", () => {
    for (const l of CHANNEL_LOCALES)
      for (const k of ASSISTANT_TEMPLATE_KEYS) {
        const { body, button } = ASSISTANT_TEMPLATE_COPY[l][k];
        const vars = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
        const want = Array.from({ length: ASSISTANT_TEMPLATES[k].params }, (_, i) => i + 1);
        expect(vars, `${l} ${k}`).toEqual(want);
        expect(body.trim().startsWith("{{"), `${l} ${k}`).toBe(false);
        expect(/\}\}[.。!؟?]?$/.test(body.trim()), `${l} ${k}`).toBe(false);
        expect(body.length).toBeLessThanOrEqual(1024);
        expect(button.length, `${l} ${k}`).toBeGreaterThan(0);
        expect(button.length, `${l} ${k}`).toBeLessThanOrEqual(25);
        expect(body).not.toMatch(/[\n\t]| {4}/);
      }
  });

  it("names Academorix AI and writes each language in its own script", () => {
    for (const l of CHANNEL_LOCALES)
      for (const k of ASSISTANT_TEMPLATE_KEYS)
        expect(ASSISTANT_TEMPLATE_COPY[l][k].body, `${l} ${k}`).toContain("Academorix AI");
    for (const [l, script] of Object.entries(SCRIPT))
      for (const k of ASSISTANT_TEMPLATE_KEYS) {
        const copy = ASSISTANT_TEMPLATE_COPY[channelLocale(l)][k];
        expect(script.test(copy.body.replace("Academorix AI", "")), `${l} ${k}`).toBe(true);
        expect(script.test(copy.button), `${l} ${k} button`).toBe(true);
      }
  });

  it("never carries a person, a contact or a link: only fixed words and the brief's date", () => {
    for (const l of CHANNEL_LOCALES)
      for (const k of ASSISTANT_TEMPLATE_KEYS) {
        const { body } = ASSISTANT_TEMPLATE_COPY[l][k];
        expect(body).not.toMatch(/@|https?:|www\.|\d{3,}/);
      }
  });

  it("gives every language its own Meta code and its own catalogue key", () => {
    const codes = Object.values(ASSISTANT_TEMPLATE_LANGUAGES);
    expect(new Set(codes).size).toBe(15);
    expect(new Set(codes.map(catalogueLanguage)).size).toBe(15);
    expect(ASSISTANT_TEMPLATE_LANGUAGES["zh-Hans"]).toBe("zh_CN");
    expect(ASSISTANT_TEMPLATE_LANGUAGES["pt-BR"]).toBe("pt_BR");
  });

  it("submits English and Arabic first, then the other thirteen", () => {
    expect(ASSISTANT_TEMPLATE_WAVES[0]).toEqual(["en", "ar"]);
    expect(ASSISTANT_TEMPLATE_WAVES[1]).toHaveLength(13);
    expect(
      [...(ASSISTANT_TEMPLATE_WAVES[0] ?? []), ...(ASSISTANT_TEMPLATE_WAVES[1] ?? [])].sort(),
    ).toEqual([...CHANNEL_LOCALES].sort());
    expect(assistantTemplateSubmissions(0)).toHaveLength(2 * ASSISTANT_TEMPLATE_KEYS.length);
    expect(assistantTemplateSubmissions(1)).toHaveLength(13 * ASSISTANT_TEMPLATE_KEYS.length);
    expect(assistantTemplateSubmissions()).toHaveLength(15 * ASSISTANT_TEMPLATE_KEYS.length);
  });
});

describe("the submission is exactly what the sender expects", () => {
  it("is a UTILITY template with the body, an example for each parameter and one quick reply", () => {
    expect(assistantTemplateSubmission("morning_brief", "ar")).toEqual({
      name: "ax_assistant_morning_brief",
      language: "ar",
      category: "UTILITY",
      components: [
        {
          type: "BODY",
          text: ASSISTANT_TEMPLATE_COPY.ar.morning_brief.body,
          example: { body_text: [["29 November"]] },
        },
        {
          type: "BUTTONS",
          buttons: [{ type: "QUICK_REPLY", text: ASSISTANT_TEMPLATE_COPY.ar.morning_brief.button }],
        },
      ],
    });
    const plain = assistantTemplateSubmission("answer_ready", "en");
    expect(plain.components[0]).toEqual({
      type: "BODY",
      text: ASSISTANT_TEMPLATE_COPY.en.answer_ready.body,
    });
    expect(assistantTemplateSubmissions().every((s) => s.category === "UTILITY")).toBe(true);
  });

  it("has an example for every parameter", () => {
    for (const k of ASSISTANT_TEMPLATE_KEYS)
      expect(ASSISTANT_TEMPLATES[k].example).toHaveLength(ASSISTANT_TEMPLATES[k].params);
  });
});

describe("only an approved Utility template in the language may go", () => {
  it("is usable when approved as UTILITY in that language", () => {
    expect(templateUsable(ANSWER, "ar", [approved(ANSWER, "ar")])).toBe(true);
    expect(templateUsable(ANSWER, "zh_CN", [approved(ANSWER, "zh_CN")])).toBe(true);
  });

  it("is not usable while pending, rejected, paused, recategorised as marketing or in another language", () => {
    for (const status of ["PENDING", "REJECTED", "PAUSED", "DISABLED"])
      expect(templateUsable(ANSWER, "en", [approved(ANSWER, "en", { status })])).toBe(false);
    expect(templateUsable(ANSWER, "en", [approved(ANSWER, "en", { category: "MARKETING" })])).toBe(
      false,
    );
    expect(templateUsable(ANSWER, "ar", [approved(ANSWER, "en")])).toBe(false);
    expect(templateUsable(ANSWER, "en", [approved("academy_update", "en")])).toBe(false);
    expect(templateUsable(ANSWER, "en", [])).toBe(false);
  });

  it("picks the reader's language, then English, else nothing", () => {
    const rows = [approved(ANSWER, "en"), approved(ANSWER, "ar")];
    expect(pickAssistantTemplate("answer_ready", "ar-SA", rows)).toEqual({
      key: "answer_ready",
      name: ANSWER,
      language: "ar",
      locale: "ar",
    });
    expect(pickAssistantTemplate("answer_ready", "de", rows)?.language).toBe("en");
    expect(pickAssistantTemplate("answer_ready", null, rows)?.language).toBe("en");
    expect(pickAssistantTemplate("answer_ready", "de", [approved(ANSWER, "ar")])).toBeNull();
    expect(pickAssistantTemplate("approval_waiting", "en", rows)).toBeNull();
    expect(
      pickAssistantTemplate("answer_ready", "pt-BR", [approved(ANSWER, "pt_BR")])?.language,
    ).toBe("pt_BR");
  });

  it("knows its own templates and languages, and no other", () => {
    expect(assistantTemplateKey(ANSWER)).toBe("answer_ready");
    expect(assistantTemplateKey("academy_update")).toBeNull();
    expect(isAssistantTemplateLanguage("fil")).toBe(true);
    expect(isAssistantTemplateLanguage("en_US")).toBe(false);
  });
});

describe("a template never carries a person or a record", () => {
  it("takes exactly its parameters", () => {
    expect(assistantTemplateProblems("answer_ready", [])).toEqual([]);
    expect(assistantTemplateProblems("answer_ready", ["x"])).toContain("params_count");
    expect(assistantTemplateProblems("morning_brief", ["29 November"])).toEqual([]);
    expect(assistantTemplateProblems("morning_brief", [])).toContain("params_count");
  });

  it("refuses an empty, long or contact-like parameter", () => {
    expect(templateParamProblem("  ")).toBe("param_empty");
    expect(templateParamProblem("x".repeat(61))).toBe("param_too_long");
    expect(templateParamProblem("maya@example.com")).toBe("param_contact");
    expect(templateParamProblem("+971 50 444 7331")).toBe("param_contact");
    expect(templateParamProblem("050-444-7331")).toBe("param_contact");
    expect(templateParamProblem("29 November 2026")).toBeNull();
    expect(templateParamProblem("Sunday, 29.11.2026")).toBeNull();
  });

  it("allows one quick reply in our ax. namespace only", () => {
    expect(
      assistantTemplateProblems("answer_ready", [], [{ index: 0, payload: "ax.t.a1" }]),
    ).toEqual([]);
    expect(
      assistantTemplateProblems("answer_ready", [], [{ index: 0, payload: "ath_123" }]),
    ).toContain("payload");
    expect(
      assistantTemplateProblems("answer_ready", [], [{ index: 1, payload: "ax.t.a1" }]),
    ).toContain("buttons");
    expect(
      assistantTemplateProblems(
        "answer_ready",
        [],
        [
          { index: 0, payload: "ax.t.a1" },
          { index: 0, payload: "ax.t.a2" },
        ],
      ),
    ).toContain("buttons");
  });

  it("renders the text a template sends, with its parameter folded to one line", () => {
    expect(renderAssistantTemplate("morning_brief", "en", ["29\nNovember"])).toBe(
      "Your Academorix AI morning brief for 29 · November is ready. Tap the button below to read it.",
    );
    expect(renderAssistantTemplate("answer_ready", "fr-CA", [])).toBe(
      ASSISTANT_TEMPLATE_COPY.fr.answer_ready.body,
    );
  });
});
