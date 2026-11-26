import { describe, expect, it } from "vitest";

import { switchRowState } from "./switch-row-state";

describe("switchRowState", () => {
  it("skips the row for the screen reader when only the switch is the control", () => {
    const s = switchRowState({ selected: true });
    expect(s.rowAccessible).toBe(false);
    expect(s.rowRole).toBeUndefined();
    expect(s.rowState).toBeUndefined();
    expect(s.switchDisabled).toBeUndefined();
  });

  it("makes the whole row a switch when it can be pressed", () => {
    const s = switchRowState({ selected: false, pressable: true });
    expect(s.rowAccessible).toBeUndefined();
    expect(s.rowRole).toBe("switch");
    expect(s.rowState).toEqual({ checked: false });
    expect("disabled" in (s.rowState ?? {})).toBe(false);
  });

  it("carries the disabled flag into the state only when the screen gave one", () => {
    expect(switchRowState({ selected: true, pressable: true, disabled: false }).rowState).toEqual({
      checked: true,
      disabled: false,
    });
    const busy = switchRowState({ selected: true, pressable: true, disabled: true });
    expect(busy.rowState).toEqual({ checked: true, disabled: true });
    expect(busy.switchDisabled).toBe(true);
  });

  it("keeps a labelled row readable when it cannot be pressed", () => {
    const s = switchRowState({ selected: true, hasRowLabel: true });
    expect(s.rowAccessible).toBeUndefined();
    expect(s.rowRole).toBeUndefined();
    expect(s.rowState).toBeUndefined();
  });

  it("never lets a locked row be a switch (the component draws a lock in its place)", () => {
    const s = switchRowState({ selected: true, locked: true, pressable: true });
    expect(s.rowRole).toBeUndefined();
    expect(s.rowState).toBeUndefined();
    expect(s.rowAccessible).toBe(false);
  });
});
