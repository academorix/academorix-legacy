import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { FAMILY_CONSENT_WORDING_KEYS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import { machineTranslatedLocales } from "../core/define-locales";
import { legalTextKeys, translatedLegalTexts, type LegalTexts } from "./check";

/*
 * CTO ruling of 29 Nov 2026: a machine-translated catalogue never carries legal or consent text.
 * In each catalogue marked `review: "machine"` (definitions/locales.ts) every key of
 * `check.config.json` `legalTexts` is absent, so the reader sees the approved text (English),
 * or equal to it, until counsel or a native reader signs the translation off. The catalogue check
 * (scripts/check.mjs) lets a full target lack exactly these keys, so coverage stays at 0 errors.
 */

const PKG = fileURLToPath(new URL("../../", import.meta.url));
const ROOT = join(PKG, "..", "..", "..");
const readJson = (rel: string): unknown => JSON.parse(readFileSync(join(PKG, rel), "utf8"));

interface CheckConfig {
  source: string;
  targets: string[];
  partialTargets: string[];
  fallbackToEnglish: { targets: string[] };
  legalTexts: LegalTexts;
}

const isCatalog = (v: unknown): v is Record<string, string> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((s) => typeof s === "string");
const catalog = (rel: string): Record<string, string> => {
  const v = readJson(rel);
  if (!isCatalog(v)) throw new Error(`${rel} is not a flat catalogue`);
  return v;
};

const config: CheckConfig = JSON.parse(readFileSync(join(PKG, "check.config.json"), "utf8"));
const legal = config.legalTexts;
const en = catalog(config.source);
const fileOf = (code: string) => `locales/${code}.json`;

describe("legal and consent texts stay in the approved language in machine-translated catalogues", () => {
  it("covers exactly the catalogues marked machine-translated, all full targets", () => {
    const machine = machineTranslatedLocales(ACADEMORIX_LOCALES).map(fileOf);
    expect([...legal.targets].sort()).toEqual([...machine].sort());
    for (const target of legal.targets) {
      expect(config.targets, target).toContain(target);
      expect(config.partialTargets, target).not.toContain(target);
      expect(config.fallbackToEnglish.targets, target).toContain(target);
    }
  });

  it("the approved language is the source catalogue, and the reason names the ruling", () => {
    expect(legal.approvedLanguage).toBe(config.source);
    expect(legal.why).toContain("legal text: approved language until counsel/native sign-off");
  });

  for (const target of legal.targets)
    it(`${target}: no legal or consent key differs from the approved text`, () => {
      expect(translatedLegalTexts(en, catalog(target), legal)).toEqual([]);
    });

  it("every listed key exists, every pattern matches, and each has a reason", () => {
    expect(Object.keys(legal.keys).filter((k) => !(k in en))).toEqual([]);
    for (const p of legal.patterns) {
      expect(p.why.length, p.match).toBeGreaterThan(10);
      expect(
        Object.keys(en).some((k) => new RegExp(p.match).test(k)),
        p.match,
      ).toBe(true);
    }
    for (const [key, why] of Object.entries(legal.keys))
      expect(why.length, key).toBeGreaterThan(10);
  });

  it("the exceptions are exactly the two family consent keys a ruling puts in every language", () => {
    // Held to docs/policies/ai-consent-texts.md per language by family-consent-wording.test.ts.
    expect(Object.keys(legal.except).sort()).toEqual(
      Object.values(FAMILY_CONSENT_WORDING_KEYS).sort(),
    );
    for (const [key, why] of Object.entries(legal.except)) {
      expect(key in en, key).toBe(true);
      expect(why, key).toContain("CTO ruling");
    }
  });

  it("every catalogue key docs/policies/ai-consent-texts.md names is a legal text or an exception", () => {
    const doc = readFileSync(join(ROOT, "docs/policies/ai-consent-texts.md"), "utf8");
    const named = [...new Set(doc.match(/[A-Za-z][\w-]*(?:\.[\w-]+)+/g) ?? [])].filter(
      (t) => t in en,
    );
    expect(named.length).toBeGreaterThan(10);
    const covered = new Set([...legalTextKeys(en, legal), ...Object.keys(legal.except)]);
    expect(named.filter((k) => !covered.has(k))).toEqual([]);
    // A key prefix the doc names (`console.assistant.notice.*`) is covered key by key.
    const prefixes = [...doc.matchAll(/`([\w.-]+)\.\*`/g)].map((m) => `${m[1]}.`);
    const underPrefix = Object.keys(en).filter((k) => prefixes.some((p) => k.startsWith(p)));
    expect(underPrefix.length).toBeGreaterThan(0);
    expect(underPrefix.filter((k) => !covered.has(k))).toEqual([]);
  });

  it("the first-use family consent, the consent banner and the legal settings are covered", () => {
    const keys = new Set(legalTextKeys(en, legal));
    for (const key of [
      "familyConsent.agree.label",
      "consent.body",
      "mobile.safety.consentKind.photo.description",
      "console.trialVideo.consent.text.guardian",
      "console.signup.academy.dpa",
      "setting.legal.foundingAgreement.version",
    ])
      expect(keys.has(key), key).toBe(true);
    expect(keys.has("familyConsent.point.storage.body")).toBe(false);
  });

  it("the guard reports a legal key translated in a catalogue, and nothing else", () => {
    const rules = {
      patterns: [{ match: "^consent\\.", why: "the consent banner" }],
      keys: { "x.terms": "an acceptance statement" },
      except: { "consent.ruled": "a ruling puts it in every language" },
    };
    const source = { "consent.body": "Yes", "consent.ruled": "R", "x.terms": "T", "x.ui": "Save" };
    expect(legalTextKeys(source, rules).sort()).toEqual(["consent.body", "x.terms"]);
    expect(
      translatedLegalTexts(source, { "consent.body": "Yes", "x.ui": "Speichern" }, rules),
    ).toEqual([]);
    expect(
      translatedLegalTexts(
        source,
        { "consent.body": "Ja", "consent.ruled": "R2", "x.terms": "T" },
        rules,
      ),
    ).toEqual(["consent.body"]);
  });
});
