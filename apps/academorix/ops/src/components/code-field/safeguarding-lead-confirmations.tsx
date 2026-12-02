/**
 * @file safeguarding-lead-confirmations.tsx
 * @description The academy page's "Safeguarding lead confirmations" section (ACA-2885 s2, owner
 * ruling 30 Nov): the academy's safeguarding-lead changes the 90-day rule holds back, and, in an
 * academy with exactly one owner, a Confirm action for Academorix Ops (a reason in the shared Ops
 * confirm dialog; the transport's step-up dialog asks for a fresh second factor and sends the same
 * request again). With two or more owners the section only says another owner confirms.
 *
 * Minimal on purpose: no board shows this action yet (board follow-up). Who may confirm is the
 * server's answer (`canConfirm`, `ownerCount`); the server checks the roster, the step-up, the
 * reason and the rule again on the write, and its refusal is shown as it comes.
 *
 * Purpose: the Ops confirm action for a one-owner academy's safeguarding-lead change.
 * Boundary: staff names and statuses as the server answers them; never a case or a child.
 * Runtime: browser (apps/academorix/ops).
 * Governing contract: Linear ACA-2885 (s2); apps/academorix/ops/AGENTS.md rules 3 and 4.
 */
import type { SafeguardingLeadConfirmation } from "@academorix/api";
import {
  useConfirmOperatorSafeguardingLead,
  useOperatorSafeguardingLeadConfirmations,
} from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { OpsDialogFrame, OpsReasonField } from "@/components/ops-dialog/ops-dialog";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { reasonOk } from "@/functions/go-live.function";
import { useI18n } from "@/components/i18n/i18n";
import { ActionError, LoadError, Loading, Section } from "@/components/ui";

export function SafeguardingLeadConfirmations({
  tenantId,
  canAct,
}: {
  tenantId: string;
  /** The operator holds the roster capability (presentation; the server checks again). */
  canAct: boolean;
}) {
  const { t, format } = useI18n();
  const q = useOperatorSafeguardingLeadConfirmations(tenantId);
  const [open, setOpen] = useState<SafeguardingLeadConfirmation | null>(null);
  const [done, setDone] = useState(false);

  return (
    <Section title={t("ops.detail.dsl.title")}>
      <p className="text-xs text-muted">{t("ops.detail.dsl.hint")}</p>
      {done ? (
        <p
          className="rounded-control border border-separator bg-surface px-3 py-2 text-sm"
          role="status"
        >
          {t("ops.detail.dsl.done")}
        </p>
      ) : null}
      {q.isPending ? (
        <Loading rows={2} />
      ) : q.isError ? (
        <LoadError size="sm" onRetry={() => void q.refetch()} />
      ) : q.data.confirmations.length === 0 ? (
        <p className="text-sm text-muted">{t("ops.detail.dsl.none")}</p>
      ) : (
        <>
          {q.data.ownerCount === 1 ? null : (
            <p className="text-sm text-warning" role="status">
              {t("ops.detail.dsl.manyOwners")}
            </p>
          )}
          <ul className="divide-y divide-separator">
            {q.data.confirmations.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 space-y-0.5 text-sm">
                  <p className="font-medium">
                    {t("ops.detail.dsl.row", { subject: c.subjectName, grantor: c.grantorName })}
                  </p>
                  <p className="text-muted">
                    {c.status === "requested"
                      ? t("ops.detail.dsl.waiting", { date: format.date(c.expiresAt) })
                      : t("ops.detail.dsl.confirmedBy", {
                          name: c.confirmedByName ?? "—",
                          date: c.confirmedAt ? format.date(c.confirmedAt) : "—",
                        })}
                  </p>
                </div>
                {c.status === "requested" ? (
                  canAct && c.canConfirm ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => {
                        setDone(false);
                        setOpen(c);
                      }}
                    >
                      {t("ops.detail.dsl.confirm")}
                    </Button>
                  ) : null
                ) : (
                  <ToneChip label={t("ops.detail.dsl.confirmedChip")} tone="success" />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <ConfirmDialog
        confirmation={open}
        tenantId={tenantId}
        onClose={() => setOpen(null)}
        onDone={() => {
          setOpen(null);
          setDone(true);
        }}
      />
    </Section>
  );
}

function ConfirmDialog({
  confirmation,
  tenantId,
  onClose,
  onDone,
}: {
  confirmation: SafeguardingLeadConfirmation | null;
  tenantId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const rule = useReasonRule();
  const act = useConfirmOperatorSafeguardingLead();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const ok = reasonOk(reason, rule);

  const reset = () => {
    setReason("");
    setTried(false);
    act.reset();
  };
  const close = () => {
    reset();
    onClose();
  };
  const confirm = () => {
    setTried(true);
    if (!confirmation || !ok) return;
    act.mutate(
      { tenantId, confirmationId: confirmation.id, reason: reason.trim() },
      {
        onSuccess: () => {
          reset();
          onDone();
        },
      },
    );
  };

  return (
    <OpsDialogFrame
      canConfirm={confirmation !== null}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.detail.dsl.confirm")}
      isOpen={confirmation !== null}
      isPending={act.isPending}
      title={t("ops.detail.dsl.confirmTitle")}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">
        {t("ops.detail.dsl.confirmBody", { subject: confirmation?.subjectName ?? "" })}
      </p>
      <OpsReasonField fullWidth invalid={tried && !ok} value={reason} onChange={setReason} />
      <ActionError error={act.error} />
    </OpsDialogFrame>
  );
}
