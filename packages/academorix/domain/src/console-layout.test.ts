import { describe, expect, it } from "vitest";

import {
  CONSOLE_TOPBAR_MAX,
  EMPTY_CONSOLE_LAYOUT,
  EMPTY_CONSOLE_LAYOUT_ROLE_DEFAULTS,
  validateConsoleLayout,
  validateConsoleLayoutRoleDefaults,
} from "./console-layout";

const good = {
  v: 1,
  sections: ["schedule", "people"],
  pages: { people: ["families", "athletes"] },
  hidden: ["visitors"],
  topbar: ["search", "activity"],
  settings: ["appearance", "notifications"],
};

describe("validateConsoleLayout", () => {
  it("accepts the empty value and a person's arrangement", () => {
    expect(validateConsoleLayout(EMPTY_CONSOLE_LAYOUT)).toBeNull();
    expect(validateConsoleLayout(good)).toBeNull();
  });

  it("refuses a wrong shape, free text, repeats and too many top bar places", () => {
    expect(validateConsoleLayout(null)).toBe("must be an object");
    expect(validateConsoleLayout({ ...good, v: 2 })).toBe("must have v: 1");
    expect(validateConsoleLayout({ ...good, sections: "people" })).toBe("sections must be a list");
    expect(validateConsoleLayout({ ...good, settings: ["/settings/x"] })).toBe(
      "settings has an invalid id",
    );
    expect(validateConsoleLayout({ ...good, hidden: ["a", "a"] })).toBe("hidden has a repeated id");
    const seven = Array.from({ length: CONSOLE_TOPBAR_MAX + 1 }, (_, i) => `place-${i}`);
    expect(validateConsoleLayout({ ...good, topbar: seven })).toBe("topbar has too many entries");
    expect(validateConsoleLayout({ ...good, pages: [] })).toBe("pages must be an object");
    expect(validateConsoleLayout({ ...good, pages: { People: ["a"] } })).toBe(
      "pages has an invalid section id",
    );
  });

  it("never lets Home, Activity, or Data and privacy be hidden (decision 29)", () => {
    for (const id of ["overview", "activity", "privacy"])
      expect(validateConsoleLayout({ ...good, hidden: [id] })).toBe(
        "hides a page that is always shown",
      );
  });
});

describe("validateConsoleLayoutRoleDefaults", () => {
  it("accepts the empty value and a layout per role, and checks each layout", () => {
    expect(validateConsoleLayoutRoleDefaults(EMPTY_CONSOLE_LAYOUT_ROLE_DEFAULTS)).toBeNull();
    expect(validateConsoleLayoutRoleDefaults({ v: 1, roles: { coach: good } })).toBeNull();
    expect(validateConsoleLayoutRoleDefaults({ v: 1, roles: [] })).toBe("must have a roles object");
    expect(
      validateConsoleLayoutRoleDefaults({
        v: 1,
        roles: { coach: { ...good, hidden: ["activity"] } },
      }),
    ).toBe("coach: hides a page that is always shown");
  });
});

describe("a layout value has a total size cap (FU-NR23-2)", () => {
  it("refuses a value larger than CONSOLE_LAYOUT_MAX_BYTES as JSON", () => {
    const huge = { ...EMPTY_CONSOLE_LAYOUT, settings: ["x".repeat(40_000)] };
    expect(validateConsoleLayout(huge)).toBe("is too large");
    expect(validateConsoleLayout(EMPTY_CONSOLE_LAYOUT)).toBeNull();
    expect(validateConsoleLayoutRoleDefaults({ v: 1, roles: { coach: huge } })).toBe(
      "is too large",
    );
  });
});
