import type { CloseMissingKind } from "@academorix/oversight-api";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Separator, useToast } from "heroui-native";
import { Fragment, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";

import { Loading, SectionLabel } from "@/components/screen";
import {
  ChoiceRows,
  OUTCOME_WORD,
  PROBLEM_WORD,
  RECEIPT_WORD,
  SheetTitle,
  WordsField,
  useItemLabel,
} from "@/components/work";
import { useI18n, type AppKey } from "@/lib/i18n";
import { DECLARATION_MAX, planClose, type ActionProblem } from "@/lib/inspect/actions";
import { useVisitWork } from "@/lib/inspect/use-visit-work";
import type { Receipt } from "@/lib/inspect/work";

/*
 * Closing the visit on the phone (M2, ACA-1329): what still blocks it (each item unanswered, or a
 * "not met" without its finding or its picture), then what the academy did with the report and the
 * inspector's integrity line. The close is kept and sent after everything before it, in order; the
 * server checks it all again and its answer stands.
 */

const MISSING_WORD: Readonly<Record<CloseMissingKind, AppKey>> = {
  unanswered: "oversight.mobile.work.missing.unanswered",
  evidence_missing: "oversight.mobile.work.missing.evidence",
  reason_missing: "oversight.mobile.work.missing.reason",
  finding_missing: "oversight.mobile.work.missing.finding",
};

const RECEIPTS: readonly Receipt[] = ["received", "declined", "refused"];

export default function CloseSheet() {
  const { t, format } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const label = useItemLabel();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { work, act } = useVisitWork(id);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [offered, setOffered] = useState<"none" | "declared" | null>(null);
  const [declaration, setDeclaration] = useState("");
  const [problem, setProblem] = useState<ActionProblem | null>(null);
  const [saving, setSaving] = useState(false);
  if (!work) return <Loading label={t("oversight.mobile.loading")} />;

  const close = async () => {
    if (!receipt || !offered) {
      setProblem(!receipt ? "receipt_needed" : "integrity_needed");
      return;
    }
    const check = planClose(work, {
      receipt,
      integrity: offered === "none" ? { offered } : { offered, declaration },
    });
    if (!check.ok) {
      setProblem(check.problem);
      return;
    }
    setSaving(true);
    const kept = await act(check);
    setSaving(false);
    if (!kept) {
      toast.show({ variant: "danger", label: t("oversight.mobile.work.keepFailed") });
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  const confirm = () =>
    Alert.alert(
      t("oversight.mobile.work.closeSheet.confirmTitle"),
      t("oversight.mobile.work.closeSheet.confirmBody"),
      [
        { text: t("oversight.mobile.work.closeSheet.cancel"), style: "cancel" },
        { text: t("oversight.mobile.work.closeSheet.confirm"), onPress: () => void close() },
      ],
    );

  const byKey = new Map(work.items.map((w) => [w.item.key, w.item]));
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <SheetTitle
        subtitle={t("oversight.mobile.work.progress", {
          answered: work.totals.answered,
          total: work.totals.items,
        })}
        title={t("oversight.mobile.work.close")}
      />
      <View accessible className="flex-row flex-wrap gap-x-4 gap-y-1">
        {(["met", "not_met", "not_seen", "not_applicable"] as const).map((o) => (
          <Text key={o} className="font-body text-sm text-foreground">
            {`${t(OUTCOME_WORD[o])}: ${format.number(work.outcomes[o])}`}
          </Text>
        ))}
      </View>

      {work.missing.length > 0 ? (
        <>
          <SectionLabel>{t("oversight.mobile.work.closeSheet.missingSection")}</SectionLabel>
          <View className="rounded-xl bg-surface">
            {work.missing.map((m, i) => {
              const item = byKey.get(m.itemKey);
              return (
                <Fragment key={`${m.itemKey}:${m.kind}`}>
                  {i > 0 ? <Separator /> : null}
                  <View accessible className="gap-0.5 px-4 py-3">
                    <Text className="font-body-medium text-sm text-foreground">
                      {item ? label(item) : m.itemKey}
                    </Text>
                    <Text className="font-body text-xs text-muted">{t(MISSING_WORD[m.kind])}</Text>
                  </View>
                </Fragment>
              );
            })}
          </View>
          <Text className="font-body text-sm text-muted">
            {t("oversight.mobile.work.problem.closeBlocked")}
          </Text>
        </>
      ) : (
        <>
          <ChoiceRows
            label={t("oversight.mobile.work.closeSheet.receipt")}
            options={RECEIPTS.map((r) => ({ value: r, label: t(RECEIPT_WORD[r]) }))}
            selected={receipt ? [receipt] : []}
            onToggle={(r) => {
              setProblem(null);
              setReceipt(r);
            }}
          />
          <SectionLabel>{t("oversight.mobile.work.closeSheet.integritySection")}</SectionLabel>
          <ChoiceRows
            label={t("oversight.mobile.work.closeSheet.integritySection")}
            options={[
              { value: "none", label: t("oversight.mobile.work.closeSheet.offeredNone") },
              { value: "declared", label: t("oversight.mobile.work.closeSheet.offeredDeclared") },
            ]}
            selected={offered ? [offered] : []}
            onToggle={(v) => {
              setProblem(null);
              setOffered(v === "none" ? "none" : "declared");
            }}
          />
          {offered === "declared" ? (
            <WordsField
              multiline
              description={t("oversight.mobile.work.noNames")}
              label={t("oversight.mobile.work.closeSheet.declaration")}
              maxLength={DECLARATION_MAX}
              value={declaration}
              onChangeText={(v) => {
                setProblem(null);
                setDeclaration(v);
              }}
            />
          ) : null}
          {problem ? (
            <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
              {t(PROBLEM_WORD[problem])}
            </Text>
          ) : null}
          <Button
            accessibilityState={{ busy: saving }}
            isDisabled={saving || !work.canClose}
            size="lg"
            variant="primary"
            onPress={confirm}
          >
            <Button.Label>{t("oversight.mobile.work.close")}</Button.Label>
          </Button>
          <Text className="font-body text-xs text-muted">
            {t("oversight.mobile.work.keptFirst")}
          </Text>
        </>
      )}
    </ScrollView>
  );
}
