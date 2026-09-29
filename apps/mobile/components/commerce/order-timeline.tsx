import type { OrderTimelineStep } from "@academorix/domain";
import { Check, CircleDashed, CornerDownRight, Undo2, X } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { shortDate } from "@/lib/format";

import { ORDER_STEP } from "./labels";

const STATE_WORD: Record<OrderTimelineStep["state"], string> = {
  done: "done",
  current: "current",
  skipped: "skipped",
  upcoming: "not yet",
};

const OFF_PATH = new Set(["cancelled", "partially_refunded", "refunded"]);

/**
 * Order tracker: Pending payment → Paid → Fulfilled → Completed, with an off-path last step
 * (Cancelled / Partially refunded / Refunded). Every step has an icon and a spoken state.
 */
export function OrderTimeline({ steps }: { steps: readonly OrderTimelineStep[] }) {
  return (
    <View accessibilityRole="list">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const off = OFF_PATH.has(s.status);
        const reached = s.state === "done" || s.state === "current";
        const title = ORDER_STEP[s.status];
        const label = `${title}, ${STATE_WORD[s.state]}${s.at ? `, ${shortDate(s.at)}` : ""}`;
        const dot =
          s.state === "current"
            ? off
              ? "border-foreground bg-foreground"
              : "border-success bg-success"
            : s.state === "done"
              ? "border-success bg-success-soft"
              : "border-border bg-surface";
        return (
          <View
            key={`${s.status}-${i}`}
            accessible
            accessibilityLabel={label}
            className="flex-row gap-3"
          >
            <View className="items-center">
              <View className={`size-7 items-center justify-center rounded-full border-2 ${dot}`}>
                {s.state === "current" ? (
                  off ? (
                    <Icon
                      as={s.status === "cancelled" ? X : Undo2}
                      mirror={s.status !== "cancelled"}
                      size={13}
                      color="background"
                      strokeWidth={2.5}
                    />
                  ) : (
                    <View className="size-2.5 rounded-full bg-background" />
                  )
                ) : s.state === "done" ? (
                  <Icon as={Check} size={14} color="success-soft-foreground" strokeWidth={2.5} />
                ) : s.state === "skipped" ? (
                  <Icon as={CornerDownRight} mirror size={13} color="muted" />
                ) : (
                  <Icon as={CircleDashed} size={13} color="muted" />
                )}
              </View>
              {!last ? (
                <View
                  className={`w-0.5 flex-1 ${reached ? "bg-success" : "bg-border"}`}
                  style={{ minHeight: 18 }}
                />
              ) : null}
            </View>
            <View
              className={`flex-1 flex-row items-baseline justify-between gap-2 ${last ? "" : "pb-4"}`}
            >
              <View className="flex-1">
                <Text
                  className={`font-body-semibold text-base ${
                    s.state === "upcoming" || s.state === "skipped"
                      ? "text-muted"
                      : "text-foreground"
                  }`}
                >
                  {title}
                </Text>
                {s.state === "current" ? (
                  <Text className="font-body-semibold text-xs text-muted">Where it is now</Text>
                ) : null}
              </View>
              <Text
                className="font-body text-sm text-muted"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {s.at ? shortDate(s.at) : s.state === "skipped" ? "Skipped" : "—"}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
