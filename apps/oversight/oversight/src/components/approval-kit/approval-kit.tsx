import type {
  ApprovalState,
  ApprovalStep,
  ChainStep,
  GovernedAction,
  PendingAction,
  PendingCaseStep,
} from "@academorix/oversight-api";
import { Ban, CircleCheck, CircleDashed, CircleXmark, Clock } from "@gravity-ui/icons";
import { useCallback } from "react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { SuccessState } from "@/components/success-state/success-state";
import { daysLeft, nextStep } from "@/functions/approvals.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useSessionContext } from "@/functions/session.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * What every approvals screen shares (boards CcApprovals, CcApprovalChain): the words of an
 * approval, its state as an icon and a word, the address of its sheet, the "Sent for approval"
 * result a governed write's sheet shows instead of "done", and the waiting step on a case's page.
 * Nothing here names a child: an approval names an action, a case, a request or a pack, and the
 * words the official wrote for the academy (screened for a person like every free text).
 */

/** The approval's own sheet, named in the address so a link, a reload and Back all work (`?sheet=approval&ref=`). */
export const approvalHref = (approvalId: string) =>
  `/approvals?sheet=approval&ref=${encodeURIComponent(approvalId)}`;

export function useApprovalWords() {
  const { t, td, text } = useI18n();
  const sentence = useTextRef();
  const role = useCallback(
    (step: ChainStep) =>
      step === "appeals_committee" || step === "second_approver"
        ? t(`oversight.access.step.${step}`)
        : step === "reviewer" || step === "approver"
          ? td(`oversight.access.role.${step}`, step)
          : td(`oversight.role.${step}`, step),
    [t, td],
  );
  return {
    /** One line for the inbox: the server's key and values, in the catalogue's words. */
    summary: (a: Pick<PendingAction, "summary">) => sentence("oversight.approvalText.", a.summary),
    /** The action, as the authority's own words ("Issue a warning"). */
    governs: (g: GovernedAction) => t(`oversight.approvals.governs.${g}`),
    state: (s: ApprovalState) => t(`oversight.approvals.state.${s}`),
    role,
    /** Who may decide a step: the official the requester named, else the role that fills it. */
    who: (step: Pick<ApprovalStep, "approver" | "approverRole">) =>
      step.approver ? text(step.approver.name) : role(step.approverRole),
  };
}

const STATE: Record<
  ApprovalState,
  { tone: "success" | "warning" | "danger" | "default"; icon: typeof Clock }
> = {
  pending: { tone: "warning", icon: Clock },
  approved: { tone: "success", icon: CircleCheck },
  declined: { tone: "danger", icon: CircleXmark },
  withdrawn: { tone: "default", icon: Ban },
  expired: { tone: "default", icon: CircleDashed },
};

/** An approval's state as an icon and a word, never colour alone. */
export function ApprovalStateChip({ state }: { state: ApprovalState }) {
  const words = useApprovalWords();
  return (
    <StatusChip icon={STATE[state].icon} label={words.state(state)} tone={STATE[state].tone} />
  );
}

/**
 * The result of a governed write that was held (`pending_approval`): never "done", because nothing
 * changed. Who decides next, how long it waits, and a link to the approval. The sheet's own foot
 * closes it.
 */
export function ApprovalSent({
  approval,
  onFinish,
}: {
  approval: PendingAction;
  onFinish?: () => void;
}) {
  const { t } = useI18n();
  const session = useSessionContext();
  const words = useApprovalWords();
  const step = nextStep(approval);
  const days = daysLeft(approval, session.now) ?? 0;
  return (
    <SuccessState
      links={[
        { label: t("oversight.approvals.sent.link"), href: approvalHref(approval.approvalId) },
      ]}
      next={t("oversight.approvals.sent.next", {
        who: step ? words.who(step) : "",
        days,
      })}
      title={t("oversight.approvals.sent.title")}
      onFinish={onFinish}
    >
      <p className="text-sm text-muted">
        {t("oversight.approvals.sent.asked", { what: words.summary(approval) })}
      </p>
    </SuccessState>
  );
}

/**
 * An approval waits on the record this page is about (`pendingApprovalId`): the page says so and
 * links to the approval itself, not to the inbox. `what` names the held action in the page's own
 * words ("A change to this standard").
 */
export function ApprovalPendingNotice({ approvalId, what }: { approvalId: string; what: string }) {
  const { t } = useI18n();
  return (
    <Notice kind="info" role="status" title={t("oversight.approvals.pending.title")}>
      <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span>{what}</span>
        <ActionLink href={approvalHref(approvalId)}>
          {t("oversight.approvals.sent.link")}
        </ActionLink>
      </span>
    </Notice>
  );
}

/**
 * Steps asked for and waiting, on a case's page: not in the timeline, the ladder, the register or
 * the fine until the chain approves (`CaseView.pendingSteps`). At most one at a time.
 */
export function CasePendingSteps({
  steps,
  stepWord,
}: {
  steps: readonly PendingCaseStep[];
  /** A step's word ("Warning", "Close"), in the authority's terms. */
  stepWord: (kind: PendingCaseStep["kind"]) => string;
}) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  if (steps.length === 0) return null;
  return (
    <Notice kind="info" role="status" title={t("oversight.approvals.case.waitingTitle")}>
      <ul className="space-y-2">
        {steps.map((s) => (
          <li
            key={s.approvalId}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
          >
            <span>
              {t("oversight.approvals.case.waitingLine", {
                step: stepWord(s.kind),
                name: text(s.requestedBy.name),
                date: date(s.requestedAt.slice(0, 10)),
              })}
            </span>
            <ActionLink href={approvalHref(s.approvalId)}>
              {t("oversight.approvals.sent.link")}
            </ActionLink>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
