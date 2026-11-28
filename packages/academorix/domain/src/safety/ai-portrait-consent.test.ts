import { describe, expect, it } from "vitest";

import { parseId } from "../ids";
import {
  AI_PORTRAIT_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  CONSENT_RECORD_KINDS,
  CONSENT_TEXT_VERSIONS,
  SELF_DECIDED_CONSENT_KINDS,
  aiConsentGranted,
  aiPortraitGranted,
  consentGrantCurrent,
  consentTextVersion,
  consentWordingApproved,
  currentConsents,
  isDraftConsentTextVersion,
  type ConsentCenterKind,
  type ConsentEntry,
} from "./consent";

// Media day (MD-2, ACA-1095): the separate "AI portrait" consent kind, with versioned wording that
// is a draft until the owner and counsel have read it.

const ath = parseId("athlete", "ath_x");
const guardian = parseId("user", "usr_g");
let n = 0;
const entry = (
  kind: ConsentCenterKind,
  granted: boolean,
  textVersion: string | null = consentTextVersion(kind),
): ConsentEntry => ({
  id: `cns_${n}`,
  athleteId: ath,
  kind,
  granted,
  by: guardian,
  byName: "Guardian",
  at: new Date(Date.UTC(2026, 10, 1, 0, n++)).toISOString(),
  note: null,
  textVersion,
});

describe("the AI portrait consent kind (ACA-1095)", () => {
  it("is its own kind in the record, decided by an adult athlete for themselves", () => {
    expect(CONSENT_RECORD_KINDS).toContain("ai_portrait");
    expect(SELF_DECIDED_CONSENT_KINDS).toContain("ai_portrait");
    expect(CONSENT_CENTER_LABELS.ai_portrait.label).toBe("AI portrait");
  });

  it("has versioned wording, and the version says it is still a draft", () => {
    expect(consentTextVersion("ai_portrait")).toBe(AI_PORTRAIT_CONSENT_TEXT_VERSION);
    expect(AI_PORTRAIT_CONSENT_TEXT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+-draft$/);
    expect(isDraftConsentTextVersion(AI_PORTRAIT_CONSENT_TEXT_VERSION)).toBe(true);
    expect(consentWordingApproved("ai_portrait")).toBe(false);
  });

  it("a draft-worded kind is not listed in the Consent Centre; every approved kind is, in order", () => {
    expect(CONSENT_CENTER_KINDS).not.toContain("ai_portrait");
    expect(CONSENT_CENTER_KINDS).toEqual(CONSENT_RECORD_KINDS.filter((k) => k !== "ai_portrait"));
    for (const k of CONSENT_CENTER_KINDS) expect(consentWordingApproved(k)).toBe(true);
    // Every other versioned text is approved: only `-draft` versions hold a kind back.
    const others = Object.entries(CONSENT_TEXT_VERSIONS).filter(([k]) => k !== "ai_portrait");
    for (const [, v] of others) expect(isDraftConsentTextVersion(v)).toBe(false);
    expect(isDraftConsentTextVersion(null)).toBe(false);
    expect(isDraftConsentTextVersion("2026-12-01.1")).toBe(false);
  });

  it("the record reads its state like any kind: no decision is no", () => {
    const c = currentConsents([], ath);
    expect(c.ai_portrait).toEqual({
      granted: false,
      at: null,
      byName: null,
      textVersion: null,
      askAgain: false,
    });
  });

  it("no yes to draft words counts, for a child or an adult, whatever version it carries", () => {
    const photo = entry("photo", true);
    for (const v of [AI_PORTRAIT_CONSENT_TEXT_VERSION, null, "2026-12-01.1"]) {
      const yes = entry("ai_portrait", true, v);
      expect(consentGrantCurrent("ai_portrait", { granted: true, textVersion: v })).toBe(false);
      expect(aiPortraitGranted([photo, yes], ath)).toBe(false);
      expect(aiPortraitGranted([yes], ath, true)).toBe(false);
      // The recorded answer stays a yes; it is asked again rather than counted.
      expect(currentConsents([photo, yes], ath).ai_portrait.askAgain).toBe(true);
    }
  });

  it("the draft rule touches only draft-worded kinds", () => {
    expect(aiConsentGranted([entry("ai", true)], ath)).toBe(true);
    expect(consentGrantCurrent("marketing", { granted: true, textVersion: null })).toBe(true);
  });

  it("the description says what the owner decided, and is the text the version stands for", () => {
    const t = CONSENT_CENTER_LABELS.ai_portrait.description;
    for (const words of [
      "face stays as it is",
      "kit, the light and the background",
      "you approve it before anyone else sees it",
      "marked as AI-made",
      "unless you also say yes to Marketing",
      "never used to train AI",
      "If you withdraw",
    ])
      expect(t).toContain(words);
    expect(t).not.toMatch(/draft/i);
  });
});
