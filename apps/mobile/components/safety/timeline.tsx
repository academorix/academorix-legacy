import type { TimelineStep } from "@academorix/domain";
import { Check, CircleDashed, CornerDownRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { time } from "@/lib/format";

const STATE_WORD: Record<TimelineStep["state"], string> = {
  done: "done",
  current: "now",
  skipped: "skipped",
  upcoming: "not yet",
};

/**
 * Delivery-style vertical tracker (Arrived → Checked in → Session running → Ended → Picked up).
 * Each step carries an icon + a word for its state, so colour is never the only signal.
 */
export function SessionTimeline({ steps }: { steps: readonly TimelineStep[] }) {
  return (
    <View accessibilityRole="list" className="gap-0">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const reached = s.state === "done" || s.state === "current";
        const label = `${s.label}, ${STATE_WORD[s.state]}${s.at ? ` at ${time(s.at)}` : ""}${s.note ? `, ${s.note}` : ""}`;
        return (
          <View key={s.stage} accessible accessibilityLabel={label} className="flex-row gap-3">
            <View className="items-center">
              <View
                className={`size-7 items-center justify-center rounded-full border-2 ${
                  s.state === "current"
                    ? "border-success bg-success"
                    : s.state === "done"
                      ? "border-success bg-success-soft"
                      : "border-border bg-surface"
                }`}
              >
                {s.state === "current" ? (
                  <View className="size-2.5 rounded-full bg-background" />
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
                  style={{ minHeight: 22 }}
                />
              ) : null}
            </View>
            <View className={`flex-1 gap-0.5 ${last ? "" : "pb-4"}`}>
              <View className="flex-row items-baseline justify-between gap-2">
                <Text
                  className={`font-body-semibold text-base ${
                    s.state === "upcoming" || s.state === "skipped"
                      ? "text-muted"
                      : "text-foreground"
                  }`}
                >
                  {s.label}
                </Text>
                <Text
                  className="font-body text-sm text-muted"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {s.at
                    ? time(s.at)
                    : s.state === "skipped"
                      ? "Skipped"
                      : s.state === "current"
                        ? "Now"
                        : "—"}
                </Text>
              </View>
              {s.state === "current" ? (
                <Text className="font-body-semibold text-xs text-success-soft-foreground">
                  Happening now
                </Text>
              ) : null}
              {s.note ? <Text className="font-body text-sm text-muted">{s.note}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
