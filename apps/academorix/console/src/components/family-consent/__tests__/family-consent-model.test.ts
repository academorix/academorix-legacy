import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { FAMILY_CONSENT_WORDING_KEYS } from "@academorix/domain";
import { createI18n, pendingReviewLine, TRANSLATION_PENDING_REVIEW_KEY } from "@academorix/i18n";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import {
  consoleFamilyConsentGate,
  familyConsentStepWordKeys,
  FAMILY_CONSENT_STATE_ORDER,
  familyConsentOutstanding,
  familyConsentReportWord,
  familyConsentRowSearch,
} from "../family-consent-model.ts";

const ok = (data: {
  state: "not_needed" | "given" | "ask_again" | "required";
  blocking: boolean;
  canRecord?: boolean;
}) => ({
  data: { canRecord: true, ...data },
  isPending: false,
  isError: false,
});

test("a guardian who has not consented is held at the step before the console opens", () => {
  assert.equal(consoleFamilyConsentGate(ok({ state: "required", blocking: true }), false), "step");
});

test("after consent the console opens", () => {
  assert.equal(consoleFamilyConsentGate(ok({ state: "given", blocking: false }), false), "console");
});

test("a version bump holds the guardian at the step again", () => {
  assert.equal(consoleFamilyConsentGate(ok({ state: "ask_again", blocking: true }), false), "step");
});

test("staff with no child here never see the step", () => {
  assert.equal(
    consoleFamilyConsentGate(ok({ state: "not_needed", blocking: false }), false),
    "console",
  );
});

test("a read-only academy explains once per tab, then lets the guardian in", () => {
  const ro = ok({ state: "required", blocking: true, canRecord: false });
  assert.equal(consoleFamilyConsentGate(ro, false), "read_only");
  assert.equal(consoleFamilyConsentGate(ro, true), "console");
});

test("the console waits for the answer, and a failed read never locks anyone out", () => {
  assert.equal(consoleFamilyConsentGate({ isPending: true, isError: false }, false), "wait");
  assert.equal(consoleFamilyConsentGate({ isPending: false, isError: true }, false), "console");
});

test("the report says each family's state in words with a tone, never colour alone", () => {
  assert.deepEqual(familyConsentReportWord("given"), { word: "given", tone: "success" });
  assert.deepEqual(familyConsentReportWord("ask_again"), { word: "askAgain", tone: "warning" });
  assert.deepEqual(familyConsentReportWord("required"), { word: "required", tone: "muted" });
  assert.ok(FAMILY_CONSENT_STATE_ORDER.required < FAMILY_CONSENT_STATE_ORDER.given);
});

test("the report searches guardians and children, and counts who still has to answer", () => {
  assert.equal(
    familyConsentRowSearch({
      guardianName: "Sara Haddad",
      children: [{ athleteName: "Omar H." }, { athleteName: "Lina H." }],
    }),
    "Sara Haddad Omar H. Lina H.",
  );
  assert.equal(familyConsentOutstanding({ askAgain: 2, required: 3 }), 5);
});

test("the storage and processing points use the map pin, then the place in words (ui.md Flags)", () => {
  const src = readFileSync(
    fileURLToPath(new URL("../family-consent-step.tsx", import.meta.url)),
    "utf8",
  );
  // ACA-2872 r2: "Where it is stored" is a location line too, so it carries the pin, not Database.
  assert.match(
    src,
    /icon: MapPin,\s*title: "familyConsent\.point\.storage\.title",\s*body: FAMILY_CONSENT_WORDING_KEYS\.storage,/,
  );
  assert.match(
    src,
    /icon: MapPin,\s*title: "familyConsent\.point\.processing\.title",\s*body: FAMILY_CONSENT_WORDING_KEYS\.processing,/,
  );
  assert.doesNotMatch(src, /\bDatabase\b/, "the Database icon does not say location");
  assert.doesNotMatch(src, /\bGlobe\b/, "the globe is the language switcher's");
  assert.doesNotMatch(src, /country-flag-icons|DataRegionFlag/, "never a flag on a location line");
  // Not mirrored in RTL: the pin points down, not along the line.
  assert.doesNotMatch(src, /<Icon[^>]*rtl:/);
  // The pin is decorative; the place is the words beside it.
  assert.match(src, /<Icon aria-hidden className="size-4" \/>/);
  // ACA-3020: the body is drawn through `T`, which marks an English fallback (lang, dir).
  assert.match(src, /<p className="type-small text-muted">\s*<T k=\{p\.body\} \/>\s*<\/p>/);
});

test("the step answers with the words this bundle carries, and asks to reload otherwise", () => {
  const src = readFileSync(
    fileURLToPath(new URL("../family-consent-step.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(src, /version: FAMILY_CONSENT_VERSION, channel: "console"/);
  assert.match(src, /familyConsent\.step\.version", \{ version: FAMILY_CONSENT_VERSION \}/);
  assert.doesNotMatch(src, /version: status\.version/);
  assert.match(src, /familyConsentAnswerMode\(status\.version\)/);
  assert.match(src, /familyConsent\.outdated\.webTitle/);
  assert.match(src, /window\.location\.reload\(\)/);
});

/*
 * ACA-3029 (CTO: a consent-clarity gap, not cosmetic): a reader whose language has no reviewed
 * consent text sees the step in the approved English (legal-fallback.keys) and the "translation
 * pending review" line in their own language; Arabic, an approved locale, shows its own words and no
 * line. The step draws the line from `pendingReviewLine` over every word it shows.
 */
const catalogue = (lang: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          `../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`,
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  );
const translator = (lang: "ur" | "ar") =>
  createI18n({
    locales: ACADEMORIX_LOCALES,
    catalogs: { en: catalogue("en"), [lang]: catalogue(lang) },
    locale: lang,
  }).t;
/** The points and document names the step adds to its own words (`POINTS`, `DOCUMENT_LABEL`). */
const POINT_AND_DOCUMENT_KEYS = [
  "familyConsent.point.use.title",
  "familyConsent.point.use.body",
  "familyConsent.point.storage.title",
  FAMILY_CONSENT_WORDING_KEYS.storage,
  "familyConsent.point.processing.title",
  FAMILY_CONSENT_WORDING_KEYS.processing,
  "familyConsent.point.until.title",
  "familyConsent.point.until.body",
  "familyConsent.document.privacy_notice",
  "familyConsent.document.dpa",
  "familyConsent.document.sub_processors",
];
const VIEWS = [
  { again: false, readOnly: false, outdated: false },
  { again: true, readOnly: false, outdated: false },
  { again: false, readOnly: true, outdated: false },
  { again: false, readOnly: false, outdated: true },
] as const;

test("Urdu: the step reads in the approved English with the pending-review line in Urdu", () => {
  const t = translator("ur");
  const line = catalogue("ur")[TRANSLATION_PENDING_REVIEW_KEY];
  assert.ok(line, "ur carries the pending-review line");
  for (const view of VIEWS) {
    const words = familyConsentStepWordKeys(view);
    for (const key of words) assert.equal(t.langOf(key), "en", `ur ${key} falls back to English`);
    assert.equal(pendingReviewLine(t, words), line, JSON.stringify(view));
    assert.equal(pendingReviewLine(t, [...words, ...POINT_AND_DOCUMENT_KEYS]), line);
  }
  // The points alone (the same words on every view) already bring the line.
  assert.equal(pendingReviewLine(t, POINT_AND_DOCUMENT_KEYS), line);
});

test("Arabic, an approved locale: the step shows its own words and no pending-review line", () => {
  const t = translator("ar");
  const ar = catalogue("ar");
  for (const view of VIEWS) {
    const keys = [...familyConsentStepWordKeys(view), ...POINT_AND_DOCUMENT_KEYS];
    for (const key of keys) {
      assert.ok(ar[key], `ar carries ${key}`);
      assert.equal(t.langOf(key), null, `ar ${key}`);
    }
    assert.equal(pendingReviewLine(t, keys), null, JSON.stringify(view));
  }
});

test("each view lists the words it shows: header, documents, and agree, reload or continue", () => {
  const first = familyConsentStepWordKeys(VIEWS[0]);
  assert.ok(
    first.includes("familyConsent.step.title") && first.includes("familyConsent.agree.label"),
  );
  assert.ok(familyConsentStepWordKeys(VIEWS[1]).includes("familyConsent.step.titleAgain"));
  assert.ok(familyConsentStepWordKeys(VIEWS[2]).includes("familyConsent.readOnly.body"));
  assert.ok(familyConsentStepWordKeys(VIEWS[3]).includes("familyConsent.outdated.webBody"));
  const en = catalogue("en");
  for (const view of VIEWS)
    for (const key of familyConsentStepWordKeys(view)) assert.ok(en[key], `en carries ${key}`);
});

test("the step draws the pending-review line under its header from every word it shows", () => {
  const src = readFileSync(
    fileURLToPath(new URL("../family-consent-step.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(
    src,
    /const pending = pendingReviewLine\(t, \[\s*\.\.\.familyConsentStepWordKeys\(\{ again, readOnly, outdated \}\),\s*\.\.\.POINTS\.flatMap\(\(p\) => \[p\.title, p\.body\]\),\s*\.\.\.status\.documents\.map\(\(d\) => DOCUMENT_LABEL\[d\.kind\]\),\s*\]\);/,
  );
  assert.match(
    src,
    /\{pending \? \(\s*<p className="type-caption text-muted" data-testid="family-consent-pending-review">\s*\{pending\}\s*<\/p>\s*\) : null\}/,
  );
  // Every point the step shows is in the test's list, so the Urdu and Arabic cases cover them.
  for (const m of src.matchAll(/(title|body): "(familyConsent\.point\.[a-z.]+)"/g))
    assert.ok(POINT_AND_DOCUMENT_KEYS.includes(m[2] ?? ""), m[2]);
});
