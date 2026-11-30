import type { CoachNote } from "@academorix/api";
import { View } from "react-native";

import { StatTile } from "@/src/components/ui/stat-tile";
import { useI18n } from "@/src/components/i18n/i18n";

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
      <StatTile
        a11y="hidden"
        value={notes.length}
        count
        className="gap-1 rounded-lg p-4"
        valueClassName="text-4xl"
        labelClassName="font-body text-sm text-muted"
        label={t("mobile.coach.notes.recent")}
      />
      <StatTile
        a11y="hidden"
        value={shared}
        count
        className="gap-1 rounded-lg p-4"
        valueClassName="text-4xl"
        labelClassName="font-body text-sm text-muted"
        label={t("mobile.coach.notes.sharedCount")}
      />
    </View>
  );
}
