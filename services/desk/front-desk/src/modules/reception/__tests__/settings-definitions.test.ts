import { checkValue } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import defs, { validateDeskDevices } from "../functions/settings-definitions.function";

const ID = "4f1c2d3e-0000-4000-8000-000000000001";

describe("shared-desk settings (row 4.40, OD-7)", () => {
  it("defaults to the owner's decision", () => {
    expect(defs["frontDesk.sharedDesk.idleRelockMinutes"].default).toBe(2);
    expect(defs["frontDesk.sharedDesk.privacyCover"].default).toBe(true);
    expect(defs["frontDesk.sharedDesk.guidedAccess"].default).toBe(false);
    expect(defs["frontDesk.sharedDesk.devices"].default).toEqual([]);
  });

  it("accepts a well-formed device list and refuses bad ones", () => {
    expect(validateDeskDevices([{ id: ID, name: "Reception iPad", sharedDesk: true }])).toBeNull();
    expect(validateDeskDevices({})).not.toBeNull();
    expect(validateDeskDevices([{ id: "x", name: "a", sharedDesk: true }])).not.toBeNull();
    expect(validateDeskDevices([{ id: ID, name: "a", sharedDesk: "yes" }])).not.toBeNull();
    expect(
      validateDeskDevices([
        { id: ID, name: "a", sharedDesk: true },
        { id: ID, name: "b", sharedDesk: false },
      ]),
    ).not.toBeNull();
  });

  it("checks the shift end time and the action allow-list", () => {
    const shift = defs["frontDesk.sharedDesk.shiftEndSignOut"];
    expect(shift.validate?.("", { parent: null })).toBeNull();
    expect(shift.validate?.("21:30", { parent: null })).toBeNull();
    expect(shift.validate?.("25:00", { parent: null })).not.toBeNull();
    const actions = defs["frontDesk.sharedDesk.allowedActions"];
    expect(checkValue(actions, ["checkIn"])).toBeNull();
    expect(checkValue(actions, ["deleteEverything"])).not.toBeNull();
  });
});
