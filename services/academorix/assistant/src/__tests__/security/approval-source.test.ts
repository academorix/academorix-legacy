import { describe, expect, it } from "vitest";

import {
  ACCEPTED_APPROVAL_SOURCES,
  approvalSourceAccepted,
  channelNeedsPress,
  REFUSED_APPROVAL_SOURCES,
} from "../../modules/ai_consent/functions/security/approval-source";

/*
 * Threat SA (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): no approval from anything the model can
 * write or relay. confirm-rule.ts (`confirmationApproved`, `pressAllowed`) applies these.
 */

describe("approval sources", () => {
  it("accepts only controls the model can't operate", () => {
    for (const s of ACCEPTED_APPROVAL_SOURCES) expect(approvalSourceAccepted(s), s).toBe(true);
  });

  it("refuses tool input, chat text, model text and typed channel text", () => {
    for (const s of REFUSED_APPROVAL_SOURCES) expect(approvalSourceAccepted(s), s).toBe(false);
  });

  it("refuses look-alikes and anything that is not the exact word", () => {
    for (const s of [
      "IN_APP_PRESS",
      " in_app_press",
      "in_app_press ",
      "yes",
      "approve",
      "approved",
      "true",
      "",
      true,
      1,
      null,
      undefined,
      { source: "in_app_press" },
      ["in_app_press"],
    ])
      expect(approvalSourceAccepted(s), JSON.stringify(s) ?? String(s)).toBe(false);
  });

  it("the two lists are disjoint", () => {
    const accepted = new Set<string>(ACCEPTED_APPROVAL_SOURCES);
    for (const s of REFUSED_APPROVAL_SOURCES) expect(accepted.has(s), s).toBe(false);
  });
});

describe("which channels need a recorded press", () => {
  it("chat does not (the token's return is the in-app press); every other channel does", () => {
    expect(channelNeedsPress("chat")).toBe(false);
    for (const c of ["mcp", "whatsapp", "telegram", "email", "apple", "", "Chat", "unknown"])
      expect(channelNeedsPress(c), c).toBe(true);
  });
});
