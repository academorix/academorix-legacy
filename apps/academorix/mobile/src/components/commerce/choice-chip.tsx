import type { ReactNode } from "react";

import { ChoiceChip as SharedChoiceChip } from "@/src/components/ui/choice-chip";
import { ChoiceGroup as SharedChoiceGroup } from "@/src/components/ui/choice-group";

/**
 * Kept so the many sheet forms that import it do not change: the piece itself now lives in
 * `src/components/ui/choice-chip.tsx` (one chip for the whole app) and `choice-group.tsx`. This is a
 * single-choice chip (radio) or, with `multiple`, a checkbox chip. 28 px tall with a 44 pt target.
 */
export function ChoiceChip({
  label,
  selected,
  onPress,
  disabled,
  disabledReason,
  multiple,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Why it cannot be chosen now; read as the accessibility hint while `disabled`. */
  disabledReason?: string;
  /** One of several that can be on at once (a checkbox, not a radio). */
  multiple?: boolean;
  testID?: string;
}) {
  return (
    <SharedChoiceChip
      label={label}
      selected={selected}
      onPress={onPress}
      disabled={disabled}
      disabledReason={disabledReason}
      multiple={multiple}
      testID={testID}
    />
  );
}

/** A labelled wrap of chips (`radiogroup`), heading shown. Same as `ui/choice-group` with children. */
export function ChoiceGroup({
  label,
  children,
  multiple,
}: {
  label: string;
  children: ReactNode;
  /** Chips that can be on together (no radiogroup). */
  multiple?: boolean;
}) {
  return (
    <SharedChoiceGroup label={label} showLabel multiple={multiple}>
      {children}
    </SharedChoiceGroup>
  );
}
