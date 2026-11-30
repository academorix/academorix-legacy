import { describe, expect, it } from "vitest";

import {
  hasTwoPanes,
  listPaneWidth,
  mapPanelWidth,
  recordPresentation,
  selectedInList,
  widthClassOf,
} from "../layout.function";

describe("width classes", () => {
  it("keys on the window width, not the device", () => {
    expect(widthClassOf(375)).toBe("compact"); // iPhone portrait
    expect(widthClassOf(320)).toBe("compact"); // iPad Slide Over
    expect(widthClassOf(599)).toBe("compact");
    expect(widthClassOf(600)).toBe("medium");
    expect(widthClassOf(744)).toBe("medium"); // iPad mini portrait
    expect(widthClassOf(899)).toBe("medium");
    expect(widthClassOf(900)).toBe("expanded");
    expect(widthClassOf(1366)).toBe("expanded"); // iPad Pro landscape
  });

  it("treats a width that is not a number as a phone", () => {
    expect(widthClassOf(Number.NaN)).toBe("compact");
    expect(widthClassOf(-1)).toBe("compact");
    expect(widthClassOf(Number.POSITIVE_INFINITY)).toBe("compact");
  });

  it("splits from medium up", () => {
    expect(hasTwoPanes("compact")).toBe(false);
    expect(hasTwoPanes("medium")).toBe(true);
    expect(hasTwoPanes("expanded")).toBe(true);
    expect(recordPresentation(390)).toBe("push");
    expect(recordPresentation(820)).toBe("pane");
  });
});

describe("pane widths", () => {
  it("holds the list pane between 300 and 400", () => {
    expect(listPaneWidth(600)).toBe(300);
    expect(listPaneWidth(820)).toBe(328);
    expect(listPaneWidth(1366)).toBe(400);
  });

  it("gives the map most of the screen", () => {
    expect(mapPanelWidth(700)).toBe(320);
    expect(mapPanelWidth(1024)).toBe(360);
  });
});

describe("the record a pane shows", () => {
  const ids = ["a", "b", "c"];

  it("keeps the chosen record while it is in the list", () => {
    expect(selectedInList(ids, "b", "medium")).toBe("b");
    expect(selectedInList(ids, "b", "compact")).toBe("b");
  });

  it("shows the first record on a tablet, nothing on a phone", () => {
    expect(selectedInList(ids, null, "expanded")).toBe("a");
    expect(selectedInList(ids, "gone", "medium")).toBe("a");
    expect(selectedInList(ids, null, "compact")).toBeNull();
    expect(selectedInList([], null, "expanded")).toBeNull();
  });
});
