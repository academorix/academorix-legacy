import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import type { StaffTransferView } from "@academorix/api";
import { useDecideStaffTransfer, useStaffAssignments } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { ArrowRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { TransferStatusChip } from "../athletes/chips";
import { NoteDialog, type NoteDialogSpec } from "../athletes/note-dialog";
import { TabHeader } from "../athletes/profile-kit";
import { DrawerSection } from "../drawer";
import { formatDate } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  staffDecisionCost,
  transferDecisions,
  transferSentence,
  type StaffTransferDecision,
} from "./staff-assignments-model";
import { useStaffLabels } from "./staff-labels";

/*
 * Staff 360 → Branches: the branch the member works in now, the history of past branches and the
 * transfers in words. Assigning the first branch and requesting a transfer open step drawers
 * (`…/assign`, `…/transfer`); approving, declining or cancelling a transfer asks first, and says
 * so when the staff member is told. The server decides who may; its refusal is shown as it comes.
 */

export function StaffAssignmentsTab({
  staffId,
  name,
  base,
}: {
  staffId: Id<"staff">;
  name: string;
  base: string;
}) {
  const t = useT();
  const l = useStaffLabels();
  const q = useStaffAssignments(staffId ? { staffId } : null);
  const decide = useDecideStaffTransfer();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);
  const go = (path: string) => void navigate({ pathname: `${base}/${path}`, search });

  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("console.staff.assignments.loading")} rows={3} />;
  const d = q.data;
  const hasOpen = d.transfers.some((x) => x.status === "requested" || x.status === "approved");
  const past = d.assignments.filter((a) => a.id !== d.current?.id);

  const spec = (tr: StaffTransferView, decision: StaffTransferDecision): NoteDialogSpec => {
    const told =
      staffDecisionCost(decision, tr.status) === "people"
        ? ` ${t("console.staff.assignments.told", { name })}`
        : "";
    return {
      title: t(`console.staff.assignments.${decision}.title`, { branch: tr.toBranchName }),
      body: `${t(`console.staff.assignments.${decision}.body`, {
        name,
        date: formatDate(tr.effectiveOn),
      })}${told}`,
      confirmLabel: t(`console.staff.assignments.${decision}.confirm`),
      tone: decision === "approve" ? "default" : "danger",
      note:
        decision === "approve"
          ? undefined
          : {
              label: t(
                decision === "reject"
                  ? "console.staff.assignments.reject.note"
                  : "console.staff.assignments.cancel.note",
              ),
              required: decision === "reject",
            },
      run: async (note) => {
        await decide.mutateAsync({
          transferId: tr.id as Id<"staffTransfer">,
          decision,
          ...(note ? { note } : {}),
        });
        notify.success(t(`console.staff.assignments.${decision}.done`));
      },
    };
  };

  return (
    <div className="space-y-5">
      <TabHeader
        action={
          <>
            {d.can.assign && !d.current ? (
              <Button size="sm" variant="secondary" onPress={() => go("assign")}>
                {t("console.staff.assignments.assign.action")}
              </Button>
            ) : null}
            {d.can.requestTransfer && d.current && !hasOpen ? (
              <Button size="sm" variant="secondary" onPress={() => go("transfer")}>
                {t("console.staff.assignments.transfer.action")}
              </Button>
            ) : null}
          </>
        }
        title={t("console.staff.assignments.title")}
      >
        {t("console.staff.assignments.hint")}
      </TabHeader>

      <DrawerSection title={t("console.staff.assignments.current")}>
        {d.current ? (
          <p className="type-body">
            <span className="font-medium">{d.current.branchName}</span> · {l.title(d.current.role)}{" "}
            ·{" "}
            <span className="text-muted">
              {t("console.staff.assignments.since", { date: formatDate(d.current.effectiveFrom) })}
            </span>
          </p>
        ) : (
          <EmptyState
            className="py-4"
            title={t("console.staff.assignments.none")}
            why={t("console.staff.assignments.noneWhy")}
          />
        )}
      </DrawerSection>

      <DrawerSection title={t("console.staff.assignments.transfers")}>
        {d.transfers.length === 0 ? (
          <p className="type-small text-muted">{t("console.staff.assignments.noTransfers")}</p>
        ) : (
          <ul className="space-y-2">
            {d.transfers.map((tr) => {
              const s = transferSentence(tr, formatDate(tr.effectiveOn));
              const moves = transferDecisions(tr.status);
              return (
                <li key={tr.id} className="rounded-surface border border-separator px-4 py-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium">
                        {tr.fromBranchName}
                        <ArrowRight
                          aria-label={t("console.staff.assignments.to")}
                          className="size-3.5 text-muted rtl:-scale-x-100"
                        />
                        {tr.toBranchName}
                      </p>
                      <p className="type-small">{t(s.key, s.values)}</p>
                      <p className="type-small text-muted">“{tr.reason}”</p>
                      {tr.decisionNote ? (
                        <p className="type-small text-muted">“{tr.decisionNote}”</p>
                      ) : null}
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
        )}
      </DrawerSection>

      {past.length ? (
        <DrawerSection title={t("console.staff.assignments.history")}>
          <ul className="space-y-1.5">
            {past.map((a) => (
              <li key={a.id} className="type-small">
                <span className="font-medium">{a.branchName}</span> · {l.title(a.role)} ·{" "}
                <span className="text-muted">
                  {a.effectiveTo
                    ? t("console.staff.assignments.range", {
                        from: formatDate(a.effectiveFrom),
                        to: formatDate(a.effectiveTo),
                      })
                    : t("console.staff.assignments.since", { date: formatDate(a.effectiveFrom) })}
                </span>
              </li>
            ))}
          </ul>
        </DrawerSection>
      ) : null}

      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
