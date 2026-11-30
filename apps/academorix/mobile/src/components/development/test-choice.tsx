import { Check } from "lucide-react-native";
import { Text } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import * as Haptics from "@/src/functions/haptics.function";

/**
 * One choice in the test entry's pickers (a session, a test): a chip that is selected with a
 * tick and a heavier word as well as the border, so the state is never only a colour. 44 pt tall,
 * a selection haptic with the visible change.
 */
export function TestChoice({
  label,
  selected,
  onPress,
  testID,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  accessibilityLabel: string;
}) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`min-h-11 flex-row items-center gap-1.5 rounded-lg border px-3 ${
        selected ? "border-link bg-accent-soft" : "border-border bg-surface"
      }`}
    >
      {selected ? <Icon as={Check} size={14} strokeWidth={2.5} /> : null}
      <Text
        numberOfLines={1}
        className={`text-sm ${selected ? "font-body-bold text-foreground" : "font-body text-muted"}`}
      >
        {label}
      </Text>
    </PressableScale>
  );
}
