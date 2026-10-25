import type { Conflict } from "@academorix/domain";
import { OctagonAlert, TriangleAlert } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useT } from "@/lib/i18n";
import { serverText } from "@/lib/server-text";

/**
 * A coach's warning on their own session: double-booked venue or coach, a closed day,
 * their synced calendar says busy… Blocking conflicts are red, warnings amber, and the
 * icon + words carry the meaning (colour is never the only signal). The console fixes them.
 */
export function ConflictBanner({
  conflicts,
  compact = false,
}: {
  conflicts: readonly Conflict[] | undefined;
  compact?: boolean;
}) {
  const t = useT();
  if (!conflicts?.length) return null;
  const block = conflicts.some((c) => c.severity === "block");
  const first = conflicts[0]!;
  const more = conflicts.length - 1;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLabel={`${t(block ? "mobile.schedule.conflict.blockA11y" : "mobile.schedule.conflict.warnA11y", { message: serverText(first.message) })}${more ? `, ${t("mobile.schedule.conflict.moreA11y", { count: more })}` : ""}`}
      className={`flex-row items-start gap-2 rounded-md px-3 py-2 ${block ? "bg-danger-soft" : "bg-warning-soft"}`}
    >
      <Icon
        as={block ? OctagonAlert : TriangleAlert}
        size={16}
        color={block ? "danger-soft-foreground" : "warning-soft-foreground"}
      />
      <View className="flex-1 gap-0.5">
        <Text
          className={`font-body-semibold text-xs ${block ? "text-danger-soft-foreground" : "text-warning-soft-foreground"}`}
        >
          {block ? t("mobile.schedule.conflict.block") : t("mobile.schedule.conflict.warn")}
          {more ? ` · ${t("mobile.schedule.conflict.more", { count: more })}` : ""}
        </Text>
        <Text
          numberOfLines={compact ? 2 : undefined}
          className={`font-body text-xs ${block ? "text-danger-soft-foreground" : "text-warning-soft-foreground"}`}
        >
          {serverText(first.message)}
        </Text>
        {!compact && more
          ? conflicts.slice(1).map((c, i) => (
              <Text key={i} className="font-body text-xs text-muted">
                {serverText(c.message)}
              </Text>
            ))
          : null}
      </View>
    </View>
  );
}
