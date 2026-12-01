import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import {
  APPROVED_LEGAL_LOCALES,
  LEGAL_KEY_PATTERN,
  LEGAL_WORDING_PATTERN,
  legalCandidates,
  legalFallbackKeys,
  looksLegal,
  parseLegalReview,
  unclearedLegalTranslations,
  type LegalReview,
} from "./legal-detector";

/*
 * CTO ruling of 29 Nov 2026: a machine-translated catalogue never carries legal or consent text.
 * Backported to main from development by ACA-2987 (hotfix #5). The test flags every key whose name
 * or English wording looks legal and fails when a catalogue that is not approved (anything but
 * English and Arabic: main records no native review for any other language) carries other words
 * for it, unless legal-detector.json allows the key as a false positive, with its reason. A real
 * legal text is listed in legal-fallback.keys (generated, see legal-fallback.test.ts) and leaves
 * the catalogue, so the reader sees the approved English.
 */

const PKG = fileURLToPath(new URL("../../", import.meta.url));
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
    "Remove each from the catalogue and regenerate legal-fallback.keys (the reader sees the approved English),",
    "or clear it in legal-detector.json (allow, with the reason it is not legal text).",
  ].join("\n");
const en = catalog("locales/en.json");

/**
 * The four consent refusal messages main hotfix #4 (hotfix/adult-consent-guardian-2026-12-01) adds
 * to en.json, with that hotfix's English. The detector flags them by name (`_consent`), but each
 * refuses a request; nothing is agreed to. legal-detector.json allows them ahead of hotfix #4, so
 * the two hotfixes land in either order: an allowed key en.json lacks clears nothing and changes no
 * output (the detector and the generator only look at keys en.json has).
 */
const REFUSALS_FROM_HOTFIX_4: Readonly<Record<string, string>> = {
  "error.code.people_adult_decides_consent": "This is now the athlete's own decision.",
  "error.code.safety_adult_decides_consent": "This is now the athlete's own decision.",
  "error.code.wearables_adult_decides_consent": "This is now the athlete's own decision.",
  "error.code.wearables_consent_age_unreadable":
    "We couldn't check who decides this consent just now. Try again in a moment.",
};
const approved: readonly string[] = APPROVED_LEGAL_LOCALES;
const machine = ACADEMORIX_LOCALES.list()
  .filter((l) => !l.qa && !approved.includes(l.code))
  .map((l) => l.code);

describe("the legal-text detector finds legal and consent text on its own", () => {
  it("runs on every catalogue that is not approved: all but English and Arabic", () => {
    const own = ACADEMORIX_LOCALES.list().filter((l) => !l.qa && !machine.includes(l.code));
    expect(own.map((l) => l.code).sort()).toEqual(["ar", "en"]);
    expect(machine.length).toBe(13);
  });

  for (const code of machine)
    it(`${code}: no key that looks legal differs from English unless the review clears it`, () => {
      const missed = unclearedLegalTranslations(en, catalog(`locales/${code}.json`), code, review);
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
        // A refusal hotfix #4 brings may be allowed before en.json has it; any other key must exist.
        const english = en[key] ?? REFUSALS_FROM_HOTFIX_4[key];
        expect(english, `${key} is not in en.json`).toBeDefined();
        expect(looksLegal(key, english ?? ""), `${key} no longer looks legal`).toBe(true);
        expect(Object.hasOwn(review.except, key), `${key} is also an exception`).toBe(false);
      }
    }
    expect(seen.size).toBeGreaterThan(100);
  });

  it("an allow-listed refusal key is not flagged, before or after hotfix #4 adds it", () => {
    const keys = Object.keys(REFUSALS_FROM_HOTFIX_4);
    // Allowed, in one group whose reason says it is a refusal and nothing is agreed to.
    const group = review.allow.find((g) => keys.every((k) => g.keys.includes(k)));
    expect(group?.why).toContain("error/refusal message, nothing is agreed to");
    // With hotfix #4's English in the source, the detector still looks at them (they look legal)...
    const withRefusals = { ...en, ...REFUSALS_FROM_HOTFIX_4 };
    for (const key of keys) expect(legalCandidates(withRefusals), key).toContain(key);
    // ...but the allow list clears them: never on legal-fallback.keys, never a missed translation.
    const listed = legalFallbackKeys(withRefusals, review);
    for (const key of keys) expect(listed, key).not.toContain(key);
    const ru = {
      "error.code.safety_adult_decides_consent": "Теперь это решение принимает сам спортсмен.",
    };
    expect(unclearedLegalTranslations(withRefusals, ru, "ru", review)).toEqual([]);
    // Without the allow list the same Russian text would be reported.
    const unallowed: LegalReview = { ...review, allow: review.allow.filter((g) => g !== group) };
    expect(unclearedLegalTranslations(withRefusals, ru, "ru", unallowed)).toEqual([
      "error.code.safety_adult_decides_consent",
    ]);
    // Allowed ahead of hotfix #4, a key en.json lacks changes nothing: the list is the same.
    const enBefore = Object.fromEntries(Object.entries(en).filter(([k]) => !keys.includes(k)));
    expect(legalFallbackKeys(enBefore, review)).toEqual(legalFallbackKeys(enBefore, unallowed));
  });

  it("no exceptions and no per-language sign-offs on main: only English and Arabic are approved", () => {
    // Fail-closed (ACA-2987): nothing but the allow list of false positives clears a flagged key.
    expect(review.except).toEqual({});
    expect(review.reviewed).toEqual({});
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
    ]) {
      expect(key in en, `${key} is not in en.json`).toBe(true);
      expect(looksLegal(key, en[key] ?? ""), key).toBe(true);
    }
  });
});

/*
 * The desktop app's own words (apps/console/src/desktop-strings, read by the console's
 * lib/desktop-i18n.ts) are a second catalogue the detector scans (ACA-2987): its first-run privacy
 * choice and the Privacy / Terms menu items are legal text. Every locale file there but en and ar
 * must leave them to English.
 */
const DESKTOP = join(PKG, "..", "..", "..", "apps", "console", "src", "desktop-strings");
const desktopFiles = readdirSync(DESKTOP)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -".json".length));
const desktop = (code: string): Record<string, string> => {
  const v: unknown = JSON.parse(readFileSync(join(DESKTOP, `${code}.json`), "utf8"));
  if (!isCatalog(v)) throw new Error(`desktop-strings/${code}.json is not a flat catalogue`);
  return v;
};
const desktopEn = desktop("en");

describe("the legal-text detector scans the desktop app's catalogue", () => {
  it("finds the desktop privacy choice and the Privacy / Terms menu items", () => {
    const flagged = legalCandidates(desktopEn);
    for (const key of [
      "console.desktop.welcome.privacy.title",
      "console.desktop.welcome.privacy.improve",
      "console.desktop.welcome.privacy.necessaryBody",
      "console.desktop.menu.privacy",
      "console.desktop.menu.terms",
    ])
      expect(flagged, key).toContain(key);
  });

  it("runs on every desktop catalogue that is not approved (Russian today)", () => {
    expect(desktopFiles).toContain("en");
    expect(desktopFiles.filter((c) => !approved.includes(c))).toContain("ru");
  });

  for (const code of desktopFiles.filter((c) => !approved.includes(c)))
    it(`desktop ${code}: no key that looks legal differs from English unless the review clears it`, () => {
      const missed = unclearedLegalTranslations(desktopEn, desktop(code), code, review);
      expect(missed, missedMessage(`desktop ${code}`, missed)).toEqual([]);
    });

  it("flags a desktop consent key re-added to Russian", () => {
    const ru = {
      ...desktop("ru"),
      "console.desktop.welcome.privacy.title": "Ваша конфиденциальность, ваш выбор.",
    };
    expect(unclearedLegalTranslations(desktopEn, ru, "ru", review)).toEqual([
      "console.desktop.welcome.privacy.title",
    ]);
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
