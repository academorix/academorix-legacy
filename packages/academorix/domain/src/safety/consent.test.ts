import { describe, expect, it } from "vitest";

import {
  AI_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  consentTextVersion,
} from "./consent";

/*
 * Review F8: the AI consent is opt-in, so its text must name everything a capability sends about
 * the child (assistant context.ts, Studio AI) and must not promise a coach reads every result:
 * family and adult-athlete answers are read directly in the app. The app's en / self texts are
 * checked against this one in services/care/safety/consent-text.test.ts.
 */
const AI_CONSENT_ITEMS = [
  "first name",
  "age",
  "teams",
  "squad role",
  "shirt number",
  "attendance",
  "register status",
  "assessment results",
  "session balances",
  "invoice lines",
  "outside Qatar",
  "Claude API in the United States",
  "Amazon Bedrock in the EU (Sweden)",
  "is hosted on Google Cloud in Doha, Qatar",
  "directly in the app",
] as const;

describe("the AI consent text", () => {
  it("lists what is sent, where, and who reads it", () => {
    const t = CONSENT_CENTER_LABELS.ai.description;
    for (const item of AI_CONSENT_ITEMS) expect(t).toContain(item);
    expect(t).not.toContain("a coach checks");
  });
});

describe("the AI consent text version (A9)", () => {
  it("the AI kind is versioned at the current version; so are the video kinds, nothing else", () => {
    expect(consentTextVersion("ai")).toBe(AI_CONSENT_TEXT_VERSION);
    expect(AI_CONSENT_TEXT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    // The video analysis (B1) and skills challenges (B11) texts carry their own versions.
    const versioned = ["ai", "video_analysis", "skills_challenges"];
    for (const k of versioned)
      expect(consentTextVersion(k as never)).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    for (const k of CONSENT_CENTER_KINDS.filter((x) => !versioned.includes(x)))
      expect(consentTextVersion(k)).toBeNull();
  });
});
