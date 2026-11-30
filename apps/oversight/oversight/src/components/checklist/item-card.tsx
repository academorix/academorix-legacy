import type { OnFileFact, VisitChecklist } from "@academorix/oversight-api";
import { useIntentKey } from "@academorix/oversight-api/react";
import {
  Camera,
  CircleInfo,
  CloudSlash,
  FileText,
  Pencil,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

import { AnswerControl } from "@/components/checklist/answer-control";
import { useAnswerSummary } from "@/components/checklist/answer-summary";
import { AnswerHistory } from "@/components/checklist/answer-history";
import { AnswerChip, SeverityChip } from "@/components/checklist/chips";
import { EvidenceRule } from "@/components/checklist/evidence-rule";
import { useChecklistWords } from "@/components/checklist/use-words";
import { CountedText } from "@/components/fields/fields";
import { StatusChip } from "@/components/kit-console/status-chip";
import {
  alwaysOpen,
  checkDraft,
  draftOf,
  emptyDraft,
  filesOf,
  needsSave,
  NOTE_MAX,
  storableValue,
  type Draft,
  type Problem,
} from "@/functions/checklist-draft.function";
import { evidenceStatus, type ItemState } from "@/functions/checklist-items.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useVisitWrites } from "@/components/inspector-outbox/inspector-outbox";
import { notify } from "@/components/notify/notify";

/**
 * One item of the pack, answered by its type: the item's words and guidance, what a "not met" gives (the pack's
 * severity and reply time), what must be attached, then the control of its family, the answer that stands with
 * its history, and the item's actions (a picture as evidence, a finding). An answer is written on this device
 * first and sent in order (the outbox), so it shows at once and says "On this device, not sent yet" until the
 * server has it. Who may answer is the server's (`canAnswer`).
 */
export function ChecklistItemCard({
  checklist,
  packVersionId,
  state,
  fact,
  canAnswer,
  compact = false,
  onRecordFinding,
  onAddEvidence,
  onAmend,
}: {
  checklist: VisitChecklist;
  packVersionId: string;
  state: ItemState;
  fact: OnFileFact | undefined;
  canAnswer: boolean;
  compact?: boolean;
  onRecordFinding: (itemKey: string) => void;
  onAddEvidence: (itemKey: string) => void;
  /** The visit is closed and the caller may correct it: the item offers an amendment with a reason. */
  onAmend?: (itemKey: string) => void;
}) {
  const { t } = useI18n();
  const { date } = useFmt();
  const words = useChecklistWords();
  const summary = useAnswerSummary();
  const writes = useVisitWrites();
  const { item } = state;
  const name = words.itemName(item);
  const guidance = words.guidance(item);
  const standing = state.standing;
  // One key per save: a press repeated before the save settles is the same answer, never two.
  const intent = useIntentKey();
  const [editing, setEditing] = useState(false);
  const [noting, setNoting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [draft, setDraft] = useState<Draft>(() => draftOf(standing?.value, standing?.note));

  // What stands changed under the card (another save, the ledger read): the draft follows while not editing.
  const standingKey = standing?.key;
  useEffect(() => {
    if (!editing) setDraft(draftOf(standing?.value, standing?.note));
    // The draft follows the answer that stands, not every render of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standingKey, editing]);

  const open = canAnswer && (!state.answered || editing || alwaysOpen(item.type));
  const evidence = evidenceStatus(item, state.outcome, state.files);
  const canPhoto =
    canAnswer && state.answered && evidence.room && item.evidence.types.includes("photo");

  const patch = (change: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...change }));
    setProblem(null);
  };

  const save = (change: Partial<Draft> = {}) => {
    if (!writes || saving) return;
    const next = { ...draft, ...change };
    setDraft(next);
    const check = checkDraft(item, next, {
      today: checklist.inspection.date,
      filesOnItem: state.files,
    });
    if (!check.ok) {
      setProblem(check.problem);
      return;
    }
    setProblem(null);
    const note = next.note.trim();
    const value = storableValue(check.value);
    // Choosing what already stands is not an answer.
    if (
      standing &&
      JSON.stringify(standing.value) === JSON.stringify(value) &&
      (standing.note ?? "") === note &&
      item.type !== "photo"
    ) {
      setEditing(false);
      return;
    }
    setSaving(true);
    writes
      .answerTyped(checklist, item, {
        packVersionId,
        value: check.value,
        outcome: check.outcome,
        ...(note ? { note } : {}),
        photos: filesOf(item, next),
        key: intent.key,
      })
      .then(
        () => {
          intent.renew();
          setEditing(false);
          setNoting(false);
          // The pictures are on their way in the outbox: the form starts clean.
          if (item.type === "photo") setDraft({ ...emptyDraft(), note });
        },
        () => notify.error(t("oversight.field.answer.failed")),
      )
      .finally(() => setSaving(false));
  };

  const cancel = () => {
    setDraft(draftOf(standing?.value, standing?.note));
    setProblem(null);
    setEditing(false);
    setNoting(false);
  };

  return (
    <li
      className="space-y-2.5 py-3.5 first:pt-0 last:pb-0"
      id={`item-${item.key}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && editing) {
          e.stopPropagation();
          cancel();
        }
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold">{name}</p>
          {guidance ? <p className="text-xs text-muted">{guidance}</p> : null}
          {item.recheckOf ? (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <SeverityChip severity={item.recheckOf.severity} />
              {t("oversight.checklist.recheck.raised", { date: date(item.recheckOf.raisedOn) })}
            </p>
          ) : null}
          <p className="text-xs text-muted">{words.ifNotMet(item)}</p>
          <EvidenceRule files={state.files} item={item} outcome={state.outcome} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {item.onFile ? (
            <StatusChip icon={FileText} label={t("oversight.field.fromRecords")} tone="default" />
          ) : null}
          {state.findingId ? (
            <StatusChip
              icon={TriangleExclamation}
              label={t("oversight.drawer.inspection.findings")}
              tone="warning"
            />
          ) : null}
          {state.pending ? (
            <StatusChip
              icon={CloudSlash}
              label={t("oversight.field.answer.pending")}
              tone="default"
            />
          ) : null}
          {state.answered ? (
            state.outcome ? (
              <AnswerChip answer={state.outcome} />
            ) : (
              <StatusChip
                icon={CircleInfo}
                label={t("oversight.checklist.answered")}
                tone="success"
              />
            )
          ) : canAnswer ? null : (
            <AnswerChip answer={null} />
          )}
        </div>
      </div>

      {state.answered && !open && standing ? (
        <p className="text-sm">{summary(item, standing.value)}</p>
      ) : null}
      {state.answered && !standing && state.legacy?.note ? (
        <p className="text-sm">{state.legacy.note}</p>
      ) : null}

      {open ? (
        <div className="space-y-3">
          <AnswerControl
            commit={save}
            compact={compact}
            disabled={saving || writes === null}
            draft={draft}
            fact={fact}
            inspectionId={checklist.inspection.id}
            item={item}
            problem={problem}
            onChange={patch}
          />
          {noting ? <NoteField draft={draft} patch={patch} problem={problem} /> : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!noting ? (
              <Button
                className="me-auto"
                isDisabled={saving}
                size="sm"
                variant="ghost"
                onPress={() => setNoting(true)}
              >
                <Pencil aria-hidden className="size-4" />
                {t("oversight.field.note.add")}
              </Button>
            ) : null}
            {editing ? (
              <Button isDisabled={saving} size="sm" variant="secondary" onPress={cancel}>
                {t("oversight.overlay.cancel")}
              </Button>
            ) : null}
            {needsSave(item.type, draft) || noting ? (
              <Button
                isDisabled={writes === null}
                isPending={saving}
                size="sm"
                variant="secondary"
                onPress={() => save()}
              >
                {t("oversight.checklist.save")}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {canAnswer && state.answered && !open ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onPress={() => setEditing(true)}>
            <Pencil aria-hidden className="size-4" />
            {t("oversight.checklist.change")}
          </Button>
          {canPhoto ? (
            <Button size="sm" variant="ghost" onPress={() => onAddEvidence(item.key)}>
              <Camera aria-hidden className="size-4" />
              {t("oversight.checklist.evidence.add")}
            </Button>
          ) : null}
          {state.outcome === "not_met" && !state.findingId ? (
            <Button
              aria-label={t("oversight.field.finding.recordFor", { item: name })}
              size="sm"
              variant="ghost"
              onPress={() => onRecordFinding(item.key)}
            >
              <TriangleExclamation aria-hidden className="size-4" />
              {t("oversight.field.finding.record")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {canAnswer && state.answered && open && alwaysOpen(item.type) ? (
        <div className="flex flex-wrap gap-2">
          {canPhoto ? (
            <Button size="sm" variant="ghost" onPress={() => onAddEvidence(item.key)}>
              <Camera aria-hidden className="size-4" />
              {t("oversight.checklist.evidence.add")}
            </Button>
          ) : null}
          {state.outcome === "not_met" && !state.findingId ? (
            <Button
              aria-label={t("oversight.field.finding.recordFor", { item: name })}
              size="sm"
              variant="ghost"
              onPress={() => onRecordFinding(item.key)}
            >
              <TriangleExclamation aria-hidden className="size-4" />
              {t("oversight.field.finding.record")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {onAmend && state.answered ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onPress={() => onAmend(item.key)}>
            <Pencil aria-hidden className="size-4" />
            {t("oversight.checklist.amend.action")}
          </Button>
        </div>
      ) : null}

      <AnswerHistory history={state.history} item={item} />
    </li>
  );
}

/** The inspector's own note on an answer: optional, never a person. */
function NoteField({
  draft,
  patch,
  problem,
}: {
  draft: Draft;
  patch: (change: Partial<Draft>) => void;
  problem: Problem | null;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  return (
    <CountedText
      counter={t("oversight.field.note.counter", { count: n(draft.note.length), max: n(NOTE_MAX) })}
      description={t("oversight.field.note.hint")}
      errorMessage={problem?.field === "note" ? words.problem(problem) : undefined}
      isRequired={false}
      label={t("oversight.checklist.note.label")}
      max={NOTE_MAX}
      rows={3}
      value={draft.note}
      onChange={(note) => patch({ note })}
    />
  );
}
