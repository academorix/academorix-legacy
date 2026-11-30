import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  consoleFamilyConsentGate,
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
  assert.match(src, /<p className="type-small text-muted">\{t\(p\.body\)\}<\/p>/);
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
