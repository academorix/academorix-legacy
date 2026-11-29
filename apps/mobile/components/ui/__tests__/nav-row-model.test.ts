import { describe, expect, it } from "vitest";

import { navRowState } from "../nav-row-model";

describe("navRowState", () => {
  it("defaults to a button with the mirrored chevron and no disabled key", () => {
    expect(navRowState({})).toEqual({ role: "button", disabled: undefined, end: "mirrored" });
  });

  it("an external row is a link with the external mark", () => {
    expect(navRowState({ external: true })).toEqual({
      role: "link",
      disabled: undefined,
      end: "external",
    });
  });

  it("a custom suffix wins over the chevron and the external mark", () => {
    expect(navRowState({ hasSuffix: true }).end).toBe("suffix");
    expect(navRowState({ hasSuffix: true, external: true }).end).toBe("suffix");
  });

  it("the list's own chevron and no chevron are kept as asked", () => {
    expect(navRowState({ chevron: "heroui" }).end).toBe("heroui");
    expect(navRowState({ chevron: "none" }).end).toBe("none");
  });

  it("passes disabled through, false included", () => {
    expect(navRowState({ disabled: true }).disabled).toBe(true);
    expect(navRowState({ disabled: false }).disabled).toBe(false);
  });
});
