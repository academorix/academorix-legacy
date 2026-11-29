import { EmptyState } from "@/components/platform/empty-state";
import { errorSentence, notify } from "@/components/platform/notify";
import type { AdminAthleteDetail, TransferView } from "@academorix/api";
import { useCompleteTransfer, useDecideTransfer } from "@academorix/api/react";
import { fullName, OPEN_TRANSFER_STATUSES } from "@academorix/domain";
import { ArrowRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { transferCost } from "./transfer-cost";
import { TransferStatusChip } from "./chips";
import { NoteDialog, type NoteDialogSpec } from "./note-dialog";
import { TabHeader } from "./profile-kit";

/*
 * Profile tab: Transfers (People 360, spec 051 task 2.7). Every team / branch move for this
 * athlete as the server returns them: approvers approve / reject (note required) and complete
 * once the effective date arrives; the requester or an approver can cancel. Requesting a
 * transfer stays on the Enrollments tab, beside the placement it moves. The server's
 * `canDecide` / `canComplete` / `completeBlockedReason` decide.
 */

/** Requested + approved transfers — the tab badge. */
export const openTransferCount = (detail: Pick<AdminAthleteDetail, "transfers">) =>
  detail.transfers.filter((x) => OPEN_TRANSFER_STATUSES.includes(x.status)).length;

export function TransfersTab({ detail }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const decide = useDecideTransfer();
  const complete = useCompleteTransfer();
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const athleteName = fullName(detail.athlete);

  const completeSpec = (tr: TransferView): NoteDialogSpec => ({
    title: t("console.athletes.transfers.completeTitle", { team: tr.toTeam.name }),
    body: `${t("console.athletes.transfers.completeBody", { name: athleteName })} ${t(
      "console.athletes.transfers.familyTold",
      { name: athleteName },
    )}`,
    confirmLabel: t("console.athletes.transfers.complete"),
    run: async () => {
      setCompleting(tr.id);
      try {
        await complete.mutateAsync({ transferId: tr.id });
        notify.success(t("console.athletes.transfers.moved", { team: tr.toTeam.name }));
      } catch (e) {
        notify.danger(errorSentence(e));
        throw e;
      } finally {
        setCompleting(null);
      }
    },
  });

  const decideSpec = (
    tr: TransferView,
    decision: "approve" | "reject" | "cancel",
  ): NoteDialogSpec => ({
    title:
      decision === "approve"
        ? t("console.athletes.transfers.approveTitle", { team: tr.toTeam.name })
        : decision === "reject"
          ? t("console.athletes.transfers.rejectTitle", { team: tr.toTeam.name })
          : t("console.athletes.transfers.cancelTitle"),
    // The family sees the move: say so when the action reaches them (cost "people").
    body: (
      <>
        {decision === "approve"
          ? t("console.athletes.transfers.approveBody", { date: formatDate(tr.effectiveOn) })
          : decision === "reject"
            ? t("console.athletes.transfers.rejectBody")
            : t("console.athletes.transfers.cancelBody")}
        {transferCost(decision, tr.status === "approved" ? "approved" : "requested") === "people"
          ? ` ${t("console.athletes.transfers.familyTold", { name: athleteName })}`
          : ""}
      </>
    ),
    confirmLabel:
      decision === "approve"
        ? t("console.athletes.transfers.approve")
        : decision === "reject"
          ? t("console.athletes.transfers.reject")
          : t("console.athletes.transfers.cancel"),
    tone: decision === "approve" ? "default" : "danger",
    note:
      decision === "approve"
        ? undefined
        : {
            label:
              decision === "reject"
                ? t("console.athletes.transfers.noteToRequester")
                : t("console.athletes.transfers.noteOptional"),
            required: decision === "reject",
          },
    run: async (note) => {
      await decide.mutateAsync({ transferId: tr.id, decision, note: note || undefined });
      notify.success(
        decision === "approve"
          ? t("console.athletes.transfers.approved")
          : decision === "reject"
            ? t("console.athletes.transfers.rejected")
            : t("console.athletes.transfers.cancelled"),
      );
    },
  });

  return (
    <div className="space-y-5">
      <TabHeader title={t("console.athletes.transfers.title")}>
        {t("console.athletes.transfers.hint")}
      </TabHeader>
      {detail.transfers.length === 0 ? (
        <EmptyState className="py-6" title={t("console.athletes.transfers.empty")} />
      ) : (
        <ul className="space-y-2">
          {detail.transfers.map((tr) => {
            const isOpen = OPEN_TRANSFER_STATUSES.includes(tr.status);
            return (
              <li key={tr.id} className="rounded-surface border border-separator px-4 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium">
                      {tr.fromTeam.name}
                      <ArrowRight
                        aria-label={t("console.athletes.transfers.to")}
                        className="size-3.5 text-muted rtl:-scale-x-100"
                      />
                      {tr.toTeam.name}
                    </p>
                    <p className="type-small text-muted">
                      {tr.kind === "branch"
                        ? t("console.athletes.transfers.branchMove", {
                            from: tr.fromBranchName,
                            to: tr.toBranchName,
                          })
                        : t("console.athletes.transfers.teamMove", {
                            branch: tr.toBranchName,
                          })}{" "}
                      ·{" "}
                      {t("console.athletes.transfers.effective", {
                        date: formatDate(tr.effectiveOn),
                      })}{" "}
                      · {tr.toSeasonName}
                    </p>
                    <p className="type-small">
                      “{tr.reason}” — {tr.requestedByName}
                    </p>
                    {tr.decidedByName ? (
                      <p className="type-small text-muted">
                        {t(
                          tr.status === "rejected"
                            ? "console.athletes.transfers.rejectedBy"
                            : tr.status === "cancelled"
                              ? "console.athletes.transfers.cancelledBy"
                              : "console.athletes.transfers.approvedBy",
                          { name: tr.decidedByName },
                        )}
                        {tr.decisionNote ? ` — “${tr.decisionNote}”` : ""}
                      </p>
                    ) : null}
                    {isOpen && tr.completeBlockedReason ? (
                      <p className="type-small text-muted">{tr.completeBlockedReason}</p>
                    ) : null}
                  </div>
                  <TransferStatusChip status={tr.status} />
                </div>
                {isOpen && (tr.canDecide || tr.canComplete || detail.can.requestTransfer) ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {tr.canDecide ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={() => setConfirm(decideSpec(tr, "approve"))}
                        >
                          {t("console.athletes.transfers.approve")}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger-soft"
                          onPress={() => setConfirm(decideSpec(tr, "reject"))}
                        >
                          {t("console.athletes.transfers.reject")}
                        </Button>
                      </>
                    ) : null}
                    {tr.canComplete ? (
                      <Button
                        isPending={completing === tr.id}
                        size="sm"
                        variant="secondary"
                        onPress={() => setConfirm(completeSpec(tr))}
                      >
                        {t("console.athletes.transfers.complete")}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => setConfirm(decideSpec(tr, "cancel"))}
                    >
                      {t("console.athletes.transfers.cancel")}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
