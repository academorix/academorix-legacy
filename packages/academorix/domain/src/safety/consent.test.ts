import { describe, expect, it } from "vitest";

import { CONSENT_CENTER_LABELS } from "./consent";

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
  "United States",
  "directly in the app",
] as const;

describe("the AI consent text", () => {
  it("lists what is sent, where, and who reads it", () => {
    const t = CONSENT_CENTER_LABELS.ai.description;
    for (const item of AI_CONSENT_ITEMS) expect(t).toContain(item);
    expect(t).not.toContain("a coach checks");
  });
});
