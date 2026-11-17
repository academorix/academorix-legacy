import { useThemeColor } from "heroui-native";
import { ToggleButton } from "heroui-native-pro";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import * as Haptics from "@/lib/haptics";

/**
 * A single-choice chip for sheet forms (reason, destination, size) on HeroUI Pro
 * `ToggleButton`. Selected takes the accent tint, a stronger edge and a check mark, and the state
 * is announced — colour is never the only signal (ui.md 5e "Selected"). Every chip is 28 px tall so
 * chips in a row match (5f "One size per row"); the touch target stays 44 pt through `hitSlop`.
 * Disabled is the library's 50 % opacity and `disabledReason` (when given) is read as the hint.
 * Controlled: the caller owns `selected`.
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
  const [tint, tintForeground, surface] = useThemeColor([
    "accent-soft",
    "accent-soft-foreground",
    "surface",
  ]);
  return (
    <ToggleButton
      testID={testID}
      size="sm"
      isSelected={selected}
      isDisabled={disabled}
      selectedColor={tint}
      unselectedColor={surface}
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ selected, checked: selected, disabled }}
      accessibilityLabel={label}
      accessibilityHint={disabled ? disabledReason : undefined}
      // 28 px chip + 8 + 8 = 44 pt target.
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`h-7 min-h-0 gap-1.5 rounded-full border px-3 py-0 ${
        selected ? "border-accent" : "border-border"
      }`}
    >
      {selected ? <Icon as={Check} size={14} rawColor={tintForeground} strokeWidth={2.5} /> : null}
      <ToggleButton.Label
        className={`font-body-semibold text-sm ${selected ? "text-accent-soft-foreground" : "text-foreground"}`}
      >
        {label}
      </ToggleButton.Label>
    </ToggleButton>
  );
}

/** A labelled wrap of chips (`radiogroup`). */
export function ChoiceGroup({
  label,
  children,
  multiple,
}: {
  label: string;
  children: React.ReactNode;
  /** Chips that can be on together (no radiogroup). */
  multiple?: boolean;
}) {
  return (
    <View className="gap-2">
      <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
      <View
        className="flex-row flex-wrap gap-2"
        accessibilityRole={multiple ? undefined : "radiogroup"}
        accessibilityLabel={label}
      >
        {children}
      </View>
    </View>
  );
}
