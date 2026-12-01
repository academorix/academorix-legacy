import type { VisitException, VisitExceptionDecision } from "@academorix/oversight-api";
import {
  useApproveVisitStart,
  useDecideVisitException,
  useDecideVisitPlace,
  useIntentKey,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { useDistanceWords } from "@/components/presence/place-line";
import { useWriteFail } from "@/components/settings/write-fail";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { REASON_MAX, REASON_MIN, reasonProblemOf } from "@/functions/presence.function";
import { decideWayOf, measureStage, reasonRequired } from "@/functions/visit-exceptions.function";

/*
 * Deciding an exception (spec 12.3), one sheet for the nine kinds. Which call decides it depends on the kind and is the
 * contract's (`lib/visit-exceptions.ts`): a place proposal is accepted or rejected (`decideVisitPlace`); a start is
 * approved with a reason, which gives the inspector a one-time code shown ONCE in the screen's secret dialog
 * (`approveVisitStart`, step-up `approval`; nobody approves their own start); a closure is confirmed or dismissed by a
 * licensing officer; an immediate measure is confirmed by a first person and then by a second, or lifted; the rest
 * are acknowledged. Whether the caller may decide is the server's answer on the row (`canDecide`), never worked out
 * here. A reason names no person.
 */

export function DecideExceptionSheet({
  exception,
  onClose,
  onSecret,
}: {
  exception: VisitException;
  onClose: () => void;
  /** The one-time code of an approved start, and when it ends: for the screen's secret dialog. */
  onSecret: (secret: { code: string; expiresAt: string }) => void;
}) {
  const { t, text, td, format } = useI18n();
  const { n } = useFmt();
  const words = useDistanceWords();
  const way = decideWayOf(exception.kind);
  const decidePlace = useDecideVisitPlace();
  const decideOther = useDecideVisitException();
  const approve = useApproveVisitStart();
  const intent = useIntentKey();
  const fail = useWriteFail("oversight.visitInbox.refused.");
  const stage = measureStage(exception);
  const [decision, setDecision] = useState<VisitExceptionDecision | "accept" | "reject" | null>(
    way.call === "exception" && way.decisions.length === 1 ? way.decisions[0]! : null,
  );
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<
    ReturnType<typeof reasonProblemOf> | "decision" | "reason_optional_long"
  >(null);
  const required = reasonRequired(exception.kind, decision);
  const pending = decidePlace.isPending || decideOther.isPending || approve.isPending;

  const failed = (error: unknown) => {
    const failure = fail(error, ["person", "fields"]);
    if (failure?.kind === "person") setProblem("person");
    else if (failure?.kind === "fields") setProblem(required ? "short" : "reason_optional_long");
  };
  const done = (message: string) => {
    intent.renew();
    notify.success(message);
    onClose();
  };

  const send = () => {
    // A reason is required for an approval, an accepted place, a dismissed closure and a lifted measure, and optional
    // elsewhere; typed, it is always checked.
    const typed = reason.trim() !== "";
    if (required || typed) {
      const found = reasonProblemOf(reason);
      if (found) return setProblem(found);
    }
    const body = typed ? { reason: reason.trim() } : {};
    if (way.call === "start") {
      approve.mutate(
        { exceptionId: exception.id, reason: reason.trim() },
        {
          intentKey: intent,
          onSuccess: (made) => {
            // The code goes to the dialog and nowhere else; the call's own state is dropped at once.
            onSecret({ code: made.code, expiresAt: made.expiresAt });
            approve.reset();
            intent.renew();
            onClose();
          },
          onError: failed,
        },
      );
      return;
    }
    if (decision === null) return setProblem("decision");
    if (way.call === "place") {
      const proposalId = exception.detail?.proposalId;
      if (!proposalId || (decision !== "accept" && decision !== "reject")) return;
      decidePlace.mutate(
        { proposalId, decision, ...body },
        {
          intentKey: intent,
          onSuccess: () => done(t(`oversight.visitInbox.done.place.${decision}`)),
          onError: failed,
        },
      );
      return;
    }
    decideOther.mutate(
      { exceptionId: exception.id, decision: decision as VisitExceptionDecision, ...body },
      {
        intentKey: intent,
        onSuccess: () =>
          done(
            td(
              `oversight.visitInbox.done.${exception.kind}.${decision}`,
              t(`oversight.visitInbox.decided.${decision}`),
            ),
          ),
        onError: failed,
      },
    );
  };

  const options =
    way.call === "start"
      ? []
      : way.decisions.map((id) => ({
          id,
          label: td(
            `oversight.visitInbox.decision.${exception.kind}.${id}`,
            t(`oversight.visitInbox.decided.${id}`),
          ),
          description: td(`oversight.visitInbox.decision.${exception.kind}.${id}.hint`, ""),
        }));

  const detail = exception.detail;
  return (
    <OverlaySheet
      dirty={reason !== "" || decision !== null}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={pending} size="sm" variant="primary" onPress={send}>
            {way.call === "start"
              ? t("oversight.visitInbox.start.approve")
              : t("oversight.visitInbox.decide")}
          </Button>
        </>
      }
      kicker={text(exception.academy.name)}
      title={t(`oversight.visitInbox.sheet.${exception.kind}`)}
      width="narrow"
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-sm">{td(`oversight.visitException.${exception.summary.key}`, "")}</p>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted">{t("oversight.visitInbox.col.inspector")}</dt>
            <dd>{text(exception.inspector.name)}</dd>
          </div>
          {detail?.distanceM !== undefined ? (
            <div>
              <dt className="text-xs text-muted">{t("oversight.visitInbox.detail.distance")}</dt>
              <dd>{words(detail.distanceM)}</dd>
            </div>
          ) : null}
          {detail?.attempts !== undefined ? (
            <div>
              <dt className="text-xs text-muted">{t("oversight.visitInbox.detail.attempts")}</dt>
              <dd>{n(detail.attempts)}</dd>
            </div>
          ) : null}
          {detail?.place ? (
            <div>
              <dt className="text-xs text-muted">{t("oversight.visitInbox.detail.place")}</dt>
              <dd dir="ltr">
                {t("oversight.visitInbox.detail.placeValue", {
                  lat: format.number(detail.place.at[1], { maximumFractionDigits: 5 }),
                  lng: format.number(detail.place.at[0], { maximumFractionDigits: 5 }),
                  accuracy: n(Math.round(detail.place.accuracyM)),
                })}
              </dd>
            </div>
          ) : null}
          {detail?.refusedByRole ? (
            <div>
              <dt className="text-xs text-muted">{t("oversight.visitInbox.detail.refusedBy")}</dt>
              <dd>{t(`oversight.presence.role.${detail.refusedByRole}`)}</dd>
            </div>
          ) : null}
        </dl>
        {way.call === "start" && detail?.reason ? (
          <Notice title={t("oversight.visitInbox.start.askedBecause")}>
            <span dir="auto">{detail.reason}</span>
          </Notice>
        ) : null}
        {stage === "second" ? (
          <Notice kind="warning" role="note" title={t("oversight.visitInbox.measure.second")} />
        ) : stage === "first" ? (
          <Notice kind="warning" role="note" title={t("oversight.visitInbox.measure.first")} />
        ) : null}
        {way.call === "place" && !exception.detail?.proposalId ? (
          <Notice kind="danger" role="alert" title={t("oversight.visitInbox.place.noProposal")} />
        ) : null}
        {way.call === "start" ? (
          <Notice kind="info" role="note" title={t("oversight.visitInbox.start.codeOnce")}>
            {t("oversight.visitInbox.start.codeOnceWhy")}
          </Notice>
        ) : (
          <>
            <ChoiceCards
              label={t("oversight.visitInbox.decision.label")}
              options={options}
              value={decision as string | null}
              onChange={(id) => {
                setDecision(id as VisitExceptionDecision);
                setProblem(null);
              }}
            />
            {problem === "decision" ? (
              <p className="text-sm text-danger" role="alert">
                {t("oversight.visitInbox.decision.needed")}
              </p>
            ) : null}
          </>
        )}
        <CountedText
          counter={t("oversight.presence.reason.counter", {
            count: n(reason.length),
            max: n(REASON_MAX),
          })}
          description={t("oversight.presence.reason.hint", { min: n(REASON_MIN) })}
          errorMessage={
            problem === "short"
              ? t("oversight.presence.reason.short", { min: n(REASON_MIN) })
              : problem === "long" || problem === "reason_optional_long"
                ? t("oversight.presence.reason.long", { max: n(REASON_MAX) })
                : problem === "person"
                  ? t("oversight.person.refused")
                  : undefined
          }
          isRequired={required}
          label={t("oversight.visitInbox.reason")}
          max={REASON_MAX}
          rows={3}
          value={reason}
          onChange={(v) => {
            setReason(v);
            setProblem(null);
          }}
        />
      </div>
    </OverlaySheet>
  );
}
