import { describe, expect, it } from "vitest";

import { readSource } from "../contract";

/*
 * Failure toasts in the money and front-desk files (AGENTS.md rule 4): an API or Error failure is
 * shown by `toastFailure` (error haptic, a fixed label, the catalogue / server line as the
 * description, "changed meanwhile" for `aborted`), never by a hand-written
 * `toast.show({ variant: "danger" ... })`. A site keeps the literal only when it shows fixed copy
 * with no error object in scope: each is listed with its reason.
 */
const FILES: {
  file: string;
  /** Danger toasts kept on purpose, with the reason; every other site goes through toastFailure. */
  kept: { count: number; reason: string } | null;
  /** True when the file has a converted site and so must import toastFailure. */
  usesHelper: boolean;
}[] = [
  {
    file: "src/app/pay-split.tsx",
    kept: {
      count: 4,
      reason:
        "fixed, distinct copy with no error object: biometric confirmation refused (couldn't confirm / try the passcode), card action needed with no secret or card payments not ready, and the cancelled card action twice (not completed / still due); every API or Error failure already goes through toastFailure",
    },
    usesHelper: true,
  },
  {
    file: "src/app/payment-methods/new.tsx",
    kept: {
      count: 1,
      reason:
        "the fake provider has no key: fixed title and body, no error object (a setup refusal goes through toastFailure)",
    },
    usesHelper: true,
  },
  { file: "src/app/staff/(desk)/register.tsx", kept: null, usesHelper: true },
  { file: "src/components/staff/decision-bar.tsx", kept: null, usesHelper: true },
  { file: "src/components/shared-desk/shared-desk.tsx", kept: null, usesHelper: true },
  { file: "src/components/front-desk/desk-branch-picker.tsx", kept: null, usesHelper: true },
  {
    file: "src/app/front-desk/gate.tsx",
    kept: {
      count: 1,
      reason: "an unreadable scanned code fails local parsing (credentialUid); no error object",
    },
    usesHelper: true,
  },
];

describe("failure toasts go through toastFailure (money and front desk)", () => {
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
