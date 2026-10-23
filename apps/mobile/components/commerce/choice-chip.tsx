import * as Haptics from "@/lib/haptics";
import { Check } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";

/**
 * A single-choice chip for sheet forms (reason, destination, size). Selected inverts to the
 * foreground and gains a check, and the state is announced — colour is never the only signal.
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
  return (
    <Pressable
      testID={testID}
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ selected, checked: selected, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`rounded-full border px-3.5 py-2 ${
        selected ? "border-foreground bg-foreground" : "border-border bg-surface"
      } ${disabled ? "opacity-40" : ""}`}
    >
      <View className="flex-row items-center gap-1.5">
        {selected ? <Icon as={Check} size={14} color="background" strokeWidth={2.5} /> : null}
        <Text
          className={`font-body-semibold text-sm ${selected ? "text-background" : "text-foreground"}`}
        >
          {label}
        </Text>
      </View>
    </Pressable>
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
