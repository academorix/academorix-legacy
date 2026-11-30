import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { FAMILY_CONSENT_ROUTE, needsFamilyConsentStep } from "../family-consent.function";

const blocked = { state: "required" as const, blocking: true, canRecord: true };
const given = { state: "given" as const, blocking: false, canRecord: true };
const bumped = { state: "ask_again" as const, blocking: true, canRecord: true };

describe("first-use family consent gate (owner decision 27 Nov 2026)", () => {
  it("sends a guardian who has not answered to the step from any screen", () => {
    expect(needsFamilyConsentStep(blocked, "/family/home", false)).toBe(true);
    expect(needsFamilyConsentStep(blocked, "/footbar/connect/ath_1", false)).toBe(true);
    expect(needsFamilyConsentStep(blocked, "/onboarding", false)).toBe(true);
  });

  it("lets the guardian in once consent is given", () => {
    expect(needsFamilyConsentStep(given, "/family/home", false)).toBe(false);
  });

  it("asks again after a version bump", () => {
    expect(needsFamilyConsentStep(bumped, "/family/home", false)).toBe(true);
  });

  it("never holds a member with no child here, or while the answer is not in", () => {
    const none = { state: "not_needed" as const, blocking: false, canRecord: true };
    expect(needsFamilyConsentStep(none, "/coach/today", false)).toBe(false);
    expect(needsFamilyConsentStep(undefined, "/family/home", false)).toBe(false);
  });

  it("keeps the step, academy and profile choice and the security step reachable", () => {
    for (const p of [
      FAMILY_CONSENT_ROUTE,
      "/switch-academy",
      "/switch-profile",
      "/security/required",
    ])
      expect(needsFamilyConsentStep(blocked, p, false)).toBe(false);
  });

  it("explains a read-only academy once per run, then lets the guardian go on", () => {
    const ro = { ...blocked, canRecord: false };
    expect(needsFamilyConsentStep(ro, "/family/home", false)).toBe(true);
    expect(needsFamilyConsentStep(ro, "/family/home", true)).toBe(false);
  });
});

describe("the consent step sends nothing to analytics or notifications", () => {
  const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const files = [
    "../../app/family-consent.tsx",
    "../../components/family-consent/family-consent-guard.tsx",
    "../../components/family-consent/child-consent-notice.tsx",
  ];

  it("no analytics call, no notification, no consent text outside the catalogue", () => {
    for (const f of files) {
      const src = read(f);
      expect(src, f).not.toMatch(/@academorix\/analytics|useAnalytics|track\(|capture\(/);
      expect(src, f).not.toMatch(/scheduleNotification|presentNotification|expo-notifications/);
      // Every word comes from the catalogue: no English consent sentence in the source.
      expect(src, f).not.toMatch(/Google Cloud|Doha|United States/);
    }
  });
});

describe("the storage and processing points are location lines (ui.md Flags, CTO 30 Nov 2026)", () => {
  const src = readFileSync(
    fileURLToPath(new URL("../../app/family-consent.tsx", import.meta.url)),
    "utf8",
  );

  it("uses the map pin, then the place in words, never Database, the globe or a flag", () => {
    // ACA-2872 r2: "Where it is stored" carries the pin too.
    expect(src).toMatch(
      /icon: MapPin,\s*title: "familyConsent\.point\.storage\.title",\s*body: FAMILY_CONSENT_WORDING_KEYS\.storage,/,
    );
    expect(src).toMatch(
      /icon: MapPin,\s*title: "familyConsent\.point\.processing\.title",\s*body: FAMILY_CONSENT_WORDING_KEYS\.processing,/,
    );
    expect(src).not.toMatch(/\bDatabase\b/);
    expect(src).not.toMatch(/\bGlobe\b/);
    expect(src).not.toMatch(/country-flag-icons/);
    expect(src).not.toMatch(/\bmirror\b/);
    // Read out as one row (title, then the words that name the places); the pin is not mirrored.
    expect(src).toMatch(/accessibilityLabel=\{`\$\{t\(p\.title\)\}\. \$\{t\(p\.body\)\}`\}/);
    expect(src).toMatch(/<Icon as=\{p\.icon\} size=\{20\} color="foreground" \/>/);
  });
});

describe("the step answers with the words this build carries (round-1 review D1)", () => {
  const src = readFileSync(
    fileURLToPath(new URL("../../app/family-consent.tsx", import.meta.url)),
    "utf8",
  );

  it("sends and shows the bundled FAMILY_CONSENT_VERSION, never the server's version", () => {
    expect(src).toMatch(/version: FAMILY_CONSENT_VERSION, channel: "mobile"/);
    expect(src).toMatch(/familyConsent\.step\.version", \{ version: FAMILY_CONSENT_VERSION \}/);
    expect(src).not.toMatch(/version: s\.version/);
  });

  it("asks to update the app instead of offering Agree when the versions differ", () => {
    expect(src).toMatch(/familyConsentAnswerMode\(s\.version\)/);
    expect(src).toMatch(/familyConsent\.outdated\.appTitle/);
    expect(src).toMatch(/blocking && !readOnly && !outdated/);
  });
});
