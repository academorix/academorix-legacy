import type { AlertDismissReason, AlertReturnRule } from "@academorix/oversight-api";
import { useDismissAlert, useIntentKey, useSession } from "@academorix/oversight-api/react";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, useToast } from "heroui-native";
import { BellOff } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text } from "react-native";

import { useAlertWords } from "@/src/components/alert-record/alert-record";
import { EmptyState } from "@/src/components/empty-state/empty-state";
import { Loading } from "@/src/components/screen/screen";
import { ChoiceRows, SheetTitle, WordsField } from "@/src/components/work/work";
import {
  dismissProblem,
  DISMISS_REASONS,
  NOTE_MAX,
  NOTE_MIN,
  RETURN_RULES,
  type DismissProblem,
} from "@/src/functions/alerts.function";
import { useOpenAlerts } from "@/src/functions/boards.function";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * Dismiss this alert (M3, ACA-1331; board CcAlerts): a reason from four, the official's own words
 * (at least 20 characters, never a person's name; kept in the audit log with their name) and what
 * should happen if the signal comes back. The academy never sees dismissed alerts. Needs a signal.
 */

const PROBLEM_KEY = {
  reason: "oversight.alerts.dismiss.error.reason",
  note_short: "oversight.alerts.dismiss.error.note",
  note_long: "oversight.mobile.alerts.noteLong",
  names_person: "oversight.person.refused",
} as const satisfies Record<DismissProblem, string>;

export default function DismissSheet() {
  const { t, td } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useOpenAlerts();
  const words = useAlertWords();
  const session = useSession().data;
  const dismiss = useDismissAlert();
  const intentKey = useIntentKey();
  const [reason, setReason] = useState<AlertDismissReason | null>(null);
  const [note, setNote] = useState("");
  const [ifReturns, setIfReturns] = useState<AlertReturnRule>("next_week");
  const [problem, setProblem] = useState<DismissProblem | null>(null);

  if (query.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  const alert = query.data?.items.find((a) => a.id === id);
  if (!alert || !alert.can.dismiss)
    return (
      <EmptyState
        body={t("oversight.mobile.alerts.goneBody")}
        icon={BellOff}
        title={t("oversight.alerts.dismiss.title")}
      />
    );

  const submit = () => {
    const check = dismissProblem(reason, note);
    if (check || !reason) {
      setProblem(check ?? "reason");
      return;
    }
    setProblem(null);
    dismiss.mutate(
      { alertId: alert.id, reason, note: note.trim(), ifReturns },
      {
        intentKey,
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: t("oversight.alerts.dismiss.done") });
          // The alert leaves the open list: back to the list, past its record.
          router.dismissTo("/alerts");
        },
        onError: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({ variant: "danger", label: t("oversight.mobile.alerts.failed") });
        },
      },
    );
  };

  const errorFor = (which: DismissProblem[]) =>
    problem && which.includes(problem) ? t(PROBLEM_KEY[problem], { min: NOTE_MIN }) : null;

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <SheetTitle subtitle={words.title(alert)} title={t("oversight.alerts.dismiss.title")} />
      <Text className="font-body text-sm text-muted">
        {t("oversight.alerts.dismiss.intro", { authority: session?.authority.shortName ?? "" })}
      </Text>
      <ChoiceRows
        label={t("oversight.alerts.dismiss.why")}
        options={DISMISS_REASONS.map((r) => ({
          value: r,
          label: td(`oversight.alerts.reason.${r}`, r),
          description: td(
            r === "handled_in_case"
              ? "oversight.alerts.reason.handled_in_case.hintNone"
              : `oversight.alerts.reason.${r}.hint`,
            "",
          ),
        }))}
        selected={reason ? [reason] : []}
        onToggle={(r) => {
          setProblem(null);
          setReason(r);
        }}
      />
      {errorFor(["reason"]) ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
          {errorFor(["reason"])}
        </Text>
      ) : null}
      <WordsField
        multiline
        description={t("oversight.alerts.dismiss.counter", {
          min: NOTE_MIN,
          count: note.trim().length,
        })}
        error={errorFor(["note_short", "note_long", "names_person"])}
        label={t("oversight.alerts.dismiss.note")}
        maxLength={NOTE_MAX}
        value={note}
        onChangeText={(v) => {
          setProblem(null);
          setNote(v);
        }}
      />
      <ChoiceRows
        label={t("oversight.alerts.dismiss.returns")}
        options={RETURN_RULES.map((r) => ({ value: r, label: t(`oversight.alerts.dismiss.${r}`) }))}
        selected={[ifReturns]}
        onToggle={setIfReturns}
      />
      <Button
        accessibilityState={{ busy: dismiss.isPending }}
        isDisabled={dismiss.isPending}
        size="lg"
        variant="danger"
        onPress={submit}
      >
        <Button.Label>{t("oversight.alerts.dismiss.action")}</Button.Label>
      </Button>
    </ScrollView>
  );
}
