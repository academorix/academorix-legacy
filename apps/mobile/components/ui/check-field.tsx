import { Checkbox, ControlField } from "heroui-native";
import type { ReactNode } from "react";

/*
 * CheckField — a checkbox and its label as ONE control (backlog map §3b). HeroUI Native
 * `ControlField` is the pressable row; the `Checkbox` inside it is drawn only (no touch, hidden
 * from assistive tech), so a tap anywhere on the row toggles exactly once and a screen reader
 * hears one "checkbox" with the row's label and checked / disabled state. Screens use this,
 * never a `Pressable` around a `Checkbox` or a drawn box, so the implementation changes in this
 * one file.
 */
export interface CheckFieldProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** What a screen reader says for the whole row. */
  accessibilityLabel: string;
  isDisabled?: boolean;
  /** Row layout classes (padding, border, alignment). Default: a row, centred, gap 3. */
  className?: string;
  /** The visible label and anything else on the row; the checkbox is drawn first (start edge). */
  children: ReactNode;
}

export function CheckField({
  checked,
  onCheckedChange,
  accessibilityLabel,
  isDisabled = false,
  className,
  children,
}: CheckFieldProps) {
  return (
    <ControlField
      isSelected={checked}
      onSelectedChange={onCheckedChange}
      isDisabled={isDisabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: isDisabled }}
      accessibilityLabel={accessibilityLabel}
      className={className}
    >
      <ControlField.Indicator
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Checkbox />
      </ControlField.Indicator>
      {children}
    </ControlField>
  );
}
