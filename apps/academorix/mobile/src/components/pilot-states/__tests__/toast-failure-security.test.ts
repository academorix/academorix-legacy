import { describe, expect, it } from "vitest";

import { readSource } from "../contract";

/*
 * Failure toasts in the sign-in, security, consent and messaging screens (AGENTS.md rule 4): an API
 * failure is shown by `toastFailure` (error haptic, a fixed label, the member-language line for a
 * coded refusal, else the server's message, "changed meanwhile" for `aborted`), never by a
 * hand-written `toast.show({ variant: "danger" ... })`. Failures of the identity client (not an API
 * error) pass a fixed `fallback` so a provider's own text never reaches the screen. A site may keep
 * the literal only when no error object is in scope: each is listed here with its reason.
 */
const FILES: {
  file: string;
  kept: { count: number; reason: string } | null;
  usesHelper: boolean;
}[] = [
  {
    file: "src/app/switch-academy.tsx",
    kept: {
      count: 1,
      reason:
        "AcademyList.onError hands over a message string, not an error object (the list is not in this lane)",
    },
    usesHelper: false,
  },
  { file: "src/app/security/identity-checks.tsx", kept: null, usesHelper: true },
  { file: "src/components/security/device-list.tsx", kept: null, usesHelper: true },
  { file: "src/app/security/passkeys.tsx", kept: null, usesHelper: true },
  { file: "src/app/verify-email.tsx", kept: null, usesHelper: true },
  { file: "src/components/shared/me-screen.tsx", kept: null, usesHelper: true },
  { file: "src/components/onboarding/journey-frame.tsx", kept: null, usesHelper: true },
  { file: "src/components/notifications/marketing-consent.tsx", kept: null, usesHelper: true },
  { file: "src/components/notifications/push-primer.tsx", kept: null, usesHelper: true },
  { file: "src/app/ai/permissions.tsx", kept: null, usesHelper: true },
  { file: "src/components/family/membership-actions.tsx", kept: null, usesHelper: true },
  { file: "src/app/messages/[id].tsx", kept: null, usesHelper: true },
];

describe("failure toasts go through toastFailure (security)", () => {
  for (const { file, kept, usesHelper } of FILES) {
    describe(`${file}`, () => {
      const src = readSource(file);
      const literals = src.match(/variant:\s*"danger"/g)?.length ?? 0;
      const imported =
        /import\s*\{[^}]*\btoastFailure\b[^}]*\}\s*from\s*"@\/src\/components\/commerce\/feedback"/.test(
          src,
        );
      const called = /toastFailure\(/.test(src);

      it("has no hand-written danger toast beyond the listed, kept sites", () => {
        expect(literals).toBe(kept?.count ?? 0);
      });

      it("imports and calls toastFailure when it has a converted site", () => {
        expect(imported && called).toBe(usesHelper);
      });
    });
  }
});
