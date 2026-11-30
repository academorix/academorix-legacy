import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import type { StaffTransferInboxItem } from "@academorix/api";
import { useDecideStaffTransfer, useStaffTransferInbox } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { ArrowRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { TransferStatusChip } from "../athletes/chips";
import { NoteDialog, type NoteDialogSpec } from "../athletes/note-dialog";
import { TabHeader } from "../athletes/profile-kit";
import { DrawerSection } from "../drawer";
import { formatDate } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  inboxDecisions,
  transferSentence,
  type StaffTransferDecision,
} from "./staff-assignments-model";
import { staffProfilePath } from "./staff-paths";
import { transferDecisionSpec } from "./staff-transfer-decision";

/*
 * Staff transfer approvals inbox (row 2.13): every branch-to-branch move waiting for a decision,
 * oldest first, and approved moves waiting for their date, soonest first. The server lists only
 * transfers the caller may act on and says per item whether they may decide or cancel; the
 * buttons follow that answer, never a client-side permission check. Each item links to the staff
 * member's 360 profile.
 */

export function StaffTransferInboxPanel() {
  const t = useT();
  const q = useStaffTransferInbox();
  const decide = useDecideStaffTransfer();
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);

  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("console.staff.inbox.loading")} rows={3} />;
  const { requested, approved } = q.data;

  const spec = (tr: StaffTransferInboxItem, decision: StaffTransferDecision) =>
    transferDecisionSpec(t, tr, decision, tr.staffName, async (note) => {
      await decide.mutateAsync({
        transferId: tr.id as Id<"staffTransfer">,
        decision,
        ...(note ? { note } : {}),
      });
      notify.success(t(`console.staff.assignments.${decision}.done`));
    });

  const list = (items: readonly StaffTransferInboxItem[]) => (
    <ul className="space-y-2">
      {items.map((tr) => {
        const s = transferSentence(tr, formatDate(tr.effectiveOn));
        const moves = inboxDecisions(tr);
        return (
          <li key={tr.id} className="rounded-surface border border-separator px-4 py-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <Link
                  aria-label={t("console.staff.inbox.open", { name: tr.staffName })}
                  className="font-medium text-link underline-offset-4 hover:underline"
                  to={staffProfilePath(tr.staffId, false)}
                >
                  {tr.staffName}
                </Link>
                <p className="type-small flex flex-wrap items-center gap-1.5">
                  {tr.fromBranchName}
                  <ArrowRight
                    aria-label={t("console.staff.assignments.to")}
                    className="size-3.5 text-muted rtl:-scale-x-100"
                  />
                  {tr.toBranchName}
                </p>
                <p className="type-small">{t(s.key, s.values)}</p>
                <p className="type-small text-muted">“{tr.reason}”</p>
              </div>
              <TransferStatusChip status={tr.status} />
            </div>
            {moves.length ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {moves.map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant={m === "approve" ? "secondary" : "danger-soft"}
                    onPress={() => setConfirm(spec(tr, m))}
                  >
                    {t(`console.staff.assignments.${m}.confirm`)}
                  </Button>
                ))}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="space-y-5">
      <TabHeader title={t("console.staff.inbox.title")}>{t("console.staff.inbox.hint")}</TabHeader>
      {requested.length === 0 && approved.length === 0 ? (
        <EmptyState
          className="py-4"
          title={t("console.staff.inbox.empty")}
          why={t("console.staff.inbox.emptyWhy")}
        />
      ) : (
        <>
          {requested.length ? (
            <DrawerSection title={t("console.staff.inbox.requested")}>
              {list(requested)}
            </DrawerSection>
          ) : null}
          {approved.length ? (
            <DrawerSection title={t("console.staff.inbox.approved")}>
              {list(approved)}
            </DrawerSection>
          ) : null}
        </>
      )}
      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
