import { useThemeColor } from "heroui-native";
import { ToggleButton } from "heroui-native-pro";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import * as Haptics from "@/lib/haptics";

/**
 * A single-choice chip for sheet forms (reason, destination, size) on the HeroUI Pro
 * `ToggleButton`. Selected inverts to the foreground (the toggle's accent-soft tint is
 * overridden: volt stays for the primary action) and gains a check, and the state is announced
 * as a radio or checkbox — colour is never the only signal.
 */
export function ChoiceChip({
  label,
  selected,
  onPress,
  disabled,
  multiple,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** One of several that can be on at once (a checkbox, not a radio). */
  multiple?: boolean;
  testID?: string;
}) {
  const [foreground, surface] = useThemeColor(["foreground", "surface"]);
  return (
    <ToggleButton
      testID={testID}
      size="sm"
      isSelected={selected}
      isDisabled={disabled}
      selectedColor={foreground}
      unselectedColor={surface}
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ selected, checked: selected, disabled }}
      accessibilityLabel={label}
      hitSlop={4}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`rounded-full border px-3.5 ${selected ? "border-foreground" : "border-border"}`}
    >
      {selected ? <Icon as={Check} size={14} color="background" strokeWidth={2.5} /> : null}
      <Text
        className={`font-body-semibold text-sm ${selected ? "text-background" : "text-foreground"}`}
      >
        {label}
      </Text>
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
