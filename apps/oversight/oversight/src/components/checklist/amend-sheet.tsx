import type { ItemAnswer, VisitChecklist, VisitAmendment } from "@academorix/oversight-api";
import { useAmendVisit, useIntentKey } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { AnswerControl } from "@/components/checklist/answer-control";
import { useAnswerSummary } from "@/components/checklist/answer-summary";
import { AnswerHistory } from "@/components/checklist/answer-history";
import { AnswerChip } from "@/components/checklist/chips";
import type { TypedView } from "@/components/checklist/use-typed";
import { useChecklistWords } from "@/components/checklist/use-words";
import { CountedText } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import type { LedgerEntry } from "@/functions/answer-ledger.function";
import {
  amendReasonProblem,
  AMEND_REASON_MAX,
  AMEND_REASON_MIN,
  checkDraft,
  draftOf,
  FAMILY_OF,
  type Draft,
  type Problem,
} from "@/functions/checklist-draft.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useRecordAmendment } from "@/components/inspector-outbox/inspector-outbox";
import { notify } from "@/components/notify/notify";
import { isStepUpFailure, writeFailureOf } from "@/functions/write-failure.function";

/**
 * Amending an answer after the visit is closed (`amendVisit`): nothing is edited after the close, a correction
 * is a new answer with its reason (10 to 500 characters, never a person) and its author, and the old answer stays
 * in the item's history. It asks for the step-up (a second factor) like every approval-level write, and it needs
 * the connection: an amendment is never queued on the phone. Pictures are not amended here.
 */
export function AmendSheet({
  checklist,
  typed,
  itemKey,
  onClose,
}: {
  checklist: VisitChecklist;
  typed: TypedView;
  itemKey: string;
  onClose: () => void;
}) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  const summary = useAnswerSummary();
  const amend = useAmendVisit();
  const wait = useRetryAfter(amend.error);
  const record = useRecordAmendment();
  const intent = useIntentKey();
  const state = typed.byKey.get(itemKey);
  const [draft, setDraft] = useState<Draft>(() => draftOf(state?.standing?.value, undefined));
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [reasonProblem, setReasonProblem] = useState<ReturnType<typeof amendReasonProblem>>(null);
  const [refusal, setRefusal] = useState<"stale" | "other" | null>(null);

  if (!state) return null;
  const { item } = state;
  const family = FAMILY_OF[item.type];
  const pictures = family === "files";

  const submit = () => {
    setRefusal(null);
    const check = checkDraft(item, draft, {
      today: checklist.inspection.date,
      filesOnItem: state.files,
    });
    if (!check.ok) {
      setProblem(check.problem);
      return;
    }
    const found = amendReasonProblem(reason);
    setReasonProblem(found);
    if (found) return;
    setProblem(null);
    const newValue: ItemAnswer = check.value;
    amend.mutate(
      { inspectionId: checklist.inspection.id, itemKey, newValue, reason: reason.trim() },
      {
        intentKey: intent,
        onSuccess: (a: VisitAmendment) => {
          intent.renew();
          const seq = Math.max(0, ...state.history.map((h) => h.seq)) + 1;
          const entry: LedgerEntry = {
            key: a.id,
            itemKey,
            kind: "amendment",
            seq,
            at: a.at,
            value: newValue,
            outcome: a.to,
            files: 0,
            by: { id: a.by.id, name: a.by.name },
            reason: a.reason,
          };
          void record?.(checklist.inspection.id, entry);
          notify.success(t("oversight.checklist.amend.done"));
          onClose();
        },
        onError: (error) => {
          const failure = writeFailureOf(error);
          // The step-up sheet asks by itself: the person presses again after the code. Nothing was changed.
          if (failure === null || isStepUpFailure(failure)) return;
          setRefusal(failure.kind === "stale" ? "stale" : "other");
        },
      },
    );
  };

  const footer = (
    <>
      <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
      {pictures ? null : (
        <Button
          isDisabled={wait.waiting}
          isPending={amend.isPending}
          size="sm"
          variant="primary"
          onPress={submit}
        >
          {t("oversight.checklist.amend.submit")}
        </Button>
      )}
    </>
  );

  return (
    <OverlaySheet
      dirty={reason !== ""}
      footer={footer}
      kicker={text(checklist.inspection.academy.name)}
      title={t("oversight.checklist.amend.title")}
      width="standard"
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("oversight.checklist.amend.body")}</p>
        <RateLimitNotice error={amend.error} />
        {refusal ? (
          <Notice
            kind="danger"
            role="alert"
            title={t(
              refusal === "stale"
                ? "oversight.checklist.amend.stale"
                : "oversight.checklist.amend.failed",
            )}
          />
        ) : null}
        <div className="space-y-1.5">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {words.itemName(item)}
            <AnswerChip answer={state.outcome} />
          </p>
          {state.standing ? (
            <p className="text-sm text-muted">
              {t("oversight.checklist.amend.current", {
                answer: summary(item, state.standing.value),
              })}
            </p>
          ) : null}
        </div>

        {pictures ? (
          <Notice kind="info" role="note" title={t("oversight.checklist.amend.noPictures")} />
        ) : (
          <AnswerControl
            commit={(change) => setDraft((d) => ({ ...d, ...change }))}
            compact={false}
            disabled={amend.isPending}
            draft={draft}
            fact={typed.facts.get(itemKey)}
            inspectionId={checklist.inspection.id}
            item={item}
            problem={problem}
            onChange={(change) => {
              setDraft((d) => ({ ...d, ...change }));
              setProblem(null);
            }}
          />
        )}

        <CountedText
          counter={t("oversight.checklist.amend.reasonCounter", {
            count: n(reason.length),
            max: n(AMEND_REASON_MAX),
          })}
          description={t("oversight.checklist.amend.reasonHint", { min: n(AMEND_REASON_MIN) })}
          errorMessage={
            reasonProblem === "short"
              ? t("oversight.checklist.amend.error.short", { min: n(AMEND_REASON_MIN) })
              : reasonProblem === "long"
                ? t("oversight.checklist.problem.text_long")
                : reasonProblem === "person"
                  ? t("oversight.person.refused")
                  : undefined
          }
          label={t("oversight.checklist.amend.reason")}
          max={AMEND_REASON_MAX}
          rows={3}
          value={reason}
          onChange={(value) => {
            setReason(value);
            setReasonProblem(null);
          }}
        />

        <AnswerHistory history={state.history} item={item} />
      </div>
    </OverlaySheet>
  );
}
