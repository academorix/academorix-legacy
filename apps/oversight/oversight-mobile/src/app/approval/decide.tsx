import {
  useApproval,
  useDecideApproval,
  useIntentKey,
  useStepUp,
} from "@academorix/oversight-api/react";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, useThemeColor, useToast } from "heroui-native";
import { ClipboardCheck, KeyRound } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useApprovalWords } from "@/src/components/approval-record/approval-record";
import { EmptyState } from "@/src/components/empty-state/empty-state";
import { Loading } from "@/src/components/screen/screen";
import { SheetTitle, WordsField } from "@/src/components/work/work";
import {
  approvalRefusalOf,
  decisionFrom,
  decisionOutcome,
  isEndedRefusal,
  nextStep,
  OUTCOME_KEY,
  REASON_MAX,
  reasonProblem,
  type Decision,
  type ReasonProblem,
} from "@/src/functions/approvals.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { asksForStepUp } from "@/src/functions/step-up.function";

/*
 * Your decision (M3, ACA-1331): approve or decline the step that waits for the official, with a
 * reason (20 to 500 characters to decline, optional to approve, never a person's name). Every
 * decision is a step-up call: a refusal for a fresh code opens the step-up sheet (`StepUpHost`), and
 * after the code the official presses again; the sheet keeps what they wrote. One intent key per
 * decision, so a retry after a failure they could not see replays the first attempt. Needs a
 * signal: a decision is never kept on the phone to send later.
 */

const PROBLEM_KEY = {
  reason_needed: "oversight.approvals.refused.reason",
  too_long: "oversight.approvals.refused.reason",
  names_person: "oversight.person.refused",
} as const satisfies Record<ReasonProblem, string>;

function DecideForm({ approvalId, decision }: { approvalId: string; decision: Decision }) {
  const { t } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const words = useApprovalWords();
  const query = useApproval(approvalId);
  const decide = useDecideApproval();
  const intentKey = useIntentKey();
  const stepUp = useStepUp();
  const accent = useThemeColor("accent-soft-foreground");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<ReasonProblem | "server" | null>(null);
  const a = query.data;
  if (query.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  if (!a || !a.can.decide || a.state !== "pending")
    return (
      <EmptyState
        body={t("oversight.mobile.approvals.notYoursBody")}
        icon={ClipboardCheck}
        title={t("oversight.approvals.decide.title")}
      />
    );

  const submit = () => {
    const check = reasonProblem(decision, reason);
    if (check) {
      setProblem(check);
      return;
    }
    setProblem(null);
    decide.mutate(
      {
        approvalId: a.approvalId,
        decision,
        revision: a.revision,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      },
      {
        intentKey,
        onSuccess: (answer) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          const after = nextStep(answer);
          toast.show({
            variant: "success",
            label: t(OUTCOME_KEY[decisionOutcome(answer)], { who: after ? words.who(after) : "" }),
          });
          router.back();
        },
        onError: (error) => {
          // A fresh code is the step-up sheet's: press again after it.
          if (asksForStepUp(error)) return;
          const refused = approvalRefusalOf(error);
          if (refused === "reason") {
            setProblem("server");
            return;
          }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label:
              refused === "stale_revision"
                ? t("oversight.mobile.approvals.changed")
                : t(`oversight.approvals.refused.${refused}`),
          });
          if (isEndedRefusal(refused)) {
            void query.refetch();
            router.back();
          }
        },
      },
    );
  };

  const fieldError =
    problem === "server"
      ? t("oversight.approvals.refused.reason")
      : problem
        ? t(PROBLEM_KEY[problem])
        : null;
  const approving = decision === "approve";
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <SheetTitle
        subtitle={words.summary(a)}
        title={t(
          approving ? "oversight.approvals.decide.approve" : "oversight.approvals.decide.decline",
        )}
      />
      <WordsField
        multiline
        description={t("oversight.approvals.decide.reasonHint")}
        error={fieldError}
        label={t("oversight.approvals.decide.reason")}
        maxLength={REASON_MAX}
        value={reason}
        onChangeText={(v) => {
          setProblem(null);
          setReason(v);
        }}
      />
      <Text className="font-body text-xs text-muted">
        {t("oversight.approvals.decide.counter", { count: reason.length, max: REASON_MAX })}
      </Text>
      {stepUp && !stepUp.stepUpFresh ? (
        <View className="flex-row items-center gap-2 rounded-xl bg-surface px-4 py-3">
          <KeyRound color={accent} size={18} />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("oversight.auth.stepUp.why.approval")}
          </Text>
        </View>
      ) : null}
      <Button
        accessibilityState={{ busy: decide.isPending }}
        isDisabled={decide.isPending}
        size="lg"
        variant={approving ? "primary" : "danger"}
        onPress={submit}
      >
        <Button.Label>
          {t(
            approving ? "oversight.approvals.decide.approve" : "oversight.approvals.decide.decline",
          )}
        </Button.Label>
      </Button>
      <Text className="font-body text-xs text-muted">
        {t("oversight.mobile.approvals.needsSignal")}
      </Text>
    </ScrollView>
  );
}

export default function DecideSheet() {
  const { t } = useI18n();
  const { id, decision } = useLocalSearchParams<{ id: string; decision: string }>();
  const chosen = decisionFrom(decision);
  if (!id || !chosen)
    return (
      <EmptyState
        body={t("oversight.mobile.approvals.notYoursBody")}
        icon={ClipboardCheck}
        title={t("oversight.approvals.decide.title")}
      />
    );
  return <DecideForm approvalId={id} decision={chosen} />;
}
