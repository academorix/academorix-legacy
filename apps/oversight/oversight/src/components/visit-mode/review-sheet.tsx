import type { VisitReview, VisitReviewDecision } from "@academorix/oversight-api";
import { reviewDecisionNeedsReason } from "@academorix/oversight-api/checklist";
import { holdsAPerson } from "@academorix/oversight-api/privacy";
import { useDecideVisitReview, useIntentKey } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import {
  decisionFields,
  REASON_MAX,
  REASON_MIN,
  REVIEW_DECISIONS,
  reasonProblem,
  type ReasonProblem,
} from "@/functions/visit-reviews.function";
import { writeFailureOf } from "@/functions/write-failure.function";

/*
 * Deciding a closed visit's review (wave 7): accepted, needs a follow-up, or escalated. A decision other than
 * "accepted" says why, in words that never name a person (the shared person check on this side, and the server's
 * refusal behind it). One key for the decision, so a press repeated before the sheet closes is one decision.
 */

export function ReviewSheet({ review, onClose }: { review: VisitReview; onClose: () => void }) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const decide = useDecideVisitReview();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(decide.error);
  const intent = useIntentKey();
  const [decision, setDecision] = useState<VisitReviewDecision | null>(null);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<ReasonProblem | null>(null);
  const [missing, setMissing] = useState(false);
  const [dirty, setDirty] = useState(false);

  const save = () => {
    setMissing(decision === null);
    if (decision === null) return;
    const found = reasonProblem(decision, reason, holdsAPerson, review.flags);
    setProblem(found);
    if (found || decide.isPending) return;
    decide.mutate(
      { reviewId: review.id, ...decisionFields(decision, reason) },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.visitReviews.saved"));
          onClose();
        },
        onError: (error) => {
          // The shared failure host says what went wrong; a reason that names a person is marked here.
          if (writeFailureOf(error)?.kind === "person") setProblem("person");
        },
      },
    );
  };

  const reasonError =
    problem === "short"
      ? t("oversight.visitReviews.error.short", { min: n(REASON_MIN) })
      : problem === "long"
        ? t("oversight.visitReviews.error.long", { max: n(REASON_MAX) })
        : problem === "person"
          ? t("oversight.person.refused")
          : undefined;

  const footer = (
    <>
      <Button isDisabled={decide.isPending} size="sm" variant="secondary" onPress={onClose}>
        {t("oversight.visitReviews.cancel")}
      </Button>
      <Button
        isDisabled={wait.waiting}
        isPending={decide.isPending}
        size="sm"
        variant="primary"
        onPress={save}
      >
        {t("oversight.visitReviews.save")}
      </Button>
    </>
  );

  return (
    <OverlaySheet
      dirty={dirty}
      footer={footer}
      kicker={text(review.academy.name)}
      title={t("oversight.visitReviews.sheet.title", { date: date(review.closedAt.slice(0, 10)) })}
      onClose={onClose}
    >
      <div className="space-y-4">
        <RateLimitNotice error={decide.error} />
        <ChoiceCards<VisitReviewDecision>
          columns={1}
          label={t("oversight.visitReviews.sheet.decision")}
          options={REVIEW_DECISIONS.map((d) => ({
            id: d,
            label: t(`oversight.visitReviews.decision.${d}`),
          }))}
          value={decision}
          onChange={(d) => {
            setDecision(d);
            setMissing(false);
            setDirty(true);
          }}
        />
        {missing ? (
          <p className="text-sm text-danger" role="alert">
            {t("oversight.visitReviews.error.decision")}
          </p>
        ) : null}
        <CountedText
          counter={t("oversight.visitReviews.reason.counter", {
            count: n(reason.length),
            max: n(REASON_MAX),
          })}
          description={t("oversight.visitReviews.reason.hint", { min: n(REASON_MIN) })}
          errorMessage={reasonError}
          isRequired={decision !== null && reviewDecisionNeedsReason(decision, review.flags)}
          label={t("oversight.visitReviews.reason.label")}
          max={REASON_MAX}
          rows={4}
          value={reason}
          onChange={(value) => {
            setReason(value);
            setProblem(null);
            setDirty(true);
          }}
        />
      </div>
    </OverlaySheet>
  );
}
