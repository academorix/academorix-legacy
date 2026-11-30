import type { ApprovalStep, OversightSession, PendingAction } from "@academorix/oversight-api";
import {
  useApproval,
  useDecideApproval,
  useIntentKey,
  useWithdrawApproval,
} from "@academorix/oversight-api/react";
import { CircleCheck, CircleDashed, CircleXmark, Clock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ApprovalStateChip, useApprovalWords } from "@/components/approval-kit/approval-kit";
import { OfficialLine } from "@/components/case-kit/case-kit";
import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { CountedText } from "@/components/fields/fields";
import { Fact, Facts, Loading } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ErrorState } from "@/components/kit-console/error-state";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlayConfirm, OverlaySheet } from "@/components/overlay/overlay";
import { ActionLink } from "@/components/pressable/pressable";
import { SuccessState } from "@/components/success-state/success-state";
import { TextBlock } from "@/components/text-block/text-block";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import {
  approvalRefusalOf,
  daysLeft,
  decisionOutcome,
  stepStatus,
  type ApprovalRefusal,
  type DecisionOutcome,
  type StepStatus,
} from "@/functions/approvals.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { isStepUpFailure, writeFailureOf } from "@/functions/write-failure.function";

/*
 * One approval (boards CcApprovals, CcApprovalChain), a sheet over the inbox named in the address
 * (`?sheet=approval&ref=`): what is asked and about what, who asked and when, the steps with who
 * decides next and who decided, the words the requester wrote, what became of it, and, for the
 * official whose step it is, the decision (approve or decline with a reason, behind the step-up) and,
 * for the official who asked, the withdrawal. The server says who may do either (`can`); this never
 * works it out. The decision sends the revision the approval was opened at: someone else deciding
 * first is "This changed while you were editing". Nothing here names a child.
 */

const REASON_MAX = 500;

/** The refusals the sheet says in a notice: a stale revision is the guard's, a reason is the field's. */
type Shown = Exclude<ApprovalRefusal, "stale_revision" | "reason"> | "other";
const shown = (refusal: ApprovalRefusal | null): Shown =>
  refusal === null || refusal === "stale_revision" || refusal === "reason" ? "other" : refusal;

const STEP_CHIP: Record<
  StepStatus,
  { tone: "success" | "danger" | "warning" | "default"; icon: typeof Clock }
> = {
  approved: { tone: "success", icon: CircleCheck },
  declined: { tone: "danger", icon: CircleXmark },
  next: { tone: "warning", icon: Clock },
  later: { tone: "default", icon: CircleDashed },
  not_reached: { tone: "default", icon: CircleDashed },
};

function StepRow({ approval, step }: { approval: PendingAction; step: ApprovalStep }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const words = useApprovalWords();
  const status = stepStatus(approval, step);
  const chip = STEP_CHIP[status];
  const label =
    status === "approved"
      ? t("oversight.approvals.state.approved")
      : status === "declined"
        ? t("oversight.approvals.state.declined")
        : t(`oversight.approvals.stepStatus.${status}`);
  return (
    <li className="space-y-2 rounded-surface border border-separator p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {t("oversight.approvals.step.label", { step: step.index + 1 })}
          <span className="font-normal text-muted"> · {words.role(step.approverRole)}</span>
        </p>
        <StatusChip icon={chip.icon} label={label} tone={chip.tone} />
      </div>
      {step.approver && status !== "approved" && status !== "declined" ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <OfficialLine official={step.approver} />
          <span className="text-muted">{t("oversight.approvals.step.named")}</span>
        </p>
      ) : null}
      {step.decidedBy && step.decidedAt ? (
        <div className="space-y-1 text-sm">
          <OfficialLine official={step.decidedBy} />
          <p className="text-muted">
            {t(
              `oversight.approvals.stepStatus.${step.state === "declined" ? "declined" : "approved"}`,
              {
                name: text(step.decidedBy.name),
                date: date(step.decidedAt.slice(0, 10)),
              },
            )}
          </p>
        </div>
      ) : null}
      {step.reason ? (
        <div className="space-y-1">
          <p className="text-xs text-muted">{t("oversight.approvals.step.reason")}</p>
          <TextBlock className="text-sm">{step.reason}</TextBlock>
        </div>
      ) : null}
    </li>
  );
}

/** What became of the approval, in a sentence. Nothing is applied unless every step approved. */
function Result({ approval }: { approval: PendingAction }) {
  const { t } = useI18n();
  const { date } = useFmt();
  if (approval.state === "pending") return null;
  if (approval.state === "approved") {
    const app = approval.application;
    if (app?.state === "applied")
      return (
        <Notice
          kind="success"
          role="status"
          title={t("oversight.approvals.result.applied", { date: date(app.at.slice(0, 10)) })}
        />
      );
    if (app?.state === "not_applied")
      return (
        <Notice kind="warning" role="status" title={t("oversight.approvals.result.not_applied")} />
      );
    return null;
  }
  return (
    <Notice kind="info" role="status" title={t(`oversight.approvals.result.${approval.state}`)} />
  );
}

function Details({ approval, session }: { approval: PendingAction; session: OversightSession }) {
  const { t } = useI18n();
  const { date, time } = useFmt();
  const words = useApprovalWords();
  const left = daysLeft(approval, session.now);
  const sections = session.can.sections;
  const about = approval.subject;
  const aboutText =
    about.kind === "case"
      ? t("oversight.approvals.about.case", { id: about.id })
      : about.kind === "request"
        ? t("oversight.approvals.about.request", { id: about.id })
        : t(`oversight.approvals.about.${about.kind}`);
  const aboutHref =
    about.kind === "case" && sections.includes("cases")
      ? `/cases/${encodeURIComponent(about.id)}`
      : about.kind === "request" && sections.includes("requests")
        ? `/requests/${encodeURIComponent(about.id)}`
        : about.kind === "standard" && sections.includes("standards")
          ? `/standards/${encodeURIComponent(about.id)}`
          : about.kind === "pack" && sections.includes("standards")
            ? "/standards"
            : null;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <ApprovalStateChip state={approval.state} />
        {left !== null ? (
          <span className="text-sm text-muted">
            {t("oversight.approvals.left", { count: left })}
          </span>
        ) : approval.closedAt ? (
          <span className="text-sm text-muted">
            {t("oversight.approvals.closedOn", {
              state: words.state(approval.state),
              date: date(approval.closedAt.slice(0, 10)),
            })}
          </span>
        ) : null}
      </div>

      <Facts>
        <Fact label={t("oversight.approvals.facts.what")}>
          {words.governs(approval.action.governs)}
        </Fact>
        <Fact label={t("oversight.approvals.facts.about")}>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{aboutText}</span>
            {aboutHref ? (
              <ActionLink href={aboutHref}>{t("oversight.approvals.openAbout")}</ActionLink>
            ) : null}
          </span>
        </Fact>
        <Fact label={t("oversight.approvals.facts.askedBy")}>
          <OfficialLine official={approval.requestedBy} />
        </Fact>
        <Fact label={t("oversight.approvals.facts.askedAt")}>
          {date(approval.requestedAt.slice(0, 10))} ·{" "}
          <bdi dir="ltr">{time(approval.requestedAt)}</bdi>
        </Fact>
        {approval.state === "pending" ? (
          <Fact label={t("oversight.approvals.facts.waits")}>
            {date(approval.expiresAt.slice(0, 10))}
          </Fact>
        ) : null}
      </Facts>

      {approval.requesterNote ? (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold">
            {about.kind === "case"
              ? t("oversight.approvals.note.academy")
              : t("oversight.approvals.note.other")}
          </h3>
          {about.kind === "case" ? (
            <p className="text-xs text-muted">{t("oversight.approvals.note.academyHint")}</p>
          ) : null}
          <TextBlock className="text-sm">{approval.requesterNote}</TextBlock>
        </section>
      ) : null}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("oversight.approvals.steps.title")}</h3>
        <p className="text-xs text-muted">
          {t("oversight.approvals.steps.help", { count: approval.steps.length })}
        </p>
        <ol aria-label={t("oversight.approvals.steps.title")} className="space-y-2">
          {approval.steps.map((s) => (
            <StepRow key={s.index} approval={approval} step={s} />
          ))}
        </ol>
      </section>

      <Result approval={approval} />

      <p className="text-xs text-muted">
        {t("oversight.approvals.audit.line", { id: approval.approvalId })}{" "}
        {session.can.viewAudit ? (
          <ActionLink href="?settings=audit">{t("oversight.approvals.audit.open")}</ActionLink>
        ) : null}
      </p>
    </div>
  );
}

/** The sheet's content once the approval is read: the decision and the withdrawal live here. */
function ApprovalBody({
  approval,
  session,
  refetch,
  onClose,
}: {
  approval: PendingAction;
  session: OversightSession;
  refetch: () => Promise<string | undefined>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useApprovalWords();
  const decide = useDecideApproval();
  const withdraw = useWithdrawApproval();
  // A refusal that named a wait is counted down and the decision waits for it.
  const wait = useRetryAfter(decide.error);
  // One intent per decision: approving and declining are different requests.
  const approveKey = useIntentKey();
  const declineKey = useIntentKey();
  const withdrawKey = useIntentKey();
  const guard = useEditGuard({ revision: approval.revision, reload: refetch, intent: approveKey });
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<"reason" | "person" | null>(null);
  const [refusal, setRefusal] = useState<Shown | null>(null);
  // What the decision did, and who decides next, from the answer itself (the sheet's own read is
  // refreshed a moment later).
  const [outcome, setOutcome] = useState<{ kind: DecisionOutcome; who: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const next = approval.steps.find((s) => s.current);

  const submit = (decision: "approve" | "decline") => {
    setReasonError(null);
    setRefusal(null);
    decide.mutate(
      {
        approvalId: approval.approvalId,
        decision,
        ...(reason.trim() ? { reason } : {}),
        ...guard.field,
      },
      {
        intentKey: decision === "approve" ? approveKey : declineKey,
        onSuccess: (answer) => {
          guard.saved(answer.revision);
          const after = answer.steps.find((s) => s.current);
          setOutcome({ kind: decisionOutcome(answer), who: after ? words.who(after) : "" });
        },
        onError: (error) => {
          // A stale revision is the notice's; a stale step-up is the step-up sheet's (press again after the code).
          if (guard.failed(error)) return;
          const failure = writeFailureOf(error);
          if (failure === null || isStepUpFailure(failure)) return;
          if (isPersonRefusal(error)) return setReasonError("person");
          const refused = approvalRefusalOf(error);
          if (refused === "reason") setReasonError("reason");
          else setRefusal(shown(refused));
        },
      },
    );
  };

  const doWithdraw = () =>
    withdraw.mutate(
      { approvalId: approval.approvalId, ...guard.field },
      {
        intentKey: withdrawKey,
        onSuccess: (answer) => {
          guard.saved(answer.revision);
          setAsking(false);
          notify.success(t("oversight.approvals.withdraw.done"));
        },
        onError: (error) => {
          setAsking(false);
          if (guard.failed(error)) return;
          const failure = writeFailureOf(error);
          if (failure === null || isStepUpFailure(failure)) return;
          setRefusal(shown(approvalRefusalOf(error)));
        },
      },
    );

  const canDecide = approval.can.decide && outcome === null;
  const busy = decide.isPending;
  const title = words.summary(approval);

  const footer =
    outcome !== null ? (
      <Button size="sm" variant="primary" onPress={onClose}>
        {t("oversight.success.finish")}
      </Button>
    ) : (
      <>
        {approval.can.withdraw ? (
          <Button
            className="me-auto"
            isDisabled={busy}
            size="sm"
            variant="ghost"
            onPress={() => setAsking(true)}
          >
            {t("oversight.approvals.withdraw.action")}
          </Button>
        ) : null}
        <OverlayCancel>{t("oversight.approvals.close")}</OverlayCancel>
        {canDecide ? (
          <>
            <Button
              isDisabled={
                guard.changed || wait.waiting || (busy && decide.variables?.decision !== "decline")
              }
              isPending={busy && decide.variables?.decision === "decline"}
              size="sm"
              variant="secondary"
              onPress={() => submit("decline")}
            >
              {t("oversight.approvals.decide.decline")}
            </Button>
            <Button
              isDisabled={
                guard.changed || wait.waiting || (busy && decide.variables?.decision !== "approve")
              }
              isPending={busy && decide.variables?.decision === "approve"}
              size="sm"
              variant="primary"
              onPress={() => submit("approve")}
            >
              {t("oversight.approvals.decide.approve")}
            </Button>
          </>
        ) : null}
      </>
    );

  return (
    <OverlaySheet
      dirty={outcome === null && reason !== ""}
      footer={footer}
      kicker={t("oversight.approvals.sheet.kicker", { id: approval.approvalId })}
      title={title}
      onClose={onClose}
    >
      {guard.notice}
      <RateLimitNotice error={decide.error} />
      {refusal ? (
        <Notice kind="danger" role="alert" title={t(`oversight.approvals.refused.${refusal}`)} />
      ) : null}

      {outcome !== null ? (
        <SuccessState
          title={t(
            outcome.kind === "declined"
              ? "oversight.approvals.decide.done.declined"
              : outcome.kind === "applied"
                ? "oversight.approvals.decide.done.applied"
                : outcome.kind === "not_applied"
                  ? "oversight.approvals.decide.done.notApplied"
                  : outcome.kind === "closed"
                    ? "oversight.approvals.refused.approval_closed"
                    : "oversight.approvals.decide.done.next",
            { who: outcome.who },
          )}
          onFinish={onClose}
        >
          <Details approval={approval} session={session} />
        </SuccessState>
      ) : (
        <>
          <Details approval={approval} session={session} />
          {canDecide ? (
            <section className="space-y-3 border-t border-separator pt-4">
              <h3 className="font-semibold">{t("oversight.approvals.decide.title")}</h3>
              <CountedText
                counter={t("oversight.approvals.decide.counter", {
                  count: n(reason.length),
                  max: n(REASON_MAX),
                })}
                description={t("oversight.approvals.decide.reasonHint")}
                errorMessage={
                  reasonError === "person"
                    ? t("oversight.person.refused")
                    : reasonError === "reason"
                      ? t("oversight.approvals.refused.reason")
                      : undefined
                }
                isRequired={false}
                label={t("oversight.approvals.decide.reason")}
                max={REASON_MAX}
                rows={4}
                value={reason}
                onChange={(v) => {
                  setReason(v);
                  setReasonError(null);
                }}
              />
            </section>
          ) : approval.state === "pending" && next ? (
            <p className="border-t border-separator pt-4 text-sm text-muted">
              {t("oversight.approvals.decide.waitingFor", { who: words.who(next) })}
            </p>
          ) : null}
        </>
      )}

      <OverlayConfirm
        body={t("oversight.approvals.withdraw.body")}
        confirmLabel={t("oversight.approvals.withdraw.confirm")}
        isOpen={asking}
        isPending={withdraw.isPending}
        title={t("oversight.approvals.withdraw.title")}
        onCancel={() => setAsking(false)}
        onConfirm={doWithdraw}
      />
    </OverlaySheet>
  );
}

/** The approval named in the address, over the inbox. */
export function ApprovalSheet({
  approvalId,
  session,
  onClose,
}: {
  approvalId: string;
  session: OversightSession;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const query = useApproval(approvalId);
  if (query.data === undefined)
    return (
      <OverlaySheet title={t("oversight.approvals.title")} onClose={onClose}>
        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <Loading rows={6} />
        )}
      </OverlaySheet>
    );
  return (
    <ApprovalBody
      approval={query.data}
      refetch={async () => (await query.refetch()).data?.revision}
      session={session}
      onClose={onClose}
    />
  );
}
