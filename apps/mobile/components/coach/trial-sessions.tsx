import { isApiError } from "@academorix/api";
import type { TrialCandidateView, TrialSlotView } from "@academorix/api";
import { useRecordTrialAttendance, useTrialBoard } from "@academorix/api/react";
import { Button } from "heroui-native";
import { Check, X } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { timeRange } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

const sameDay = (iso: string, now: Date) => new Date(iso).toDateString() === now.toDateString();

/**
 * Coach Today: today's trial sessions for the coach's teams, with their trialists; mark each
 * attended or no-show. The server decides who may (`can.attend`; `GET /trials` is scoped to
 * the caller's teams and a coach never receives guardian contact details), so nothing renders
 * when the caller has no trials in reach.
 */
export function TrialSessions({ now }: { now: Date }) {
  const { t } = useI18n();
  const q = useTrialBoard();
  const slots = (q.data?.slots ?? []).filter((s) => sameDay(s.startsAt, now));
  if (!slots.length) return null;
  const candidates = q.data?.candidates ?? [];
  return (
    <Section title={t("mobile.coach.today.trials")} pictogram="session">
      <View className="gap-3">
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
        <Text className="font-body text-sm text-muted">{t("mobile.coach.today.trialsNone")}</Text>
      )}
    </Card>
  );
}

function CandidateRow({ c }: { c: TrialCandidateView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const attend = useRecordTrialAttendance();
  const name = `${c.child.firstName} ${c.child.lastName}`;
  const mark = (attended: boolean) =>
    attend.mutate(
      { candidateId: c.id, attended },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: isApiError(e) ? e.message : t("mobile.coach.today.trialsError"),
          }),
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
            className="flex-1"
            isDisabled={attend.isPending}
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
            className="flex-1"
            isDisabled={attend.isPending}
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
