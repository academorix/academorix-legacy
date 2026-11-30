import { describe, expect, it } from "vitest";

import { sheetOptions, type SheetRow } from "../sheet-routes-model.function";

const t = (key: string) => `[${key}]`;

describe("sheetOptions", () => {
  it("is a grabber form sheet with its own header drawn by default", () => {
    const row: SheetRow = ["have-invite", "mobile.haveInvite.title", [0.6, 0.9]];
    expect(sheetOptions(row, t)).toEqual({
      title: "[mobile.haveInvite.title]",
      presentation: "formSheet",
      sheetAllowedDetents: [0.6, 0.9],
      sheetGrabberVisible: true,
      headerShown: false,
    });
  });

  it("keeps a single detent as given", () => {
    const row: SheetRow = ["goals/new", "mobile.goals.propose", [0.92]];
    expect(sheetOptions(row, t).sheetAllowedDetents).toEqual([0.92]);
  });

  it("leaves the header alone for the native rule", () => {
    const options = sheetOptions(
      ["private-sessions/new", "mobile.header.x", [0.9, 1], "native"],
      t,
    );
    expect(options).toEqual({
      title: "[mobile.header.x]",
      presentation: "formSheet",
      sheetAllowedDetents: [0.9, 1],
      sheetGrabberVisible: true,
    });
    expect("headerShown" in options).toBe(false);
  });

  it("turns the large title off for the small rule (the desk sheets)", () => {
    expect(sheetOptions(["payment", "mobile.desk.payment.title", [0.7, 1], "small"], t)).toEqual({
      title: "[mobile.desk.payment.title]",
      presentation: "formSheet",
      sheetAllowedDetents: [0.7, 1],
      sheetGrabberVisible: true,
      headerLargeTitle: false,
    });
  });

  it("leaves the title key out when the row has none", () => {
    const options = sheetOptions(["security/add-passkey", null, [0.6, 0.9]], t);
    expect("title" in options).toBe(false);
    expect(options.headerShown).toBe(false);
  });

  it("adds a one-off extra on top of the header rule", () => {
    const row: SheetRow = [
      "community/comments",
      "mobile.community.comments.title",
      [0.55, 0.92],
      "none",
      { sheetLargestUndimmedDetentIndex: 0 },
    ];
    expect(sheetOptions(row, t)).toEqual({
      title: "[mobile.community.comments.title]",
      presentation: "formSheet",
      sheetAllowedDetents: [0.55, 0.92],
      sheetGrabberVisible: true,
      headerShown: false,
      sheetLargestUndimmedDetentIndex: 0,
    });
  });
});
