import { describe, expect, it } from "vitest";

import { readSource } from "../contract";

/*
 * Failure toasts (AGENTS.md rule 4): an API failure is shown by `toastFailure` (error haptic, a fixed
 * label, the server's message as the description, "changed meanwhile" for `aborted`), never by a
 * hand-written `toast.show({ variant: "danger" ... })`. A site may keep the literal only when no error
 * object is in scope (a local validation or a picker refusal): each is listed here with its reason.
 */
const FILES: {
  file: string;
  /** Danger toasts kept on purpose, with the reason; every other site goes through toastFailure. */
  kept: { count: number; reason: string } | null;
  /** True when the file has a converted site and so must import toastFailure. */
  usesHelper: boolean;
}[] = [
  { file: "src/app/match/[fixtureId]/live.tsx", kept: null, usesHelper: true },
  { file: "src/app/match/[fixtureId]/mode.tsx", kept: null, usesHelper: true },
  { file: "src/app/match/[fixtureId]/summary.tsx", kept: null, usesHelper: true },
  {
    file: "src/app/competition/[fixtureId].tsx",
    kept: { count: 1, reason: "typed swim time fails local parsing; no error object" },
    usesHelper: true,
  },
  {
    file: "src/app/development/skills/record.tsx",
    kept: { count: 1, reason: "clip picker refusal (too long, denied); no error object" },
    usesHelper: true,
  },
  { file: "src/app/stories/drafts.tsx", kept: null, usesHelper: true },
  { file: "src/components/coach/trial-sessions.tsx", kept: null, usesHelper: true },
  { file: "src/components/coach-notes/coach-notes.tsx", kept: null, usesHelper: true },
  { file: "src/components/event/coach-panel.tsx", kept: null, usesHelper: true },
  {
    file: "src/components/goals/goal-sheets.tsx",
    kept: { count: 1, reason: "photo picker reported 'unavailable'; no error object" },
    usesHelper: false,
  },
  {
    file: "src/components/studio/studio-ai-drafts.tsx",
    kept: {
      count: 1,
      reason: "keeping a draft was refused locally (onKeep false); no error object",
    },
    usesHelper: false,
  },
  {
    file: "src/components/player-card/enrollment-card.tsx",
    kept: {
      count: 2,
      reason:
        "the `fail(label)` helper's no-error branch (a refusal); with an error it calls toastFailure",
    },
    usesHelper: true,
  },
];

describe("failure toasts go through toastFailure (A)", () => {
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

describe("the match full-time clash keeps its specific line", () => {
  it("an aborted confirm says someone else changed the match", () => {
    const src = readSource("src/app/match/[fixtureId]/mode.tsx");
    expect(src).toContain(
      'isApiError(e, "aborted") ? t("mobile.match.reload") : t("mobile.match.error")',
    );
  });
});
