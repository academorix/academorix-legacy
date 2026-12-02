import { describe, expect, it } from "vitest";

import { switchRowLayout, switchRowState } from "../switch-row-state";

describe("switchRowLayout (ACA-1181: whole-row press, children and leading slots)", () => {
  const base = {
    hasLeading: false,
    hasDescription: false,
    hasChildren: false,
    pressable: false,
  };

  it("makes a plain row with onRowPress one pressable row", () => {
    expect(switchRowLayout({ ...base, variant: "plain", pressable: true }).pressableRow).toBe(true);
  });

  it("leaves a plain row without onRowPress a bare row", () => {
    expect(switchRowLayout({ ...base, variant: "plain" }).pressableRow).toBe(false);
  });

  it("never wraps a list row (the ListGroup item is already the pressable)", () => {
    expect(switchRowLayout({ ...base, variant: "list", pressable: true }).pressableRow).toBe(false);
  });

  it("never makes a locked row pressable", () => {
    expect(
      switchRowLayout({ ...base, variant: "plain", pressable: true, locked: true }).pressableRow,
    ).toBe(false);
  });

  it("stacks the text when there is a description or children, else the title stands alone", () => {
    expect(switchRowLayout({ ...base, variant: "plain" }).textColumn).toBe(false);
    expect(switchRowLayout({ ...base, variant: "plain", hasDescription: true }).textColumn).toBe(
      true,
    );
    expect(switchRowLayout({ ...base, variant: "list", hasChildren: true }).textColumn).toBe(true);
  });

  it("draws the leading slot in both variants when given", () => {
    expect(switchRowLayout({ ...base, variant: "plain", hasLeading: true }).leading).toBe(true);
    expect(switchRowLayout({ ...base, variant: "list", hasLeading: true }).leading).toBe(true);
    expect(switchRowLayout({ ...base, variant: "plain" }).leading).toBe(false);
  });
});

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
