import type { FindingSeverity } from "@academorix/oversight-api";
import { severityRaises } from "@academorix/oversight-api/checklist";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, useToast } from "heroui-native";
import { Flag } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { Loading } from "@/components/screen";
import {
  ChoiceRows,
  PROBLEM_WORD,
  SEVERITY_WORD,
  SheetTitle,
  WordsField,
  useItemLabel,
} from "@/components/work";
import { useI18n } from "@/lib/i18n";
import { FINDING_MAX, planFinding, type ActionProblem } from "@/lib/inspect/actions";
import { useVisitWork } from "@/lib/inspect/use-visit-work";
import type { ItemWork } from "@/lib/inspect/work";

/*
 * The finding of an item answered "not met" (M2, ACA-1329): what the inspector saw, the pack's
 * severity (which they may only raise), and whether it was fixed while they were there and the
 * academy's person was told. Kept on the phone and sent after the answer, in order.
 */

const SEVERITIES: readonly FindingSeverity[] = ["minor", "major", "critical"];
type Flags = "fixed" | "told";

function FindingForm({ w, vw }: { w: ItemWork; vw: ReturnType<typeof useVisitWork> }) {
  const { t } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const label = useItemLabel();
  const item = w.item;
  const [what, setWhat] = useState(w.finding?.what ?? "");
  const [severity, setSeverity] = useState<FindingSeverity>(w.finding?.severity ?? item.severity);
  const [flags, setFlags] = useState<Flags[]>(() => [
    ...(w.finding?.fixedWhileThere ? (["fixed"] as const) : []),
    ...(w.finding?.academyTold ? (["told"] as const) : []),
  ]);
  const [problem, setProblem] = useState<{ problem: ActionProblem; field?: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!vw.work) return;
    const check = planFinding(vw.work, {
      itemKey: item.key,
      what,
      severity,
      fixedWhileThere: flags.includes("fixed"),
      academyTold: flags.includes("told"),
    });
    if (!check.ok) {
      setProblem(
        check.field === undefined
          ? { problem: check.problem }
          : { problem: check.problem, field: check.field },
      );
      if (!check.field) toast.show({ variant: "warning", label: t(PROBLEM_WORD[check.problem]) });
      return;
    }
    setSaving(true);
    const kept = await vw.act(check);
    setSaving(false);
    if (!kept) {
      toast.show({ variant: "danger", label: t("oversight.mobile.work.keepFailed") });
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  const errorAt = (field: string) =>
    problem && problem.field === field ? t(PROBLEM_WORD[problem.problem]) : null;

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <SheetTitle subtitle={label(item)} title={t("oversight.mobile.work.finding.title")} />
      <WordsField
        multiline
        description={t("oversight.mobile.work.noNames")}
        error={errorAt("what")}
        label={t("oversight.mobile.work.finding.what")}
        maxLength={FINDING_MAX}
        value={what}
        onChangeText={(v) => {
          setProblem(null);
          setWhat(v);
        }}
      />
      <ChoiceRows
        label={t("oversight.mobile.work.finding.severity")}
        options={SEVERITIES.filter((s) => severityRaises(item.severity, s)).map((s) => ({
          value: s,
          label: t(SEVERITY_WORD[s]),
          ...(s === item.severity
            ? { description: t("oversight.mobile.work.finding.packSeverity") }
            : {}),
        }))}
        selected={[severity]}
        onToggle={(s) => {
          setProblem(null);
          setSeverity(s);
        }}
      />
      <Text className="font-body text-xs text-muted">
        {t("oversight.mobile.work.finding.raiseOnly")}
      </Text>
      <ChoiceRows
        multiple
        label={t("oversight.mobile.work.finding.flags")}
        options={[
          { value: "fixed", label: t("oversight.mobile.work.finding.fixed") },
          { value: "told", label: t("oversight.mobile.work.finding.told") },
        ]}
        selected={flags}
        onToggle={(f) =>
          setFlags((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]))
        }
      />
      <Button
        accessibilityState={{ busy: saving }}
        isDisabled={saving}
        size="lg"
        variant="primary"
        onPress={() => void save()}
      >
        <Button.Label>{t("oversight.mobile.work.finding.save")}</Button.Label>
      </Button>
      <Text className="font-body text-xs text-muted">{t("oversight.mobile.work.keptFirst")}</Text>
    </ScrollView>
  );
}

export default function FindingSheet() {
  const { t } = useI18n();
  const { id, key } = useLocalSearchParams<{ id: string; key: string }>();
  const vw = useVisitWork(id);
  const { work } = vw;
  if (!work) return <Loading label={t("oversight.mobile.loading")} />;
  const w = work.items.find((x) => x.item.key === key);
  if (!w || w.answer?.outcome !== "not_met" || work.closed)
    return (
      <EmptyState
        body={t("oversight.mobile.work.problem.notMetOnly")}
        icon={Flag}
        title={t("oversight.mobile.work.finding.title")}
      />
    );
  return <FindingForm vw={vw} w={w} />;
}
