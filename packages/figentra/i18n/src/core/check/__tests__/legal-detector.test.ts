import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import { withPublicWords } from "../../definitions/public";
import { machineTranslatedLocales } from "../../define-locales";
import {
  LEGAL_KEY_PATTERN,
  LEGAL_WORDING_PATTERN,
  legalCandidates,
  legalFallbackKeys,
  looksLegal,
  parseLegalFallbackKeys,
  parseLegalReview,
  unclearedLegalTranslations,
  type LegalReview,
} from "../legal-detector";

/*
 * CTO ruling of 29 Nov 2026: a machine-translated catalogue never carries legal or consent text.
 * legal-texts.test.ts checks the keys check.config.json `legalTexts` names; this test does not
 * trust that list. It flags every key whose name or English wording looks legal and fails when a
 * catalogue with no native review recorded (`review` "machine" or nothing) carries other words for it, unless legal-detector.json
 * clears the key: reviewed (signed off for that language), allow (a false positive, with its
 * reason) or except (held by a ruling). A real legal text goes to `legalTexts` and leaves the
 * catalogue, so the reader sees the approved English.
 */

const PKG = fileURLToPath(new URL("../../../../", import.meta.url));
const readJson = (rel: string): unknown => JSON.parse(readFileSync(join(PKG, rel), "utf8"));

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

const review = parseLegalReview(readJson("legal-detector.json"));

/** The failure message: the locale, each missed key by name, and the two ways to settle it. */
const missedMessage = (code: string, missed: readonly string[]) =>
  [
    `${code}: ${missed.length} key(s) look like legal or consent text and carry machine-translated words:`,
    ...missed.map((k) => `  - ${k}`),
    "Remove each from the catalogue and add it to check.config.json legalTexts (the reader sees the approved English),",
    "or clear it in legal-detector.json (allow, with the reason it is not legal text; reviewed, with the sign-off).",
  ].join("\n");
/** The flat English catalogue (assets/lang/en.json). */
const flatEn = catalog("assets/lang/en.json");
/**
 * The English the detector judges: the flat catalogue plus the public namespaces' words under their old
 * dotted keys (ACA-3070), as scripts/check.mjs reads it (`readCatalogue`), so a move changes no verdict.
 */
const en = withPublicWords("en", flatEn);
const machine = machineTranslatedLocales(ACADEMORIX_LOCALES);

/**
 * The four consent refusal messages (CTO, 1 Dec 2026): the detector flags them by name
 * (`_consent`), but each refuses a request; nothing is agreed to. Main gets all four with hotfix
 * #4 (hotfix/adult-consent-guardian-2026-12-01). Development has only the safety one (worded "From
 * 18 an athlete decides their own consents ..."); its wearables refusals are named
 * `wearables_adult_athlete_decides` / `wearables_consent_giver_unknown` (behind
 * `wearables.footbarConsentFromEighteen`) and have no catalogue entry, and the people service has
 * no adult refusal of its own. An allowed key must exist in en.json, so only the present one is
 * allowed here.
 */
const REFUSAL_KEYS_ON_DEVELOPMENT = ["error.code.safety_adult_decides_consent"] as const;
const REFUSAL_KEYS_MAIN_ONLY = [
  "error.code.people_adult_decides_consent",
  "error.code.wearables_adult_decides_consent",
] as const;
/**
 * The age-unreadable refusals came to this train with the consent fail-closed tip (ACA-2584 R6,
 * 1481d3e46f): allowed, in the error and validation group, so never on legal-fallback.keys. ACA-3070
 * moved them out of en.json into the public `errors` namespace (@academorix/domain); the detector
 * still reads them under their old keys.
 */
const AGE_UNREADABLE_KEYS = [
  "error.code.safety_consent_age_unreadable",
  "error.code.wearables_consent_age_unreadable",
] as const;

describe("the legal-text detector finds legal and consent text without the legalTexts list", () => {
  it("runs on every catalogue with no native review recorded: all but English and Arabic", () => {
    const own = ACADEMORIX_LOCALES.list().filter((l) => !machine.includes(l.code));
    expect(own.map((l) => l.code).sort()).toEqual(["ar", "en"]);
    expect(machine.length).toBe(13);
  });

  for (const code of machine)
    it(`${code}: no key that looks legal differs from English unless the review clears it`, () => {
      const missed = unclearedLegalTranslations(
        en,
        catalog(`assets/lang/${code}.json`),
        code,
        review,
      );
      // Fails by name: each missed key on its own line, with what to do about it.
      expect(missed, missedMessage(code, missed)).toEqual([]);
    });

  it("every allowed key exists, looks legal and sits in one group with a reason", () => {
    const seen = new Set<string>();
    for (const group of review.allow) {
      expect(group.why.length, group.why).toBeGreaterThan(30);
      expect(group.keys.length, group.why).toBeGreaterThan(0);
      for (const key of group.keys) {
        expect(seen.has(key), `${key} is allowed twice`).toBe(false);
        seen.add(key);
        expect(key in en, `${key} is not in en.json`).toBe(true);
        expect(looksLegal(key, en[key] ?? ""), `${key} no longer looks legal`).toBe(true);
        expect(Object.hasOwn(review.except, key), `${key} is also an exception`).toBe(false);
      }
    }
    expect(seen.size).toBeGreaterThan(100);
  });

  it("an allow-listed refusal key is not flagged", () => {
    for (const key of REFUSAL_KEYS_MAIN_ONLY) expect(key in en, key).toBe(false);
    for (const key of AGE_UNREADABLE_KEYS) {
      expect(key in flatEn, `${key} left en.json for the errors namespace`).toBe(false);
      expect(key in en, key).toBe(true);
      expect(
        review.allow.some((g) => g.keys.includes(key)),
        key,
      ).toBe(true);
    }
    // Allowed, in one group whose reason says it is a refusal and nothing is agreed to.
    const group = review.allow.find((g) => g.keys.includes(REFUSAL_KEYS_ON_DEVELOPMENT[0]));
    expect(group?.why).toContain("error/refusal message, nothing is agreed to");
    for (const key of REFUSAL_KEYS_ON_DEVELOPMENT) {
      expect(group?.keys, key).toContain(key);
      // The detector still looks at it (its name looks legal)...
      expect(legalCandidates(en), key).toContain(key);
    }
    // ...but the allow list clears it: never on legal-fallback.keys, never a missed translation.
    const file = parseLegalFallbackKeys(readFileSync(join(PKG, "legal-fallback.keys"), "utf8"));
    for (const key of [...REFUSAL_KEYS_ON_DEVELOPMENT, ...AGE_UNREADABLE_KEYS]) {
      expect(legalFallbackKeys(en, review), key).not.toContain(key);
      expect(file.keys, key).not.toContain(key);
    }
    const ru = {
      "error.code.safety_adult_decides_consent":
        "С 18 лет спортсмен сам решает о своих согласиях в своём Центре согласий.",
    };
    expect(unclearedLegalTranslations(en, ru, "ru", review)).toEqual([]);
    // Without the allow group the same Russian text would be reported.
    const unallowed: LegalReview = { ...review, allow: review.allow.filter((g) => g !== group) };
    expect(unclearedLegalTranslations(en, ru, "ru", unallowed)).toEqual([
      "error.code.safety_adult_decides_consent",
    ]);
  });

  it("no exceptions: the CTO ruled the family consent points to English in these catalogues", () => {
    // CTO ruling of 29 Nov 2026 on the ACA-2523 conflict.
    expect(review.except).toEqual({});
    for (const key of ["familyConsent.point.storage.body", "familyConsent.point.processing.body"])
      expect(looksLegal(key, en[key] ?? ""), key).toBe(true);
  });

  it("a reviewed key names a known language, an existing key and its sign-off", () => {
    const codes = new Set<string>(ACADEMORIX_LOCALES.codes);
    for (const [code, keys] of Object.entries(review.reviewed)) {
      expect(codes.has(code), code).toBe(true);
      for (const [key, signOff] of Object.entries(keys)) {
        expect(key in en, `${code} ${key}`).toBe(true);
        expect(signOff.length, `${code} ${key}`).toBeGreaterThan(10);
      }
    }
  });

  it("would have caught the legal texts the 29 Nov verifier found", () => {
    for (const key of [
      "mobile.consent.intro",
      "mobile.documents.signForm.agree",
      "mobile.cardPhoto.agreeBody",
      "mobile.labels.consent.photo.description",
      "mobile.safety.consents.askAgainBody",
      "identity.uaePass.consent",
      "marketing.import.attest",
      "setting.support.chat.consent.description",
      "support.chat.privacy",
      "mobile.community.rules.accept",
      "mobile.skills.privacyNote",
      "mobile.safety.incident.signOffIntro",
      "mobile.event.booking.agreePayg",
      "console.apps.r172.consent.neverPay",
      "mobile.ai.connectors.consentIntro",
      "mobile.cardPhoto.withdrawBody",
    ])
      expect(looksLegal(key, en[key] ?? ""), key).toBe(true);
  });
});

describe("the detector's rules", () => {
  it("matches the legal words at the start of a key segment or a camelCase word", () => {
    for (const key of [
      "consent.body",
      "mobile.safety.consents.intro",
      "mobile.cardPhoto.agreeTitle",
      "marketing.import.attest",
      "mobile.skills.privacyNote",
      "setting.legal.gate",
      "console.signup.termsLink",
      "console.signup.academy.dpaLink",
      "mobile.safety.incident.signOffIntro",
      "mobile.community.rules.accept",
      "x.acceptRules",
    ])
      expect(LEGAL_KEY_PATTERN.test(key), key).toBe(true);
    for (const key of [
      "auth.security.addPasskey",
      "mobile.labels.relation.grandparent",
      "console.website.oldPage.open",
      "mobile.labels.ledger.cardPayment",
      "x.terminology",
      "x.updatedAt",
    ])
      expect(LEGAL_KEY_PATTERN.test(key), key).toBe(false);
  });

  it("matches first-person agreement, acting for someone, consent and privacy in English", () => {
    for (const text of [
      "I agree to pay {amount}.",
      "I accept the rules",
      "I understand this can't be undone",
      "I have read this and accept it",
      "Sign it on behalf of {athlete}.",
      "Open the Consent Centre",
      "Privacy choices",
      "Accept the terms of service",
      "Withdraw the photo agreement?",
      "No means a photo of {first} will not appear on the card.",
      "A coach appears only with their yes.",
    ])
      expect(LEGAL_WORDING_PATTERN.test(text), text).toBe(true);
    for (const text of ["Save", "Accept invitation", "Search terms", "I'm concerned"])
      expect(LEGAL_WORDING_PATTERN.test(text), text).toBe(false);
  });

  it("reports a translated candidate unless reviewed for that language, allowed or excepted", () => {
    const source = {
      "a.consent": "Yes",
      "b.consent": "Yes",
      "c.consent": "Yes",
      "d.consent": "Yes",
      "e.ui": "I agree",
      "f.ui": "Save",
    };
    const rules: LegalReview = {
      reviewed: { de: { "c.consent": "read by counsel, 1 Dec" } },
      allow: [{ why: "a status word, not consent wording", keys: ["b.consent"] }],
      except: { "d.consent": "a ruling" },
    };
    expect(legalCandidates(source)).toEqual([
      "a.consent",
      "b.consent",
      "c.consent",
      "d.consent",
      "e.ui",
    ]);
    const translated = {
      "a.consent": "Ja",
      "b.consent": "Ja",
      "c.consent": "Ja",
      "d.consent": "Ja",
      "e.ui": "Ich stimme zu",
      "f.ui": "Speichern",
    };
    expect(unclearedLegalTranslations(source, translated, "de", rules)).toEqual([
      "a.consent",
      "e.ui",
    ]);
    expect(unclearedLegalTranslations(source, translated, "tr", rules)).toEqual([
      "a.consent",
      "c.consent",
      "e.ui",
    ]);
    expect(unclearedLegalTranslations(source, { "a.consent": "Yes" }, "de", rules)).toEqual([]);
  });

  it("names every missed key in the failure message", () => {
    const message = missedMessage("de", ["mobile.consent.intro", "x.acceptRules"]);
    expect(message).toContain("de: 2 key(s)");
    expect(message).toContain("\n  - mobile.consent.intro\n");
    expect(message).toContain("\n  - x.acceptRules\n");
  });

  it("refuses a review file of another shape", () => {
    expect(() => parseLegalReview({ reviewed: {}, allow: [{ why: "x" }], except: {} })).toThrow();
    expect(() => parseLegalReview({ reviewed: [], allow: [], except: {} })).toThrow();
    expect(parseLegalReview({ reviewed: {}, allow: [], except: {} })).toEqual({
      reviewed: {},
      allow: [],
      except: {},
    });
  });
});
