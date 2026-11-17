import type { GradingCandidateView, GradingSessionDetail } from "@academorix/api";
import { isApiError } from "@academorix/api";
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
import { Alert, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Rise } from "@/components/ui/rise";
import { Section } from "@/components/ui/section";
import { StripeRow } from "@/components/ui/stripe-row";
import { ToneGlow } from "@/components/ui/tone-glow";
import * as Haptics from "@/lib/haptics";
import { longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { programmeOf } from "@/lib/programme";
import { useToast } from "@/lib/toast";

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

export default function GradingScreen() {
  const { t } = useI18n();
  const { gradingId } = useLocalSearchParams<{ gradingId: string }>();
  const q = useGrading(gradingId as Id<"gradingSession">);
  return (
    <QueryState query={q}>
      {(d) => (
        <Screen onRefresh={() => q.refetch()}>
          <Stack.Screen options={{ title: d.session.title }} />
          <ToneGlow testID="grading.glow" programme={d.session.sportKey} />
          <Rise index={0}>
            <StripeRow
              testID="grading.session"
              programme={programmeOf(d.session.sportKey)}
              title={d.session.teamName}
              subtitle={`${longDate(d.session.heldOn)}${
                d.session.examinerName ? ` · ${d.session.examinerName}` : ""
              }\n${t("mobile.gradings.tallyLong", {
                passed: d.session.tally.passed,
                failed: d.session.tally.failed,
                absent: d.session.tally.absent,
                pending: d.session.tally.pending,
              })}`}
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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.gradings.saveFailed"),
            description: isApiError(e) ? e.message : t("mobile.gradings.tryAgain"),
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
      title={c.athleteName}
      subtitle={c.toGrade ? `${c.fromGrade} → ${c.toGrade}` : c.fromGrade}
      trailing={<Pill label={t(OUTCOME[c.outcome].key)} tone={OUTCOME[c.outcome].tone} />}
    >
      {editable ? (
        <View className="flex-row flex-wrap gap-2">
          {(["passed", "failed", "absent"] as const).map((o) => (
            <Button
              key={o}
              testID={`grading.record.${c.id}.${o}`}
              size="sm"
              variant={o === "passed" ? "primary" : "secondary"}
              isDisabled={record.isPending || c.outcome === o}
              accessibilityLabel={t("mobile.gradings.recordA11y", {
                result: t(RESULT_LABEL[o]),
                name: c.athleteName,
              })}
              onPress={() => choose(o)}
            >
              <Button.Label>{t(RESULT_LABEL[o])}</Button.Label>
            </Button>
          ))}
        </View>
      ) : null}
    </StripeRow>
  );
}

function EnterReady({ d }: { d: GradingSessionDetail }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const q = useGradingReadiness(d.session.teamId);
  const update = useUpdateGrading();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const entered = new Set(d.candidates.map((c) => c.enrollmentId as string));
  const ready = (q.data?.students ?? []).filter(
    (s) => s.readyToGrade && !entered.has(s.enrollmentId) && !s.inSessionId,
  );
  if (ready.length === 0) return null;
  return (
    <Section title={t("mobile.gradings.ready")} pictogram="class">
      <View className="gap-2">
        {ready.map((s) => {
          const on = picked.has(s.enrollmentId);
          return (
            <Button
              key={s.enrollmentId}
              testID={`grading.pick.${s.enrollmentId}`}
              variant={on ? "primary" : "secondary"}
              accessibilityState={{ selected: on }}
              accessibilityLabel={t("mobile.gradings.pickA11y", {
                name: s.athleteName,
                next: s.next ?? "",
              })}
              onPress={() =>
                setPicked((p) => {
                  const next = new Set(p);
                  if (on) next.delete(s.enrollmentId);
                  else next.add(s.enrollmentId);
                  return next;
                })
              }
            >
              <Button.Label>
                {s.athleteName} · {s.grade} → {s.next ?? "—"}
              </Button.Label>
            </Button>
          );
        })}
        <Button
          testID="grading.enter"
          isDisabled={picked.size === 0 || update.isPending}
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
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: t("mobile.gradings.saveFailed"),
                    description: isApiError(e) ? e.message : t("mobile.gradings.tryAgain"),
                  });
                },
              },
            )
          }
        >
          {update.isPending ? <ButtonSpinner /> : null}
          <Button.Label>{t("mobile.gradings.enter", { count: picked.size })}</Button.Label>
        </Button>
      </View>
    </Section>
  );
}

function Complete({ d }: { d: GradingSessionDetail }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const complete = useCompleteGrading();
  return (
    <Button
      testID="grading.complete"
      isDisabled={complete.isPending || d.session.tally.pending > 0 || d.candidates.length === 0}
      onPress={() =>
        complete.mutate(
          { id: d.session.id, version: d.session.version },
          {
            onSuccess: () => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              toast.show({ variant: "success", label: t("mobile.gradings.completed") });
            },
            onError: (e) => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
              toast.show({
                variant: "danger",
                label: t("mobile.gradings.saveFailed"),
                description: isApiError(e) ? e.message : t("mobile.gradings.tryAgain"),
              });
            },
          },
        )
      }
    >
      {complete.isPending ? <ButtonSpinner /> : null}
      <Button.Label>{t("mobile.gradings.complete")}</Button.Label>
    </Button>
  );
}
