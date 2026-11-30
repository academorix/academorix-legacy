import type { TimelineStep } from "@academorix/domain";
import { Timeline } from "heroui-native-pro";
import { Check, CircleDashed, CornerDownRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { stepStatus } from "@/src/components/ui/timeline-status";
import { time } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

import { SESSION_STAGE_KEYS } from "./domain-labels";

const STATE_WORD: Record<TimelineStep["state"], AcademorixMessageKey> = {
  done: "mobile.safety.timeline.done",
  current: "mobile.safety.timeline.current",
  skipped: "mobile.safety.timeline.skipped",
  upcoming: "mobile.safety.timeline.upcoming",
};

/**
 * Delivery-style vertical tracker (Arrived → Checked in → Session running → Ended → Picked up)
 * on Pro `Timeline`. Each step carries an icon + a spoken state word, so colour is never the only
 * signal (Timeline itself adds no state to the accessibility label).
 */
export function SessionTimeline({ steps }: { steps: readonly TimelineStep[] }) {
  const t = useT();
  return (
    <Timeline accessibilityRole="list" animation="disable-all">
      {steps.map((s) => {
        // An arrival typed in at the check-in station carries the note "station": say so (S6).
        const atStation = s.stage === "arrived" && s.note === "station";
        const stageLabel = atStation
          ? t("mobile.safety.stage.arrivedAtStation")
          : t(SESSION_STAGE_KEYS[s.stage]);
        const label = t("mobile.safety.timeline.a11y", {
          label: stageLabel,
          state: t(STATE_WORD[s.state]),
          at: s.at ? time(s.at) : "none",
          note: atStation ? "none" : (s.note ?? "none"),
        });
        return (
          <Timeline.Item
            key={s.stage}
            status={stepStatus(s.state)}
            accessible
            accessibilityLabel={label}
          >
            <Timeline.Rail>
              <Timeline.Marker>
                {s.state === "current" ? (
                  <View className="size-2.5 rounded-full bg-accent" />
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
            <Timeline.Content className="gap-0.5">
              <View className="flex-row items-baseline justify-between gap-2">
                <Timeline.Title
                  className={`font-body-semibold text-base ${
                    s.state === "upcoming" || s.state === "skipped"
                      ? "text-muted"
                      : "text-foreground"
                  }`}
                >
                  {stageLabel}
                </Timeline.Title>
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
                <Text className="font-body-semibold text-xs text-accent">
                  {t("mobile.safety.timeline.happeningNow")}
                </Text>
              ) : null}
              {s.note ? (
                <Timeline.Description className="font-body text-sm text-muted">
                  {s.note}
                </Timeline.Description>
              ) : null}
            </Timeline.Content>
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}
