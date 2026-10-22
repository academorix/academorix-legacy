import * as Haptics from "@/lib/haptics";
import { Pressable, Text, View } from "react-native";

import { useI18n } from "@/lib/i18n";

/**
 * Selectable filter chip (team / child filters). Selected inverts to the foreground — volt is
 * kept for the one primary action. Selection is announced, not just coloured.
 */
export function FilterChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={t("mobile.coach.filterLabel", { label })}
      hitSlop={4}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`rounded-full border px-3.5 py-2 ${
        selected ? "border-foreground bg-foreground" : "border-border bg-surface"
      }`}
    >
      <View className="flex-row items-center">
        <Text
          className={`font-body-semibold text-sm ${
            selected ? "text-background" : "text-foreground"
          }`}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}
