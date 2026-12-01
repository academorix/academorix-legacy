import { describe, expect, it } from "vitest";

import { readSource } from "../contract";

/**
 * Failure toasts go through the one shared path `toastFailure` (components/commerce/feedback): error
 * haptic, a fixed label as the title, the server's message as the description, `aborted` as
 * "changed meanwhile". This file covers its group C; a hand-written `variant: "danger"` toast in
 * these files is allowed only where listed in KEPT, with the reason.
 */
// app/help/index.tsx left the list with its only failure toast, the support chat (ACA-2884).
const CONVERTED = [
  "src/app/help/index.tsx",
  "src/app/calendar-subscribe.tsx",
  "src/app/notifications/preferences.tsx",
  "src/components/notifications/notification-row.tsx",
  "src/components/appearance/app-icon-picker.tsx",
  "src/components/event/event-detail.tsx",
  "src/components/family/use-rsvp-action.ts",
  "src/components/settings/user-settings.tsx",
  "src/components/settings/tours-settings.tsx",
  "src/components/ai/chat/use-chat-turns.ts",
  "src/components/shared/ocr-read.tsx",
  "src/functions/desk-check-in.function.ts",
  "src/components/onboarding/use-character-pick.ts",
] as const;

/** Files that keep a literal `variant: "danger"`: how many, and why. */
const KEPT: Record<string, { count: number; reason: string }> = {
  "src/functions/leave-guard.function.ts": {
    count: 1,
    reason:
      "'still unsent' is a count message after the queue was flushed, not an API failure: no error object exists",
  },
};

const FILES = [...CONVERTED, ...Object.keys(KEPT)];

const dangerLiterals = (src: string) => (src.match(/variant:\s*"danger"/g) ?? []).length;

describe("failure toasts use toastFailure (group C)", () => {
  for (const file of FILES) {
    it(`${file}: no hand-written danger toast beyond the kept list`, () => {
      expect(dangerLiterals(readSource(file))).toBe(KEPT[file]?.count ?? 0);
    });
  }

  for (const file of CONVERTED) {
    it(`${file}: imports and calls toastFailure`, () => {
      const src = readSource(file);
      expect(src).toMatch(
        /import \{[^}]*\btoastFailure\b[^}]*\} from "@\/src\/components\/commerce\/feedback"/,
      );
      expect(src).toMatch(/toastFailure\(/);
    });
  }

  it("every kept site has a reason", () => {
    for (const [file, k] of Object.entries(KEPT)) {
      expect(k.reason.length, file).toBeGreaterThan(10);
    }
  });

  it("the chat turns keep the error haptic only where no toast is shown", () => {
    const src = readSource("src/components/ai/chat/use-chat-turns.ts");
    // The stream frame without a message: the buzz stays (toastFailure fires it everywhere else).
    expect((src.match(/NotificationFeedbackType\.Error/g) ?? []).length).toBe(1);
  });
});

describe("assistant rename and delete have their own failure lines", () => {
  const src = readSource("src/components/ai/chat/use-chat-turns.ts");
  it("rename and delete no longer reuse the 'couldn't answer' line", () => {
    expect(src).toContain('t("mobile.ai.threads.renameFailed")');
    expect(src).toContain('t("mobile.ai.threads.deleteFailed")');
  });
});
