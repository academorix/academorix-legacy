import { isNotAvailable } from "@academorix/api";
import type { TrialCandidateView, TrialSlotView } from "@academorix/api";
import { useRecordTrialAttendance, useTrialBoard } from "@academorix/api/react";
import { Button } from "heroui-native";
import { Check, X } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { timeRange } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { useToast } from "@/src/functions/toast.function";

const sameDay = (iso: string, now: Date) => new Date(iso).toDateString() === now.toDateString();

/**
 * Coach Today: today's trial sessions for the coach's teams, with their trialists; mark each
 * attended or no-show. The server decides who may (`can.attend`; `GET /trials` is scoped to
 * the caller's teams and a coach never receives guardian contact details), so nothing renders
 * when the caller has no trials in reach. Nothing either while the `trials` module is off: the
 * server refuses the board then (ACA-2583).
 */
export function TrialSessions({ now }: { now: Date }) {
  return useModuleOn("trials") ? <TodayTrials now={now} /> : null;
}

function TodayTrials({ now }: { now: Date }) {
  const { t } = useI18n();
  const online = useIsOnline();
  const q = useTrialBoard();
  const slots = (q.data?.slots ?? []).filter((s) => sameDay(s.startsAt, now));
  // A failed load must not read as "no trials today". Not allowed or gone stays quiet: a coach with
  // no trials in reach is a normal state (the server scopes the board), not a fault.
  if (q.isError && !q.data) {
    const copy = ERROR_COPY[errorKind(q.error, online)];
    if (copy.action !== "retry" || isNotAvailable(q.error)) return null;
    return (
      <Section title={t("mobile.coach.today.trials")} pictogram="session">
        <Notice
          tone="warning"
          title={t("mobile.coach.state.trialsFailed")}
          testID="today.trials.error"
          action={
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11 self-start"
              testID="today.trials.retry"
              accessibilityLabel={t("mobile.queryState.retry")}
              onPress={() => void q.refetch()}
            >
              <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
            </Button>
          }
        >
          {t(copy.descriptionKey)}
        </Notice>
      </Section>
    );
  }
  if (!slots.length) return null;
  const candidates = q.data?.candidates ?? [];
  const canAttend = candidates.some((c) => c.can.attend);
  return (
    <Section title={t("mobile.coach.today.trials")} pictogram="session">
      <View className="gap-3">
        {!online && canAttend ? (
          <Text
            testID="today.trials.offline"
            accessibilityLiveRegion="polite"
            className="font-body text-xs text-muted"
          >
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
        {slots.map((s) => (
          <SlotCard key={s.id} slot={s} candidates={candidates.filter((c) => c.slotId === s.id)} />
        ))}
      </View>
    </Section>
  );
}

function SlotCard({
  slot,
  candidates,
}: {
  slot: TrialSlotView;
  candidates: readonly TrialCandidateView[];
}) {
  const { t } = useI18n();
  return (
    <Card className="gap-3">
      <View className="gap-1">
        <Text className="font-body-semibold text-base text-foreground">{slot.teamName}</Text>
        <Text className="font-body text-xs text-muted">
          {timeRange(slot.startsAt, slot.endsAt)} · {slot.venue}
        </Text>
      </View>
      {candidates.length ? (
        candidates.map((c) => <CandidateRow key={c.id} c={c} />)
      ) : (
        <Empty
          compact
          pictogram="athlete"
          testID="coach.trials.empty"
          title={t("mobile.coach.today.trialsNone")}
        />
      )}
    </Card>
  );
}

function CandidateRow({ c }: { c: TrialCandidateView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const attend = useRecordTrialAttendance();
  const online = useIsOnline();
  const name = `${c.child.firstName} ${c.child.lastName}`;
  const mark = (attended: boolean) =>
    attend.mutate(
      { candidateId: c.id, attended },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
        onError: (e) => toastFailure(toast, t("mobile.coach.today.trialsError"), e),
      },
    );
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <Text numberOfLines={1} className="flex-1 font-body-medium text-base text-foreground">
          {name} · {t("mobile.coach.today.trialAge", { age: c.child.age })}
        </Text>
        {c.status === "attended" ? (
          <Pill label={t("mobile.coach.today.trialAttended")} tone="success" icon={Check} />
        ) : c.status === "no_show" ? (
          <Pill label={t("mobile.coach.today.trialNoShow")} tone="neutral" icon={X} />
        ) : null}
      </View>
      {c.can.attend ? (
        <View className="flex-row gap-2">
          <Button
            testID={`today.trial.attended.${c.id}`}
            size="sm"
            className="min-h-11 flex-1"
            isDisabled={attend.isPending || !online}
            onPress={() => mark(true)}
            accessibilityLabel={t("mobile.coach.today.trialMarkAttendedFor", { name })}
          >
            <Icon as={Check} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.coach.today.trialAttended")}
            </Button.Label>
          </Button>
          <Button
            testID={`today.trial.noShow.${c.id}`}
            size="sm"
            variant="secondary"
            className="min-h-11 flex-1"
            isDisabled={attend.isPending || !online}
            onPress={() => mark(false)}
            accessibilityLabel={t("mobile.coach.today.trialMarkNoShowFor", { name })}
          >
            <Icon as={X} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.coach.today.trialNoShow")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
    </View>
  );
}
