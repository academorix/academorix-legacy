import { describe, expect, it } from "vitest";

import type { MemberConfig } from "../../core/config";
import { selectAcademyTheme, withAcademyTheme } from "../theming";

const member = (theme: unknown): MemberConfig =>
  ({ generatedAt: "t", academy: { id: "ten_1", theme } }) as unknown as MemberConfig;

describe("saving the academy theme repaints without a reload", () => {
  it("writes the saved theme into a new Member Config the selector answers afresh", () => {
    const before = member(null);
    const theme = { primary: "oklch(0.55 0.2 300)" } as never;
    const after = withAcademyTheme(before, theme)!;
    expect(after).not.toBe(before);
    expect(selectAcademyTheme(before)?.theme).toBeNull();
    // A new object with the new theme: ThemeSync's effect (keyed on it) re-feeds the runtime.
    expect(selectAcademyTheme(after)?.theme).toBe(theme);
    expect(selectAcademyTheme(after)).not.toBe(selectAcademyTheme(before));
  });

  it("leaves a config without an academy (or none) untouched", () => {
    const none = { generatedAt: "t", academy: null } as unknown as MemberConfig;
    expect(withAcademyTheme(none, null)).toBe(none);
    expect(withAcademyTheme(undefined, null)).toBeUndefined();
  });
});
