import type { RtpView } from "@academorix/api";
import { RTP_STAGES } from "@academorix/domain";
import { Check, Lock } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { dayLabel, time } from "@/lib/format";

/** Graduated return-to-play: every stage with done / current / to come, plus what's blocking the next. */
export function RtpProgress({ rtp }: { rtp: RtpView }) {
  const s = rtp.status;
  return (
    <View className="gap-3 rounded-md border border-border bg-surface p-4">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="font-body-semibold text-base text-foreground">Return to play</Text>
        <Pill
          label={s.cleared ? "Cleared" : `Stage ${s.index + 1} of ${RTP_STAGES.length}`}
          tone={s.cleared ? "success" : "warning"}
        />
      </View>
      <View className="gap-2">
        {RTP_STAGES.map((st, i) => {
          const done = i < rtp.completed.length;
          const current = !s.cleared && i === s.index;
          const mark = rtp.completed[i];
          const word = done ? "done" : current ? "current stage" : "to come";
          return (
            <View
              key={st.stage}
              accessible
              accessibilityLabel={`${st.label}, ${word}${mark ? `, ${dayLabel(mark.at)} ${time(mark.at)}` : ""}. ${st.detail}`}
              className="flex-row gap-3"
            >
              <View
                className={`mt-0.5 size-5 items-center justify-center rounded-full border ${
                  done
                    ? "border-success bg-success-soft"
                    : current
                      ? "border-warning bg-warning-soft"
                      : "border-border"
                }`}
              >
                {done ? (
                  <Icon as={Check} size={12} color="success-soft-foreground" strokeWidth={2.5} />
                ) : current ? (
                  <View className="size-2 rounded-full bg-warning" />
                ) : null}
              </View>
              <View className="flex-1">
                <Text
                  className={`font-body-semibold text-sm ${done || current ? "text-foreground" : "text-muted"}`}
                >
                  {st.label}
                  {current ? " · now" : ""}
                </Text>
                {current || !done ? (
                  <Text className="font-body text-xs text-muted">{st.detail}</Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
      {!s.cleared && s.blockedReason ? (
        <View className="flex-row items-center gap-2">
          <Icon as={Lock} size={14} color="muted" />
          <Text className="flex-1 font-body text-xs text-muted">
            {s.blockedReason}
            {!s.canAdvance && s.nextEligibleAt
              ? ` · next stage from ${dayLabel(s.nextEligibleAt)} ${time(s.nextEligibleAt)}`
              : ""}
          </Text>
        </View>
      ) : null}
      {rtp.medicalClearance ? (
        <Text className="font-body text-xs text-muted">
          Medical clearance: {rtp.medicalClearance.by} · {rtp.medicalClearance.reference}
        </Text>
      ) : null}
    </View>
  );
}
