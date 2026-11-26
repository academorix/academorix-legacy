import { describe, expect, it } from "vitest";

import dpaAr from "../../../../docs/legal/v1.0/dpa.ar.md?raw";
import dpaEn from "../../../../docs/legal/v1.0/dpa.en.md?raw";
import privacyAr from "../../../../docs/legal/v1.0/privacy.ar.md?raw";
import privacyEn from "../../../../docs/legal/v1.0/privacy.en.md?raw";

import { DATA_REGION_REGISTRY, type ProcessorKey } from "./data-regions";
import { processorEntry } from "./processors";

/*
 * The place a sub-processor works, as the published list states it (DPA v1.0 Annex C and Privacy §8, English
 * and Arabic), must be the place the code says (`PROCESSOR_CATALOGUE` `where` and the UAE region policy
 * `location`), which the Data residency and /trust pages show. A change to one side without the other is a
 * finding: change the legal text (with its notice, DPA §7) and the code together.
 */

type Place = "eu" | "us";
type Lang = "en" | "ar";

/** The list names that state a place, and the catalogue key behind each. */
const LISTED: Readonly<Record<string, ProcessorKey>> = {
  Sentry: "sentry",
  PostHog: "posthog",
  Anthropic: "anthropic",
  "Amazon Web Services (Amazon Bedrock)": "bedrock",
};

/** A sentence that states a place, per language, and the words for each place. */
const STATES_A_PLACE: Readonly<Record<Lang, RegExp>> = {
  en: /\b(?:Hosted|Processed) in\b/,
  ar: /(?:مستضاف|يُعالَج) في/,
};
const PLACE_WORDS: Readonly<Record<Lang, readonly (readonly [RegExp, Place])[]>> = {
  en: [
    [/\b(?:Hosted|Processed) in the EU\b/, "eu"],
    [/\b(?:Hosted|Processed) in the United States\b/, "us"],
  ],
  ar: [
    [/(?:مستضاف|يُعالَج) في الاتحاد الأوروبي/, "eu"],
    [/(?:مستضاف|يُعالَج) في الولايات المتحدة/, "us"],
  ],
};

interface LegalList {
  readonly doc: string;
  readonly lang: Lang;
  readonly text: string;
  readonly heading: RegExp;
}

const LISTS: readonly LegalList[] = [
  { doc: "dpa.en.md Annex C", lang: "en", text: dpaEn, heading: /^## 17\. / },
  { doc: "dpa.ar.md Annex C", lang: "ar", text: dpaAr, heading: /^## 17\. / },
  { doc: "privacy.en.md §8", lang: "en", text: privacyEn, heading: /^## 8\. / },
  { doc: "privacy.ar.md §8", lang: "ar", text: privacyAr, heading: /^## 8\. / },
];

/** The `- Name — text` lines of the list's section, by name. */
function subProcessorLines(list: LegalList): Map<string, string> {
  const lines = list.text.split("\n");
  const start = lines.findIndex((l) => list.heading.test(l));
  if (start < 0) throw new Error(`${list.doc}: section heading not found`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  const out = new Map<string, string>();
  for (const line of lines.slice(start + 1, end < 0 ? undefined : end)) {
    const m = /^- (.+?) — (.+)$/.exec(line);
    if (m) out.set(m[1]!, m[2]!);
  }
  return out;
}

/** The one place a line states; throws when it states none or two. */
function statedPlace(list: LegalList, name: string): Place {
  const text = subProcessorLines(list).get(name);
  if (text === undefined) throw new Error(`${list.doc}: no line for ${name}`);
  const found = PLACE_WORDS[list.lang].filter(([re]) => re.test(text)).map(([, p]) => p);
  if (found.length !== 1) throw new Error(`${list.doc}: ${name} states ${found.length} places`);
  return found[0]!;
}

/** The code's place for a key: the catalogue row's `where` and the UAE policy's `location`, as one word. */
function codePlaces(key: ProcessorKey): { catalogue: string; policy: string } {
  const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae")!;
  const location = uae.processors[key].location ?? "none";
  return {
    catalogue: processorEntry(key)?.where ?? "missing",
    policy: location === "us" ? "us" : /^eu(?:-|$)/.test(location) ? "eu" : location,
  };
}

/** Where the code and a legal text disagree on a key's place ([] = they agree everywhere). */
function mismatches(key: ProcessorKey): string[] {
  const name = Object.keys(LISTED).find((n) => LISTED[n] === key)!;
  const code = codePlaces(key);
  const out: string[] = [];
  for (const list of LISTS) {
    const stated = statedPlace(list, name);
    if (code.catalogue !== stated)
      out.push(`${list.doc} says ${stated}, the catalogue says ${code.catalogue}`);
    if (code.policy !== stated)
      out.push(`${list.doc} says ${stated}, the UAE policy says ${code.policy}`);
  }
  return out;
}

/*
 * ACA-2266: the legal texts say Sentry is hosted in the EU (ADR 0008 amendment, 18 Oct 2026: one Sentry org in
 * the EU region), while the code says `us`. The DSN host that settles it is kept only in CI secrets and the EAS
 * environment, so neither side changes until the owner confirms it. The Sentry test below is EXPECTED TO FAIL
 * until then; once the code or the texts are fixed it turns red: empty this set and drop the `it.fails`.
 */
const AWAITING_CONFIRMATION: ReadonlySet<ProcessorKey> = new Set<ProcessorKey>(["sentry"]);

describe("sub-processor places: code = DPA Annex C = Privacy §8 (en, ar)", () => {
  it("every listed line that states a place is one the code knows, in all four texts", () => {
    for (const list of LISTS) {
      const lines = subProcessorLines(list);
      expect(lines.size, list.doc).toBeGreaterThan(10);
      const stating = [...lines.keys()].filter((n) =>
        STATES_A_PLACE[list.lang].test(lines.get(n)!),
      );
      expect(stating.sort(), list.doc).toEqual(Object.keys(LISTED).sort());
      for (const name of stating) expect(() => statedPlace(list, name)).not.toThrow();
    }
  });

  for (const key of Object.values(LISTED).filter((k) => !AWAITING_CONFIRMATION.has(k))) {
    it(`${key}: the code's place is the place the legal texts state`, () => {
      expect(mismatches(key)).toEqual([]);
    });
  }

  it("only Sentry awaits confirmation (ACA-2266)", () => {
    expect([...AWAITING_CONFIRMATION]).toEqual(["sentry"]);
    // Pin what the mismatch is today, so the expected failure below fails for this reason only.
    expect(codePlaces("sentry")).toEqual({ catalogue: "us", policy: "us" });
    for (const list of LISTS) expect(statedPlace(list, "Sentry"), list.doc).toBe("eu");
  });

  it.fails("sentry: the code's place is the place the legal texts state (ACA-2266)", () => {
    expect(mismatches("sentry")).toEqual([]);
  });
});
