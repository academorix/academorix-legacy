import { useNotificationCounts } from "@academorix/api/react";
import { Chip } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

/** What waits for this person: the one count on Activity's badge. Updates and jobs never add to it. */
export function useActivityBadge(): { count: number; label: string } {
  const t = useT();
  const counts = useNotificationCounts();
  const count = counts.data?.needsYou ?? 0;
  return {
    count,
    label: count
      ? t("console.activityPanel.badgeLabel", { count })
      : t("console.shell.panelActivity"),
  };
}

/**
 * The filled "for you" count (R1-22) for the Activity button. Hidden from assistive technology: the
 * button's accessible name takes `useActivityBadge().label`, which says the count in words.
 */
export function ActivityBadge({ className }: { className?: string }) {
  const { count } = useActivityBadge();
  if (count === 0) return null;
  return (
    <Chip
      aria-hidden
      className={className}
      data-count="for-you"
      data-testid="activity-badge"
      size="sm"
    >
      {count > 99 ? "99+" : count}
    </Chip>
  );
}
