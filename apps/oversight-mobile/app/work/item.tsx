import type { ChecklistAnswer, ItemAnswer, VisitPackItem } from "@academorix/oversight-api";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, useToast } from "heroui-native";
import { ClipboardList } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { Loading } from "@/components/screen";
import {
  ChoiceRows,
  OUTCOME_WORD,
  PROBLEM_WORD,
  SECTION_WORD,
  SEVERITY_WORD,
  SheetTitle,
  WordsField,
  useItemLabel,
  type ChoiceOption,
} from "@/components/work";
import { useI18n } from "@/lib/i18n";
import { ANSWER_NOTE_MAX, REASON_MAX, planAnswer, type ActionProblem } from "@/lib/inspect/actions";
import { useVisitWork } from "@/lib/inspect/use-visit-work";
import { answersOnPhone, type ItemWork } from "@/lib/inspect/work";

/*
 * Answering one item of the checklist (M2, ACA-1329), as a sheet: the control of the item's type, an
 * optional note, and the reason the pack asks for. The answer is checked on the phone by the
 * contract's own rules, kept, and sent when there is a connection; an answer of "not met" goes on to
 * its finding.
 */

const OUTCOMES: readonly ChecklistAnswer[] = ["met", "not_met", "not_seen", "not_applicable"];

interface Draft {
  outcome: ChecklistAnswer | null;
  reason: string;
  yes: "yes" | "no" | null;
  optionIds: string[];
  n: string;
  words: string;
  onFile: "confirmed" | "disputed" | null;
  note: string;
}

function draftOf(w: ItemWork): Draft {
  const d: Draft = {
    outcome: null,
    reason: "",
    yes: null,
    optionIds: [],
    n: "",
    words: "",
    onFile: null,
    note: w.answer?.note ?? "",
  };
  const v = w.answer?.value;
  if (!v) return d;
  switch (v.kind) {
    case "outcome":
      return { ...d, outcome: v.answer, reason: v.reason ?? "" };
    case "yes_no":
      return { ...d, yes: v.yes ? "yes" : "no" };
    case "choice":
      return { ...d, optionIds: [v.optionId] };
    case "multi_choice":
      return { ...d, optionIds: [...v.optionIds] };
    case "number":
    case "count":
      return { ...d, n: String(v.n) };
    case "text":
    case "note":
      return { ...d, words: v.text };
    case "date":
      return { ...d, words: v.date };
    case "scan":
      return { ...d, words: v.code };
    case "on_file":
      return { ...d, onFile: v.state, reason: v.reason ?? "" };
    default:
      return d;
  }
}

const numberOf = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** The answer the draft makes for the item's type, or `null` while it is not chosen. */
function valueOf(item: VisitPackItem, d: Draft): ItemAnswer | null {
  switch (item.type) {
    case "outcome":
      return d.outcome
        ? {
            kind: "outcome",
            answer: d.outcome,
            ...(d.reason.trim() ? { reason: d.reason.trim() } : {}),
          }
        : null;
    case "yes_no":
      return d.yes ? { kind: "yes_no", yes: d.yes === "yes" } : null;
    case "choice":
      return d.optionIds[0] ? { kind: "choice", optionId: d.optionIds[0] } : null;
    case "multi_choice":
      return d.optionIds.length ? { kind: "multi_choice", optionIds: d.optionIds } : null;
    case "number": {
      const n = numberOf(d.n);
      return n === null ? null : { kind: "number", n, unit: item.range?.unit ?? "" };
    }
    case "count": {
      const n = numberOf(d.n);
      return n === null ? null : { kind: "count", n };
    }
    case "text":
      return { kind: "text", text: d.words };
    case "note":
      return { kind: "note", text: d.words };
    case "date":
      return d.words.trim() ? { kind: "date", date: d.words.trim() } : null;
    case "scan":
      return d.words.trim() ? { kind: "scan", code: d.words.trim() } : null;
    case "on_file":
      return d.onFile
        ? {
            kind: "on_file",
            state: d.onFile,
            ...(d.reason.trim() ? { reason: d.reason.trim() } : {}),
          }
        : null;
    default:
      return null;
  }
}

function ItemForm({ id, w, vw }: { id: string; w: ItemWork; vw: ReturnType<typeof useVisitWork> }) {
  const { t, text, format } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const label = useItemLabel();
  const { work, act, today, capturedAt } = vw;
  const [d, setD] = useState<Draft>(() => draftOf(w));
  const [problem, setProblem] = useState<{ problem: ActionProblem; field?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const item = w.item;
  const set = (patch: Partial<Draft>) => {
    setProblem(null);
    setD((prev) => ({ ...prev, ...patch }));
  };
  const errorAt = (field: string) =>
    problem && problem.field === field ? t(PROBLEM_WORD[problem.problem]) : null;

  const save = async () => {
    if (!work) return;
    const value = valueOf(item, d);
    if (!value) {
      setProblem({ problem: "answer_invalid", field: "value" });
      return;
    }
    const check = planAnswer(
      work,
      { itemKey: item.key, value, ...(d.note.trim() ? { note: d.note } : {}) },
      { today, capturedAt: capturedAt() },
    );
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
    const kept = await act(check);
    setSaving(false);
    if (!kept) {
      toast.show({ variant: "danger", label: t("oversight.mobile.work.keepFailed") });
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const outcome = check.planned.journal.body.outcome;
    if (outcome === "not_met")
      router.replace({ pathname: "/work/finding", params: { id, key: item.key } });
    else router.back();
  };

  const yesNo: ChoiceOption<"yes" | "no">[] = [
    { value: "yes", label: t("oversight.mobile.work.yes") },
    { value: "no", label: t("oversight.mobile.work.no") },
  ];
  const options: ChoiceOption<string>[] = (item.options ?? []).map((o) => ({
    value: o.id,
    label: text(o.label),
  }));
  const needsReason = d.outcome === "not_seen" || d.outcome === "not_applicable";

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <SheetTitle subtitle={t(SECTION_WORD[item.section])} title={label(item)} />
      {item.guidance ? (
        <Text className="font-body text-sm text-muted">{text(item.guidance)}</Text>
      ) : null}
      <View accessible className="gap-1 rounded-xl bg-surface p-4">
        <Text className="font-body text-sm text-foreground">
          {t("oversight.mobile.work.item.severity", { severity: t(SEVERITY_WORD[item.severity]) })}
        </Text>
        {w.onFile ? (
          <Text className="font-body text-sm text-muted">
            {t("oversight.mobile.work.item.onFile", { date: format.date(w.onFile.checkedOn) })}
          </Text>
        ) : null}
        {item.evidence.when !== "never" ? (
          <Text className="font-body text-sm text-muted">
            {item.evidence.when === "always"
              ? t("oversight.mobile.work.item.evidenceAlways")
              : t("oversight.mobile.work.item.evidenceNotMet")}
          </Text>
        ) : null}
      </View>

      {!answersOnPhone(item) ? (
        <Text className="font-body text-sm text-foreground">
          {t("oversight.mobile.work.problem.notOnPhone")}
        </Text>
      ) : (
        <>
          {item.type === "outcome" ? (
            <ChoiceRows
              label={t("oversight.mobile.work.item.answer")}
              options={OUTCOMES.map((o) => ({ value: o, label: t(OUTCOME_WORD[o]) }))}
              selected={d.outcome ? [d.outcome] : []}
              onToggle={(o) => set({ outcome: o })}
            />
          ) : null}
          {item.type === "yes_no" ? (
            <ChoiceRows
              label={t("oversight.mobile.work.item.answer")}
              options={yesNo}
              selected={d.yes ? [d.yes] : []}
              onToggle={(v) => set({ yes: v })}
            />
          ) : null}
          {item.type === "choice" || item.type === "multi_choice" ? (
            <ChoiceRows
              label={t("oversight.mobile.work.item.answer")}
              multiple={item.type === "multi_choice"}
              options={options}
              selected={d.optionIds}
              onToggle={(v) =>
                set({
                  optionIds:
                    item.type === "choice"
                      ? [v]
                      : d.optionIds.includes(v)
                        ? d.optionIds.filter((x) => x !== v)
                        : [...d.optionIds, v],
                })
              }
            />
          ) : null}
          {item.type === "number" || item.type === "count" ? (
            <WordsField
              description={
                item.range?.unit
                  ? t("oversight.mobile.work.item.unit", { unit: item.range.unit })
                  : undefined
              }
              error={errorAt("value")}
              keyboardType={item.type === "count" ? "number-pad" : "decimal-pad"}
              label={t("oversight.mobile.work.item.number")}
              value={d.n}
              onChangeText={(n) => set({ n })}
            />
          ) : null}
          {item.type === "text" || item.type === "note" ? (
            <WordsField
              multiline
              description={t("oversight.mobile.work.noNames")}
              error={errorAt("value")}
              label={t("oversight.mobile.work.item.words")}
              maxLength={ANSWER_NOTE_MAX}
              value={d.words}
              onChangeText={(words) => set({ words })}
            />
          ) : null}
          {item.type === "date" ? (
            <WordsField
              description={t("oversight.mobile.work.item.dateFormat")}
              error={errorAt("value")}
              keyboardType="numbers-and-punctuation"
              label={t("oversight.mobile.work.item.date")}
              placeholder="2026-11-14"
              value={d.words}
              onChangeText={(words) => set({ words })}
            />
          ) : null}
          {item.type === "scan" ? (
            <WordsField
              error={errorAt("value")}
              label={t("oversight.mobile.work.item.code")}
              value={d.words}
              onChangeText={(words) => set({ words })}
            />
          ) : null}
          {item.type === "on_file" ? (
            <ChoiceRows
              label={t("oversight.mobile.work.item.answer")}
              options={[
                { value: "confirmed", label: t("oversight.mobile.work.item.onFileConfirmed") },
                { value: "disputed", label: t("oversight.mobile.work.item.onFileDisputed") },
              ]}
              selected={d.onFile ? [d.onFile] : []}
              onToggle={(v) => set({ onFile: v === "confirmed" ? "confirmed" : "disputed" })}
            />
          ) : null}
          {needsReason || d.onFile === "disputed" ? (
            <WordsField
              multiline
              description={t("oversight.mobile.work.noNames")}
              error={errorAt("reason")}
              label={t("oversight.mobile.work.item.reason")}
              maxLength={REASON_MAX}
              value={d.reason}
              onChangeText={(reason) => set({ reason })}
            />
          ) : null}
          {problem?.field === "value" &&
          item.type !== "number" &&
          item.type !== "count" &&
          item.type !== "text" &&
          item.type !== "note" &&
          item.type !== "date" &&
          item.type !== "scan" ? (
            <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
              {t(PROBLEM_WORD[problem.problem])}
            </Text>
          ) : null}
          {item.type !== "text" && item.type !== "note" ? (
            <WordsField
              multiline
              description={t("oversight.mobile.work.noNames")}
              error={errorAt("note")}
              label={t("oversight.mobile.work.item.note")}
              maxLength={ANSWER_NOTE_MAX}
              value={d.note}
              onChangeText={(note) => set({ note })}
            />
          ) : null}
          <Button
            accessibilityState={{ busy: saving }}
            isDisabled={saving}
            size="lg"
            variant="primary"
            onPress={() => void save()}
          >
            <Button.Label>{t("oversight.mobile.work.item.save")}</Button.Label>
          </Button>
          <Text className="font-body text-xs text-muted">
            {t("oversight.mobile.work.keptFirst")}
          </Text>
        </>
      )}
    </ScrollView>
  );
}

export default function ItemSheet() {
  const { t } = useI18n();
  const { id, key } = useLocalSearchParams<{ id: string; key: string }>();
  const vw = useVisitWork(id);
  const { work } = vw;
  if (!work) return <Loading label={t("oversight.mobile.loading")} />;
  const w = work.items.find((x) => x.item.key === key);
  if (!w || !work.started || work.closed)
    return (
      <EmptyState
        body={
          !w
            ? t("oversight.mobile.work.goneBody")
            : work.closed
              ? t("oversight.mobile.work.closed")
              : t("oversight.mobile.work.arriveFirst")
        }
        icon={ClipboardList}
        title={!w ? t("oversight.mobile.work.goneTitle") : t("oversight.mobile.work.title")}
      />
    );
  return <ItemForm id={id} vw={vw} w={w} />;
}
