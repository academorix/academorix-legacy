import { ACADEMORIX_CATALOGS } from "@academorix/i18n/definitions";
import { describe, expect, it } from "vitest";

import {
  CHECKLIST_LABELS,
  checklistItems,
  shouldPromptVerify,
  VERIFY_SNOOZE_MS,
} from "../first-run.function";

describe("verify-email prompt", () => {
  it("prompts only for an unverified address, and not again for a week after Skip", () => {
    expect(shouldPromptVerify({ emailVerified: false, skippedAt: null, now: 1 })).toBe(true);
    expect(shouldPromptVerify({ emailVerified: true, skippedAt: null, now: 1 })).toBe(false);
    expect(shouldPromptVerify({ emailVerified: undefined, skippedAt: null, now: 1 })).toBe(false);
    expect(shouldPromptVerify({ emailVerified: false, skippedAt: 100, now: 100 + 1000 })).toBe(
      false,
    );
    expect(
      shouldPromptVerify({ emailVerified: false, skippedAt: 100, now: 100 + VERIFY_SNOOZE_MS }),
    ).toBe(true);
  });
});

describe("first-run checklist", () => {
  const base = {
    emailVerified: false,
    setupComplete: false,
    notificationsOn: false,
    canInvite: false,
    invited: false,
  };
  it("lists the items in order and the invite row only for staff", () => {
    expect(checklistItems(base).map((i) => i.id)).toEqual([
      "verifyEmail",
      "setup",
      "notifications",
    ]);
    expect(
      checklistItems({ ...base, canInvite: true })
        .map((i) => i.id)
        .at(-1),
    ).toBe("invite");
  });
  it("adds the arrival item after setup once the summary has it", () => {
    expect(checklistItems({ ...base, arrivalComplete: false }).slice(1, 3)).toEqual([
      { id: "setup", done: false },
      { id: "arrival", done: false },
    ]);
    expect(checklistItems({ ...base, arrivalComplete: true })[2]).toEqual({
      id: "arrival",
      done: true,
    });
  });
  it("marks done items and skips ones still loading", () => {
    const items = checklistItems({ ...base, emailVerified: true, setupComplete: undefined });
    expect(items).toEqual([
      { id: "verifyEmail", done: true },
      { id: "notifications", done: false },
    ]);
  });
  // Walkthrough 2026-11-11: the Arabic Home listed "أكمل الإعداد" twice (setup and arrival).
  it("words every row differently in every language", () => {
    for (const [code, catalog] of Object.entries(ACADEMORIX_CATALOGS)) {
      const labels = Object.values(CHECKLIST_LABELS).map(
        (k) => (catalog as Record<string, string>)[k],
      );
      expect([code, labels.every(Boolean)]).toEqual([code, true]);
      expect([code, new Set(labels).size]).toEqual([code, labels.length]);
    }
  });
});
