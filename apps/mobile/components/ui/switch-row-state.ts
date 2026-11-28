/**
 * The pure part of `SwitchRow`: which accessibility props the row and its switch carry, and
 * whether the switch shows at all. Kept out of the component so the rule is testable without
 * rendering.
 *
 * Three kinds of row exist in the app today, and they all stay as they were:
 * - the switch is the control and the row is skipped by the screen reader (`accessible={false}`);
 * - the whole row is the switch (`onRowPress` set): role "switch", label and `checked` state;
 * - the row only reads out as one labelled element (`rowAccessibilityLabel` set, no press), for
 *   example a consent a viewer cannot change.
 * A locked row shows a lock instead of the switch and is never a switch.
 */

export type SwitchRowStateInput = {
  /** Whether the switch is on. */
  selected: boolean;
  /** `undefined` means "not part of the state": the key is left out, as before. */
  disabled?: boolean;
  /** Show a lock instead of the switch. */
  locked?: boolean;
  /** The whole row is the switch. */
  pressable?: boolean;
  /** The row reads out as one labelled element even when it cannot be pressed. */
  hasRowLabel?: boolean;
};

export type SwitchRowState = {
  /** `false` when the screen reader should skip the row and land on the switch; else the default. */
  rowAccessible: false | undefined;
  rowRole: "switch" | undefined;
  rowState: { checked: boolean; disabled?: boolean } | undefined;
  /** Passed straight to the switch's `isDisabled`. */
  switchDisabled: boolean | undefined;
};

export function switchRowState({
  selected,
  disabled,
  locked = false,
  pressable = false,
  hasRowLabel = false,
}: SwitchRowStateInput): SwitchRowState {
  const asSwitch = pressable && !locked;
  return {
    rowAccessible: asSwitch || hasRowLabel ? undefined : false,
    rowRole: asSwitch ? "switch" : undefined,
    rowState: asSwitch
      ? disabled === undefined
        ? { checked: selected }
        : { checked: selected, disabled }
      : undefined,
    switchDisabled: disabled,
  };
}

export type SwitchRowLayoutInput = {
  variant: "list" | "plain";
  /** The screen passed a leading icon, tile or ring. */
  hasLeading: boolean;
  /** A description line is shown. */
  hasDescription: boolean;
  /** The screen passed content under the description. */
  hasChildren: boolean;
  /** `onRowPress` is set. */
  pressable: boolean;
  /** A lock replaces the switch. */
  locked?: boolean;
};

export type SwitchRowLayout = {
  /** The plain row is drawn as one pressable (the kit's press feedback), not a bare view. */
  pressableRow: boolean;
  /** The plain row stacks title, description and children in a column; else the title alone. */
  textColumn: boolean;
  /** A leading slot is drawn before the text. */
  leading: boolean;
};

/**
 * How a `SwitchRow` lays out, in both variants. A plain row with `onRowPress` becomes one
 * pressable (a tag row in a list card: the whole row toggles); a locked row never does. The leading
 * slot and the children slot work in both variants.
 */
export function switchRowLayout({
  variant,
  hasLeading,
  hasDescription,
  hasChildren,
  pressable,
  locked = false,
}: SwitchRowLayoutInput): SwitchRowLayout {
  return {
    pressableRow: variant === "plain" && pressable && !locked,
    textColumn: hasDescription || hasChildren,
    leading: hasLeading,
  };
}
