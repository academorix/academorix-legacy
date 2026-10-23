import { useThemeColor } from "heroui-native";
import { ToggleButton } from "heroui-native-pro";
import { Text } from "react-native";

import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

/**
 * Selectable filter chip (team / child filters) on the HeroUI Pro `ToggleButton` (press feedback,
 * disabled handling). Selected inverts to the foreground — volt is kept for the one primary
 * action, so the toggle's accent-soft tint is overridden. Selection is announced, not just
 * coloured.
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
  const [foreground, surface] = useThemeColor(["foreground", "surface"]);
  return (
    <ToggleButton
      size="sm"
      isSelected={selected}
      selectedColor={foreground}
      unselectedColor={surface}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={t("mobile.coach.filterLabel", { label })}
      hitSlop={4}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`rounded-full border px-3.5 ${selected ? "border-foreground" : "border-border"}`}
    >
      <Text
        className={`font-body-semibold text-sm ${selected ? "text-background" : "text-foreground"}`}
      >
        {label}
      </Text>
    </ToggleButton>
  );
}
