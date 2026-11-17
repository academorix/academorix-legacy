import type { CoachNote } from "@academorix/api";
import { Text, View } from "react-native";

import { CountUp } from "@/components/ui/count-up";
import { useI18n } from "@/lib/i18n";

/**
 * The Notes tab's head, under its tone pool: how many recent notes there are and how many of them
 * the family can read, as two numbers that count up once. The count is of the notes the server
 * returned on this page, so the label says "recent", never "all". Both figures are also in the
 * group's spoken label.
 */
export function NotesHeader({ notes }: { notes: readonly CoachNote[] }) {
  const { t } = useI18n();
  const shared = notes.filter((n) => n.visibility === "family").length;
  return (
    <View
      testID="notes.summary"
      accessible
      accessibilityLabel={t("mobile.coach.notes.summaryA11y", { count: notes.length, shared })}
      className="flex-row gap-3"
    >
      <Stat value={notes.length} label={t("mobile.coach.notes.recent")} />
      <Stat value={shared} label={t("mobile.coach.notes.sharedCount")} />
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="flex-1 gap-1 rounded-lg border border-border bg-surface p-4"
    >
      <CountUp value={value} className="text-4xl" />
      <Text className="font-body text-sm text-muted">{label}</Text>
    </View>
  );
}
