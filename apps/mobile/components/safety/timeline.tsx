import type { TimelineStep } from "@academorix/domain";
import { Check, CircleDashed, CornerDownRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { time } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

import { SESSION_STAGE_KEYS } from "./domain-labels";

const STATE_WORD: Record<TimelineStep["state"], AcademorixMessageKey> = {
  done: "mobile.safety.timeline.done",
  current: "mobile.safety.timeline.current",
  skipped: "mobile.safety.timeline.skipped",
  upcoming: "mobile.safety.timeline.upcoming",
};

/**
 * Delivery-style vertical tracker (Arrived → Checked in → Session running → Ended → Picked up).
 * Each step carries an icon + a word for its state, so colour is never the only signal.
 */
export function SessionTimeline({ steps }: { steps: readonly TimelineStep[] }) {
  const t = useT();
  return (
    <View accessibilityRole="list" className="gap-0">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const reached = s.state === "done" || s.state === "current";
        const stageLabel = t(SESSION_STAGE_KEYS[s.stage]);
        const label = t("mobile.safety.timeline.a11y", {
          label: stageLabel,
          state: t(STATE_WORD[s.state]),
          at: s.at ? time(s.at) : "none",
          note: s.note ?? "none",
        });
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
                  {stageLabel}
                </Text>
                <Text
                  className="font-body text-sm text-muted"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {s.at
                    ? time(s.at)
                    : s.state === "skipped"
                      ? t("mobile.safety.timeline.skippedCap")
                      : s.state === "current"
                        ? t("mobile.safety.timeline.nowCap")
                        : "—"}
                </Text>
              </View>
              {s.state === "current" ? (
                <Text className="font-body-semibold text-xs text-success-soft-foreground">
                  {t("mobile.safety.timeline.happeningNow")}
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
