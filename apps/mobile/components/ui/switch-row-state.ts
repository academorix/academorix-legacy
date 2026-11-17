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
  showSwitch: boolean;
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
    showSwitch: !locked,
    switchDisabled: disabled,
  };
}
