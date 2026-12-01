import { describe, expect, it } from "vitest";

import { readSource } from "../contract";

/**
 * Community screens: every failure toast goes through the one shared path `toastFailure`
 * (error haptic, fixed label, the server's message as the description, `aborted` handled), so no
 * file hand-builds a `variant: "danger"` toast. KEPT holds the sites that stay, with the reason;
 * report.tsx and moderation-actions.tsx (child-safety) are not in this batch.
 */
const FILES = [
  "src/app/community/blocked.tsx",
  "src/app/community/share.tsx",
  "src/app/community/compose.tsx",
  "src/app/community/emoji.tsx",
  "src/app/community/rules.tsx",
  "src/app/community/live/[id].tsx",
  "src/app/community/live/go.tsx",
  "src/components/community/follow-avatar.tsx",
  "src/components/community/post-menu.tsx",
  "src/components/community/hooks.ts",
  "src/components/community/comments.tsx",
];

/** file -> number of `variant: "danger"` literals allowed, with the reason. None kept today. */
const KEPT: Record<string, { count: number; reason: string }> = {};

describe("community failure toasts use toastFailure", () => {
  for (const file of FILES) {
    const src = readSource(file);
    it(`${file} imports toastFailure`, () => {
      expect(src).toContain('import { toastFailure } from "@/src/components/commerce/feedback"');
      expect(src).toMatch(/toastFailure\(toast,/);
    });
    it(`${file} builds no danger toast by hand`, () => {
      const found = src.match(/variant:\s*"danger"/g)?.length ?? 0;
      expect(found).toBe(KEPT[file]?.count ?? 0);
    });
  }
});
