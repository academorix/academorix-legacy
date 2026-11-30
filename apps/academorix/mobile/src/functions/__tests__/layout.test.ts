import { describe, expect, it } from "vitest";

import {
  AUTH_SPLIT_MIN_WIDTH,
  authLayoutFor,
  BREAKPOINTS,
  breakpointFor,
  isWideBreakpoint,
  masterPaneWidth,
} from "../layout.function";

describe("breakpointFor", () => {
  it("treats phones as compact", () => {
    expect(breakpointFor(320)).toBe("compact");
    expect(breakpointFor(393)).toBe("compact"); // iPhone 15/16 portrait
    expect(breakpointFor(440)).toBe("compact"); // iPhone Pro Max portrait
  });

  it("switches exactly at the breakpoints", () => {
    expect(breakpointFor(BREAKPOINTS.medium - 1)).toBe("compact");
    expect(breakpointFor(BREAKPOINTS.medium)).toBe("medium");
    expect(breakpointFor(BREAKPOINTS.expanded - 1)).toBe("medium");
    expect(breakpointFor(BREAKPOINTS.expanded)).toBe("expanded");
  });

  it("maps tablets by width, not device", () => {
    expect(breakpointFor(744)).toBe("medium"); // iPad mini portrait
    expect(breakpointFor(820)).toBe("medium"); // iPad Air portrait
    expect(breakpointFor(1180)).toBe("expanded"); // iPad Air landscape
    expect(breakpointFor(1366)).toBe("expanded"); // iPad Pro 12.9" landscape
  });

  it("is compact for invalid widths", () => {
    expect(breakpointFor(0)).toBe("compact");
    expect(breakpointFor(-10)).toBe("compact");
    expect(breakpointFor(Number.NaN)).toBe("compact");
  });
});

describe("isWideBreakpoint", () => {
  it("is false only for compact", () => {
    expect(isWideBreakpoint("compact")).toBe(false);
    expect(isWideBreakpoint("medium")).toBe(true);
    expect(isWideBreakpoint("expanded")).toBe(true);
  });
});

describe("masterPaneWidth", () => {
  it("is 40% of the window, clamped to 300–400", () => {
    expect(masterPaneWidth(600)).toBe(300);
    expect(masterPaneWidth(820)).toBe(328);
    expect(masterPaneWidth(1366)).toBe(400);
  });
});

describe("authLayoutFor", () => {
  it("keeps phones, Slide Over and narrow Split View in one column", () => {
    expect(authLayoutFor(393)).toEqual({ split: false }); // iPhone portrait
    expect(authLayoutFor(320)).toEqual({ split: false }); // iPad Slide Over
    expect(authLayoutFor(AUTH_SPLIT_MIN_WIDTH - 1)).toEqual({ split: false }); // phone landscape
    expect(authLayoutFor(Number.NaN)).toEqual({ split: false });
  });

  it("splits half and half from iPad portrait", () => {
    expect(authLayoutFor(AUTH_SPLIT_MIN_WIDTH)).toMatchObject({ split: true, formFlex: 1 });
    expect(authLayoutFor(1032)).toEqual({ split: true, formFlex: 1, panelFlex: 1 }); // 13" portrait
  });

  it("gives the panel 7/12 on a wide landscape iPad", () => {
    expect(authLayoutFor(1376)).toEqual({ split: true, formFlex: 5, panelFlex: 7 }); // 13" landscape
  });
});
