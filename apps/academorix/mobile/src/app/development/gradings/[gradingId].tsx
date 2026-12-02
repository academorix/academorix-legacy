import type { GradingCandidateView, GradingSessionDetail } from "@academorix/api";
import {
  useCompleteGrading,
  useGrading,
  useGradingReadiness,
  useRecordGradingResult,
  useUpdateGrading,
} from "@academorix/api/react";
import type { GradingOutcome, Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { Check, Minus, X } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Face } from "@/src/components/ui/staff-avatar";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { longDate } from "@/src/functions/format.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { programmeOf } from "@/src/functions/programme.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * One grading (row 2.34): the coach records each student's result at the mat. A pass moves the
 * card to the next grade and issues the grading certificate — it is final, so it asks first.
 * Ready students of the team can be entered while the grading is planned. A tone pool opens it
 * and the session and each student are stripe rows in the team's programme.
 */
const OUTCOME: Record<GradingOutcome, { key: AcademorixMessageKey; tone: Tone }> = {
  pending: { key: "mobile.gradings.outcome.pending", tone: "neutral" },
  passed: { key: "mobile.gradings.outcome.passed", tone: "success" },
  failed: { key: "mobile.gradings.outcome.failed", tone: "warning" },
  absent: { key: "mobile.gradings.outcome.absent", tone: "neutral" },
};

const RESULT_LABEL: Record<Exclude<GradingOutcome, "pending">, AcademorixMessageKey> = {
  passed: "mobile.gradings.pass",
  failed: "mobile.gradings.notYet",
  absent: "mobile.gradings.absent",
};

const RESULT_ICON = { passed: Check, failed: X, absent: Minus } as const;

export default function GradingScreen() {
  const { t } = useI18n();
  const { gradingId } = useLocalSearchParams<{ gradingId: string }>();
  const q = useGrading(gradingId as Id<"gradingSession">);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.grading")}>
      {(d) => (
        <Screen onRefresh={() => q.refetch()}>
          <Stack.Screen options={{ title: d.session.title }} />
          <ToneGlow testID="grading.glow" programme={d.session.sportKey} />
          <Rise index={0}>
            <StripeRow
              testID="grading.session"
              programme={programmeOf(d.session.sportKey)}
              title={memberText(d.session.teamName)}
              subtitle={memberText(
                `${longDate(d.session.heldOn)}${
                  d.session.examinerName ? ` · ${d.session.examinerName}` : ""
                }\n${t("mobile.gradings.tallyLong", {
                  passed: d.session.tally.passed,
                  failed: d.session.tally.failed,
                  absent: d.session.tally.absent,
                  pending: d.session.tally.pending,
                })}`,
              )}
              subtitleLines={3}
            />
          </Rise>
          <Section title={t("mobile.gradings.students")} pictogram="athlete">
            {d.candidates.length === 0 ? (
              <Empty
                pictogram="athlete"
                title={t("mobile.gradings.noStudents")}
                description={d.session.canManage ? t("mobile.gradings.noStudentsBody") : undefined}
              />
            ) : (
              <View className="gap-3">
                {d.candidates.map((c) => (
                  <CandidateRow key={c.id} d={d} c={c} />
                ))}
              </View>
            )}
          </Section>
          {d.session.canManage ? <EnterReady d={d} /> : null}
          {d.session.canManage ? <Complete d={d} /> : null}
        </Screen>
      )}
    </QueryState>
  );
}

function CandidateRow({ d, c }: { d: GradingSessionDetail; c: GradingCandidateView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const record = useRecordGradingResult();
  const online = useIsOnline();
  const save = (outcome: Exclude<GradingOutcome, "pending">) =>
    record.mutate(
      { id: d.session.id, candidateId: c.id, outcome },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label:
              outcome === "passed"
                ? t("mobile.gradings.passedToast", { name: c.athleteName })
                : t("mobile.gradings.recorded"),
          });
        },
        onError: (e) => {
          toastFailure(toast, t("mobile.gradings.saveFailed"), e, {
            fallback: t("mobile.gradings.tryAgain"),
          });
        },
      },
    );
  const choose = (outcome: Exclude<GradingOutcome, "pending">) =>
    outcome === "passed"
      ? Alert.alert(
          t("mobile.gradings.passTitle", { name: c.athleteName }),
          t("mobile.gradings.passBody", { grade: c.fromGrade }),
          [
            { text: t("mobile.gradings.cancel"), style: "cancel" },
            { text: t("mobile.gradings.pass"), onPress: () => save("passed") },
          ],
        )
      : save(outcome);
  const editable = d.session.canManage && c.outcome !== "passed";
  return (
    <StripeRow
      testID={`grading.candidate.${c.id}`}
      programme={programmeOf(d.session.sportKey)}
      title={memberText(c.athleteName)}
      leading={
        <Face
          kind="athlete"
          size="base"
          firstName={c.athleteName.split(" ")[0] ?? c.athleteName}
          lastName={c.athleteName.split(" ").slice(1).join(" ")}
          seed={c.athleteId}
          sportKey={d.session.sportKey}
        />
      }
      subtitle={c.toGrade ? `${c.fromGrade} → ${c.toGrade}` : c.fromGrade}
      trailing={<Pill label={t(OUTCOME[c.outcome].key)} tone={OUTCOME[c.outcome].tone} />}
    >
      {editable ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t("mobile.coachDev.gradings.resultFor", { name: c.athleteName })}
          className="flex-row gap-2"
        >
          {(["passed", "failed", "absent"] as const).map((o) => (
            <Button
              key={o}
              testID={`grading.record.${c.id}.${o}`}
              variant="secondary"
              className="min-h-11 flex-1"
              isDisabled={record.isPending || c.outcome === o || !online}
              accessibilityLabel={t("mobile.gradings.recordA11y", {
                result: t(RESULT_LABEL[o]),
                name: c.athleteName,
              })}
              onPress={() => choose(o)}
            >
              <Icon as={RESULT_ICON[o]} size={14} />
              <Button.Label className="font-body-semibold">{t(RESULT_LABEL[o])}</Button.Label>
            </Button>
          ))}
        </View>
      ) : null}
      {editable && !online ? (
        <Text
          testID={`grading.record.offline.${c.id}`}
          accessibilityLiveRegion="polite"
          className="font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </StripeRow>
  );
}

function EnterReady({ d }: { d: GradingSessionDetail }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const q = useGradingReadiness(d.session.teamId);
  const update = useUpdateGrading();
  const online = useIsOnline();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const entered = new Set(d.candidates.map((c) => c.enrollmentId as string));
  const ready = (q.data?.students ?? []).filter(
    (s) => s.readyToGrade && !entered.has(s.enrollmentId) && !s.inSessionId,
  );
  if (ready.length === 0) return null;
  return (
    <Section title={t("mobile.gradings.ready")} pictogram="class">
      <View className="gap-2.5">
        {ready.map((s) => {
          const on = picked.has(s.enrollmentId);
          return (
            <StripeRow
              key={s.enrollmentId}
              testID={`grading.pick.${s.enrollmentId}`}
              programme={programmeOf(d.session.sportKey)}
              title={memberText(s.athleteName)}
              subtitle={`${s.grade} → ${s.next ?? "—"}`}
              accessibilityLabel={t("mobile.gradings.pickA11y", {
                name: s.athleteName,
                next: s.next ?? "",
              })}
              selected={on}
              pressableProps={{
                accessibilityRole: "checkbox",
                accessibilityState: { checked: on },
              }}
              leading={
                <Face
                  kind="athlete"
                  size="base"
                  firstName={s.athleteName.split(" ")[0] ?? s.athleteName}
                  lastName={s.athleteName.split(" ").slice(1).join(" ")}
                  seed={s.athleteId}
                  sportKey={d.session.sportKey}
                />
              }
              trailing={
                on ? (
                  <Pill label={t("mobile.coachDev.gradings.picked")} tone="accent" icon={Check} />
                ) : null
              }
              onPress={() => {
                void Haptics.selectionAsync();
                setPicked((p) => {
                  const next = new Set(p);
                  if (on) next.delete(s.enrollmentId);
                  else next.add(s.enrollmentId);
                  return next;
                });
              }}
            />
          );
        })}
        <Button
          testID="grading.enter"
          variant="secondary"
          className="min-h-11"
          isDisabled={picked.size === 0 || update.isPending || !online}
          onPress={() =>
            update.mutate(
              {
                id: d.session.id,
                version: d.session.version,
                add: [...picked] as Id<"enrollment">[],
              },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  setPicked(new Set());
                  toast.show({
                    variant: "success",
                    label: t("mobile.gradings.entered", { count: picked.size }),
                  });
                },
                onError: (e) => {
                  toastFailure(toast, t("mobile.gradings.saveFailed"), e, {
                    fallback: t("mobile.gradings.tryAgain"),
                  });
                },
              },
            )
          }
        >
          {update.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.gradings.enter", { count: picked.size })}
          </Button.Label>
        </Button>
        {!online ? (
          <Text
            testID="grading.enter.offline"
            accessibilityLiveRegion="polite"
            className="font-body text-xs text-muted"
          >
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
      </View>
    </Section>
  );
}

function Complete({ d }: { d: GradingSessionDetail }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const complete = useCompleteGrading();
  const online = useIsOnline();
  const blocked = d.session.tally.pending > 0 || d.candidates.length === 0;
  return (
    <View className="gap-2">
      <Button
        testID="grading.complete"
        size="lg"
        className="min-h-12"
        isDisabled={complete.isPending || blocked || !online}
        onPress={() =>
          complete.mutate(
            { id: d.session.id, version: d.session.version },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({ variant: "success", label: t("mobile.gradings.completed") });
              },
              onError: (e) => {
                toastFailure(toast, t("mobile.gradings.saveFailed"), e, {
                  fallback: t("mobile.gradings.tryAgain"),
                });
              },
            },
          )
        }
      >
        {complete.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{t("mobile.gradings.complete")}</Button.Label>
      </Button>
      {!online ? (
        <Text
          testID="grading.complete.offline"
          accessibilityLiveRegion="polite"
          className="px-1 text-center font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      {blocked ? (
        <Text className="px-1 text-center font-body text-xs text-muted">
          {t("mobile.coachDev.gradings.completeHint")}
        </Text>
      ) : null}
    </View>
  );
}
