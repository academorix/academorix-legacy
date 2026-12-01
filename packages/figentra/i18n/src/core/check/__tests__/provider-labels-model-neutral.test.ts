/**
 * ACA-2872 r8: the AI provider labels say "Amazon Bedrock" only, with no model name.
 *
 * Which model Bedrock runs is configuration (`services/platform/ai/src/modules/provider/functions/provider-policy.function.ts`), not a fact
 * the people reading a provider label signed up to, so a label that named one (it said
 * "Amazon Bedrock (Z.ai GLM-5)") would turn wrong on the next model change. The label is a brand
 * name and is not translated. This guard covers every place the label lives: the processor
 * registry (`PROCESSOR_CATALOGUE` in @academorix/domain), its generated projection
 * (`apps/academorix/docs/src/internal/api/residency.json`) and every `*.bedrock` key in the 15 locale catalogues. The Anthropic
 * row keeps its name, "Anthropic (Claude API)": Claude API is the processor's product, not a model
 * tier, and the model check below applies to the Bedrock labels only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PROCESSOR_CATALOGUE } from "@academorix/domain";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));
const LOCALES_DIR = join(ROOT, "packages/figentra/i18n/assets/lang");

/** The label every Bedrock provider row shows. */
const BEDROCK_LABEL = "Amazon Bedrock";

/** The two keys the r8 brief names; every locale that carries one holds exactly the brand name. */
const NAMED_KEYS = [
  "console.assistant.settings.bedrock",
  "mobile.ai.settings.provider.bedrock",
] as const;

/** The 15 product languages (fifteen-languages ruling). */
const LANGS = [
  "ar",
  "bn",
  "de",
  "en",
  "es",
  "fa",
  "fil",
  "fr",
  "hi",
  "ml",
  "pt-BR",
  "ru",
  "tr",
  "ur",
  "zh-Hans",
] as const;

/** A model name, a model vendor or a "running the … model" clause, in any script. */
const NAMES_A_MODEL: readonly RegExp[] = [
  /GLM/i,
  /Z\.ai|Zhipu/i,
  /Kimi|Moonshot/i,
  /MiniMax/i,
  /Qwen|DeepSeek|Llama|Mistral|Gemini|Nova|Titan/i,
  /\bGPT/i,
  /Claude|Sonnet|Opus|Haiku/i,
  /\bmodel\b/i,
  /\d+(?:\.\d+)?[- ]?(?:B|bn)\b/,
];

/** A model name that may not appear in any provider label at all, the Anthropic row included. */
const NAMES_A_THIRD_PARTY_MODEL: readonly RegExp[] = NAMES_A_MODEL.filter(
  (re) => !re.test("Claude"),
);

const readCatalogue = (lang: string): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(readFileSync(join(LOCALES_DIR, `${lang}.json`), "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw new TypeError(`assets/lang/${lang}.json is not an object`);
  return Object.fromEntries(Object.entries(parsed));
};

const CATALOGUES = new Map(LANGS.map((lang) => [lang, readCatalogue(lang)]));

const catalogue = (lang: (typeof LANGS)[number]): Record<string, unknown> => {
  const found = CATALOGUES.get(lang);
  if (found === undefined) throw new Error(`no catalogue for ${lang}`);
  return found;
};

interface ResidencyRow {
  key: string;
  name: string;
}

const isResidencyRow = (v: unknown): v is ResidencyRow =>
  typeof v === "object" &&
  v !== null &&
  "key" in v &&
  "name" in v &&
  typeof v.key === "string" &&
  typeof v.name === "string";

const residencyRows = (): ResidencyRow[] => {
  const doc: unknown = JSON.parse(
    readFileSync(join(ROOT, "apps/academorix/docs/src/internal/api/residency.json"), "utf8"),
  );
  if (typeof doc !== "object" || doc === null)
    throw new TypeError("residency.json is not an object");
  const rows: unknown[] = [];
  for (const part of ["leaves", "stays"]) {
    const list: unknown = Reflect.get(doc, part);
    if (Array.isArray(list)) rows.push(...list);
  }
  return rows.filter(isResidencyRow);
};

const modelHits = (label: string, patterns: readonly RegExp[]): string[] =>
  patterns.filter((re) => re.test(label)).map(String);

describe("the guard itself (ACA-2872 r8)", () => {
  it("catches the old label and the usual model names", () => {
    for (const old of [
      "Amazon Bedrock (Z.ai GLM-5)",
      "Amazon Bedrock (GLM-5)",
      "Amazon Bedrock (Claude Sonnet 4.5)",
      "Amazon Bedrock (Kimi K2)",
      "Amazon Bedrock (AWS, running the Nova model)",
      "Amazon Bedrock (Llama 70B)",
    ])
      expect(modelHits(old, NAMES_A_MODEL), old).not.toEqual([]);
  });

  it("passes the brand name and its Arabic transliteration", () => {
    expect(modelHits(BEDROCK_LABEL, NAMES_A_MODEL)).toEqual([]);
    expect(modelHits("أمازون بيدروك", NAMES_A_MODEL)).toEqual([]);
  });

  it("does not let the Anthropic exception excuse a third-party model", () => {
    expect(modelHits("Anthropic (Claude API)", NAMES_A_THIRD_PARTY_MODEL)).toEqual([]);
    expect(modelHits("Anthropic (GLM-5)", NAMES_A_THIRD_PARTY_MODEL)).not.toEqual([]);
  });
});

describe("the processor registry names no model for Bedrock (ACA-2872 r8)", () => {
  it("the bedrock row is called Amazon Bedrock, nothing more", () => {
    const row = PROCESSOR_CATALOGUE.find((p) => p.key === "bedrock");
    expect(row?.name).toBe(BEDROCK_LABEL);
  });

  it("no AI processor's name carries a third-party model name", () => {
    const ai = PROCESSOR_CATALOGUE.filter((p) => p.category === "ai");
    expect(ai.length).toBeGreaterThan(0);
    for (const p of ai) expect(modelHits(p.name, NAMES_A_THIRD_PARTY_MODEL), p.key).toEqual([]);
  });

  it("the Anthropic row is left as it was", () => {
    expect(PROCESSOR_CATALOGUE.find((p) => p.key === "anthropic")?.name).toBe(
      "Anthropic (Claude API)",
    );
  });
});

describe("apps/academorix/docs/src/internal/api/residency.json follows the registry (ACA-2872 r8)", () => {
  const rows = residencyRows();

  it("the bedrock row is called Amazon Bedrock and names no model", () => {
    const bedrock = rows.filter((r) => r.key === "bedrock");
    expect(bedrock).toHaveLength(1);
    for (const r of bedrock) {
      expect(r.name).toBe(BEDROCK_LABEL);
      expect(modelHits(r.name, NAMES_A_MODEL)).toEqual([]);
    }
  });

  it("no row's name carries a third-party model name", () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(modelHits(r.name, NAMES_A_THIRD_PARTY_MODEL), r.key).toEqual([]);
  });
});

describe("the Bedrock provider labels in every locale name no model (ACA-2872 r8)", () => {
  it("the catalogue folder holds the 15 product languages", () => {
    const files = readdirSync(LOCALES_DIR)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.replace(/\.json$/, ""))
      .sort();
    for (const lang of LANGS) expect(files, lang).toContain(lang);
  });

  it("English carries both named keys", () => {
    for (const key of NAMED_KEYS) expect(catalogue("en")[key], key).toBe(BEDROCK_LABEL);
  });

  for (const lang of LANGS)
    it(`${lang}: each named key it carries is exactly "Amazon Bedrock" (a brand name, not translated)`, () => {
      const c = catalogue(lang);
      // A catalogue without the key falls back to the English text, which the test above holds.
      const carried = NAMED_KEYS.filter((key) => key in c);
      expect(Object.fromEntries(carried.map((key) => [key, c[key]])), lang).toEqual(
        Object.fromEntries(carried.map((key) => [key, BEDROCK_LABEL])),
      );
      expect(c["mobile.ai.settings.provider.bedrock"], lang).toBe(BEDROCK_LABEL);
    });

  for (const lang of LANGS)
    it(`${lang}: no *.bedrock key names a model`, () => {
      const labels = Object.entries(catalogue(lang)).filter(([k]) => k.endsWith(".bedrock"));
      for (const [key, value] of labels) {
        expect(typeof value, `${lang} ${key}`).toBe("string");
        expect(modelHits(String(value), NAMES_A_MODEL), `${lang} ${key}`).toEqual([]);
      }
    });
});
