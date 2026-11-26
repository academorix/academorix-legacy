import { ChoiceChip } from "@/components/ui/choice-chip";
import { useI18n } from "@/lib/i18n";

/**
 * Selectable filter chip (team / child filters). Selected is lit like every chosen chip. Selection is announced, not just coloured. Controlled: the
 * caller owns `selected`. A delegate of the shared `ChoiceChip` (`components/ui/choice-chip.tsx`)
 * so the importers do not change.
 */
export function FilterChip({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const { t } = useI18n();
  return (
    <ChoiceChip
      testID={testID}
      role="button"
      size="fit"
      label={label}
      accessibilityLabel={t("mobile.coach.filterLabel", { label })}
      selected={selected}
      onPress={onPress}
    />
  );
}
