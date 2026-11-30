import type { OrderTimelineStep } from "@academorix/domain";
import { Timeline } from "heroui-native-pro";
import { Check, CircleDashed, CornerDownRight, Undo2, X } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { stepStatus } from "@/src/components/ui/timeline-status";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

import { ORDER_STEP_KEY } from "./labels";

const STATE_WORD: Record<OrderTimelineStep["state"], AcademorixMessageKey> = {
  done: "mobile.commerce.orderTimeline.state.done",
  current: "mobile.commerce.orderTimeline.state.current",
  skipped: "mobile.commerce.orderTimeline.state.skipped",
  upcoming: "mobile.commerce.orderTimeline.state.upcoming",
};

const OFF_PATH = new Set(["cancelled", "partially_refunded", "refunded"]);

/**
 * Order tracker on Pro `Timeline`: Pending payment → Paid → Fulfilled → Completed, with an
 * off-path last step (Cancelled = danger, Partially refunded / Refunded = warning). Every step
 * has an icon and a spoken state.
 */
export function OrderTimeline({ steps }: { steps: readonly OrderTimelineStep[] }) {
  const { t } = useI18n();
  return (
    <Timeline accessibilityRole="list" density="compact" animation="disable-all">
      {steps.map((s, i) => {
        const off = OFF_PATH.has(s.status);
        const cancelled = s.status === "cancelled";
        const title = t(ORDER_STEP_KEY[s.status]);
        const label = `${title}, ${t(STATE_WORD[s.state])}${s.at ? `, ${shortDate(s.at)}` : ""}`;
        return (
          <Timeline.Item
            key={`${s.status}-${i}`}
            status={stepStatus(s.state, off ? (cancelled ? "cancelled" : "refund") : undefined)}
            accessible
            accessibilityLabel={label}
          >
            <Timeline.Rail>
              <Timeline.Marker>
                {s.state === "current" ? (
                  off ? (
                    <Icon
                      as={cancelled ? X : Undo2}
                      mirror={!cancelled}
                      size={13}
                      color={cancelled ? "danger-soft-foreground" : "warning-soft-foreground"}
                      strokeWidth={2.5}
                    />
                  ) : (
                    <View className="size-2.5 rounded-full bg-accent" />
                  )
                ) : s.state === "done" ? (
                  <Icon as={Check} size={14} color="success-soft-foreground" strokeWidth={2.5} />
                ) : s.state === "skipped" ? (
                  <Icon as={CornerDownRight} mirror size={13} color="muted" />
                ) : (
                  <Icon as={CircleDashed} size={13} color="muted" />
                )}
              </Timeline.Marker>
              <Timeline.Connector />
            </Timeline.Rail>
            <Timeline.Content className="flex-row items-baseline justify-between gap-2">
              <View className="flex-1">
                <Timeline.Title
                  className={`font-body-semibold text-base ${
                    s.state === "upcoming" || s.state === "skipped"
                      ? "text-muted"
                      : "text-foreground"
                  }`}
                >
                  {title}
                </Timeline.Title>
                {s.state === "current" ? (
                  <Text className="font-body-semibold text-xs text-muted">
                    {t("mobile.commerce.orderTimeline.whereNow")}
                  </Text>
                ) : null}
              </View>
              <Text
                className="font-body text-sm text-muted"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {s.at
                  ? shortDate(s.at)
                  : s.state === "skipped"
                    ? t("mobile.commerce.orderTimeline.skipped")
                    : "—"}
              </Text>
            </Timeline.Content>
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}
