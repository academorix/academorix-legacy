import { describe, expect, it } from "vitest";

import { readSource } from "../contract";

/*
 * Failure toasts in the safety, care and community screens (AGENTS.md rule 4): an API failure is shown
 * by `toastFailure` (error haptic, a fixed label, the refusal reason as the description, "changed
 * meanwhile" for `aborted`), never by a hand-written `toast.show({ variant: "danger" ... })`. A site
 * may keep the literal only when no error object is in scope: each is listed with its reason. No
 * label or description here carries a child's name or case content: the description is the server's
 * refusal reason (or its catalogue line) only.
 */
const FILES: {
  file: string;
  /** Danger toasts kept on purpose, with the reason; every other site goes through toastFailure. */
  kept: { count: number; reason: string } | null;
  /** True when the file has a converted site and so must import toastFailure. */
  usesHelper: boolean;
}[] = [
  { file: "src/app/safety/pickup/[athleteId].tsx", kept: null, usesHelper: true },
  { file: "src/app/safety/consents/[athleteId].tsx", kept: null, usesHelper: true },
  { file: "src/app/staff/clearance/[athleteId].tsx", kept: null, usesHelper: true },
  { file: "src/components/safety/emergency-alert-card.tsx", kept: null, usesHelper: true },
  { file: "src/app/safety/session/[eventId].tsx", kept: null, usesHelper: true },
  { file: "src/components/safety/medical-card-prompt.tsx", kept: null, usesHelper: true },
  { file: "src/app/safety/code.tsx", kept: null, usesHelper: true },
  { file: "src/app/safety/incident/[id].tsx", kept: null, usesHelper: true },
  { file: "src/app/safety/verify/[eventId].tsx", kept: null, usesHelper: true },
  { file: "src/app/community/report.tsx", kept: null, usesHelper: true },
  { file: "src/components/community/moderation-actions.tsx", kept: null, usesHelper: true },
  {
    file: "src/components/shared/photo-field.tsx",
    kept: { count: 1, reason: "photo picker reported 'unavailable'; no error object" },
    usesHelper: false,
  },
  { file: "src/components/care/use-upload-document.ts", kept: null, usesHelper: true },
  {
    file: "src/app/official-photo.tsx",
    kept: {
      count: 1,
      reason: "photo picker reported 'unavailable'; no error object (failures use `fail`)",
    },
    usesHelper: true,
  },
];

describe("failure toasts go through toastFailure (safety)", () => {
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
