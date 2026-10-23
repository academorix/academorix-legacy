import { useThemeColor } from "heroui-native";
import { ToggleButton } from "heroui-native-pro";

import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

/**
 * Selectable filter chip (team / child filters) on HeroUI Pro `ToggleButton`. Selected inverts
 * to the foreground — volt is kept for the one primary action. Selection is announced, not
 * just coloured. Controlled: the caller owns `selected`.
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
      <ToggleButton.Label
        className={`font-body-semibold text-sm ${selected ? "text-background" : "text-foreground"}`}
      >
        {label}
      </ToggleButton.Label>
    </ToggleButton>
  );
}
