import type { RtpView } from "@academorix/api";
import { RTP_STAGES } from "@academorix/domain";
import { Check, Lock } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { dayLabel, time } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

/** Return-to-play stage copy, by stage (the domain's English text is the fallback elsewhere). */
const RTP_STAGE_KEYS: Record<string, { head: AcademorixMessageKey; body: AcademorixMessageKey }> = {
  rest: {
    head: "mobile.safety.rtpProgress.stage.rest.label",
    body: "mobile.safety.rtpProgress.stage.rest.detail",
  },
  light_activity: {
    head: "mobile.safety.rtpProgress.stage.light_activity.label",
    body: "mobile.safety.rtpProgress.stage.light_activity.detail",
  },
  aerobic: {
    head: "mobile.safety.rtpProgress.stage.aerobic.label",
    body: "mobile.safety.rtpProgress.stage.aerobic.detail",
  },
  sport_specific: {
    head: "mobile.safety.rtpProgress.stage.sport_specific.label",
    body: "mobile.safety.rtpProgress.stage.sport_specific.detail",
  },
  non_contact_training: {
    head: "mobile.safety.rtpProgress.stage.non_contact_training.label",
    body: "mobile.safety.rtpProgress.stage.non_contact_training.detail",
  },
  full_contact: {
    head: "mobile.safety.rtpProgress.stage.full_contact.label",
    body: "mobile.safety.rtpProgress.stage.full_contact.detail",
  },
  return_to_play: {
    head: "mobile.safety.rtpProgress.stage.return_to_play.label",
    body: "mobile.safety.rtpProgress.stage.return_to_play.detail",
  },
};

/** The domain's blocked-reason sentences, by their exact text. */
const RTP_BLOCKED_KEYS: Record<string, AcademorixMessageKey> = {
  "Protocol complete": "mobile.safety.rtpProgress.blocked.complete",
  "At least 24 hours symptom-free at each stage": "mobile.safety.rtpProgress.blocked.symptomFree",
  "Full contact needs written medical clearance": "mobile.safety.rtpProgress.blocked.clearance",
};

/** Graduated return-to-play: every stage with done / current / to come, plus what's blocking the next. */
export function RtpProgress({ rtp }: { rtp: RtpView }) {
  const t = useT();
  const s = rtp.status;
  return (
    <View className="gap-3 rounded-md border border-border bg-surface p-4">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.safety.rtpProgress.title")}
        </Text>
        <Pill
          label={
            s.cleared
              ? t("mobile.safety.rtpProgress.cleared")
              : t("mobile.safety.rtpProgress.stageOf", {
                  n: s.index + 1,
                  total: RTP_STAGES.length,
                })
          }
          tone={s.cleared ? "success" : "warning"}
        />
      </View>
      <View className="gap-2">
        {RTP_STAGES.map((st, i) => {
          const done = i < rtp.completed.length;
          const current = !s.cleared && i === s.index;
          const mark = rtp.completed[i];
          const word = done
            ? t("mobile.safety.rtpProgress.done")
            : current
              ? t("mobile.safety.rtpProgress.currentStage")
              : t("mobile.safety.rtpProgress.toCome");
          const keys = RTP_STAGE_KEYS[st.stage];
          const stLabel = keys ? t(keys.head) : st.label;
          const stDetail = keys ? t(keys.body) : st.detail;
          return (
            <View
              key={st.stage}
              accessible
              accessibilityLabel={t("mobile.safety.rtpProgress.stageA11y", {
                label: stLabel,
                word,
                when: mark ? `${dayLabel(mark.at)} ${time(mark.at)}` : "none",
                detail: stDetail,
              })}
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
                  {stLabel}
                  {current ? t("mobile.safety.rtpProgress.nowSuffix") : ""}
                </Text>
                {current || !done ? (
                  <Text className="font-body text-xs text-muted">{stDetail}</Text>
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
            {RTP_BLOCKED_KEYS[s.blockedReason]
              ? t(RTP_BLOCKED_KEYS[s.blockedReason]!)
              : s.blockedReason}
            {!s.canAdvance && s.nextEligibleAt
              ? t("mobile.safety.rtpProgress.nextStageFrom", {
                  when: `${dayLabel(s.nextEligibleAt)} ${time(s.nextEligibleAt)}`,
                })
              : ""}
          </Text>
        </View>
      ) : null}
      {rtp.medicalClearance ? (
        <Text className="font-body text-xs text-muted">
          {t("mobile.safety.rtpProgress.clearance", {
            by: rtp.medicalClearance.by,
            reference: rtp.medicalClearance.reference,
          })}
        </Text>
      ) : null}
    </View>
  );
}
