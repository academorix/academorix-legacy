import { describe, expect, it } from "vitest";

import { kpiFigureText, kpiIsInteractive, kpiPhase, kpiSummary, kpiValueKind } from "../kpi-model";

describe("kpiPhase", () => {
  it("stays blank while loading until the delay has passed", () => {
    expect(kpiPhase({ state: "loading", hasValue: false, delayElapsed: false })).toBe("blank");
    expect(kpiPhase({ state: "loading", hasValue: false, delayElapsed: true })).toBe("skeleton");
  });
  it("a ready tile without a value is empty", () => {
    expect(kpiPhase({ hasValue: false, delayElapsed: false })).toBe("empty");
    expect(kpiPhase({ hasValue: true, delayElapsed: false })).toBe("value");
  });
  it("failed and no-access win over a value", () => {
    expect(kpiPhase({ state: "failed", hasValue: true, delayElapsed: false })).toBe("failed");
    expect(kpiPhase({ state: "no-access", hasValue: true, delayElapsed: false })).toBe("no-access");
  });
  it("stale and offline keep the figure", () => {
    expect(kpiPhase({ state: "stale", hasValue: true, delayElapsed: false })).toBe("stale");
    expect(kpiPhase({ state: "offline", hasValue: true, delayElapsed: false })).toBe("offline");
  });
});

describe("kpiIsInteractive", () => {
  it("needs a figure and a target", () => {
    expect(kpiIsInteractive("value", { href: "/x" })).toBe(true);
    expect(kpiIsInteractive("value", {})).toBe(false);
    expect(kpiIsInteractive("failed", { onPress: () => {} })).toBe(false);
  });
});

describe("kpiFigureText", () => {
  it("reads the currency prefix, the figure and its unit as one string (ACA-3789)", () => {
    expect(kpiFigureText({ prefix: "AED", text: "41,047" })).toBe("AED 41,047");
    expect(kpiFigureText({ text: "12", unit: "min" })).toBe("12 min");
    expect(kpiFigureText({ text: "87%" })).toBe("87%");
  });
  it("drops empty parts", () => {
    expect(kpiFigureText({ prefix: "", text: "3", unit: undefined })).toBe("3");
    expect(kpiFigureText({ prefix: "AED", text: "" })).toBe("AED");
  });
});

describe("kpiSummary", () => {
  it("drops empty parts", () => {
    expect(kpiSummary(["A: 3", null, "up 2%", false, ""])).toBe("A: 3, up 2%");
  });
});

describe("kpiValueKind", () => {
  it("a number, money, a percentage or a count with its word is a big figure", () => {
    expect(kpiValueKind(412)).toBe("figure");
    expect(kpiValueKind("AED 35,695")).toBe("figure");
    expect(kpiValueKind("87%")).toBe("figure");
    expect(kpiValueKind("3 weeks")).toBe("figure");
  });
  it("words are words: never the display face (ui.md 5g.1)", () => {
    expect(kpiValueKind("Not being used")).toBe("words");
    expect(kpiValueKind("Partly eligible")).toBe("words");
  });
  it("a node (a status chip) keeps its own type", () => {
    expect(kpiValueKind({ type: "span", props: {} })).toBe("node");
  });
});
