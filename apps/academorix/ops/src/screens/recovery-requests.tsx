import type { OperatorRecoveryRequestView } from "@academorix/api";
import { useDecideOperatorRecovery, useOperatorRecoveryRequests } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Panel } from "@/components/panel/panel";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { sortRequests } from "@/functions/recovery";
import {
  Empty,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
} from "@/components/ui";

/*
 * Recovery requests (ACA-2707): operators who can use none of their second factors asked for
 * recovery after the email link. Only operators holding `platform_config` see this page (the nav
 * hides it, the server answers not_found otherwise). Approving or declining needs a reason and a
 * second factor proved in the last few minutes: the server answers `operator_step_up_required` and
 * Ops asks "Confirm it's you", then sends the same request again. The server also refuses one's own
 * request and an approval before the waiting period; `canApprove` / `canDecline` only hide what it
 * would refuse. An approval lets the requester's NEXT sign-in set up a new factor; it gives no Ops
 * rights. Names only: no address, no factor, no device.
 */

type Decision = { request: OperatorRecoveryRequestView; decision: "approve" | "decline" };

const TONE = {
  pending: "warning",
  approved: "success",
  declined: "default",
  cancelled: "default",
  used: "default",
  lapsed: "default",
} as const;

export function RecoveryRequestsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorRecoveryRequests();
  const decide = useDecideOperatorRecovery();
  const [open, setOpen] = useState<Decision | null>(null);

  const header = (
    <PageHeader
      actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
      description={t("ops.recoveryRequests.desc")}
      title={t("ops.recoveryRequests.title")}
    />
  );
  if (q.isPending)
    return (
      <div className="space-y-6">
        {header}
        <Loading rows={3} />
      </div>
    );
  if (q.isError)
    return (
      <div className="space-y-6">
        {header}
        <LoadError onRetry={() => void q.refetch()} />
      </div>
    );

  const rows = sortRequests(q.data);
  const name = open?.request.requesterName ?? "";
  return (
    <div className="space-y-6">
      {header}
      {rows.length === 0 ? (
        <Empty icon="ok">{t("ops.recoveryRequests.empty")}</Empty>
      ) : (
        <ul aria-label={t("ops.recoveryRequests.title")} className="space-y-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Panel className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium" dir="auto">
                      {r.requesterName}
                    </p>
                    <ToneChip
                      label={t(`ops.recoveryRequests.status.${r.status}`)}
                      tone={TONE[r.status]}
                    />
                  </div>
                  <p className="text-sm text-muted">
                    {t("ops.recoveryRequests.asked", { time: format.dateTime(r.createdAt) })}
                  </p>
                  {r.status === "pending" && !r.canApprove && r.canDecline ? (
                    <p className="text-sm text-muted">
                      {t("ops.recoveryRequests.waitUntil", { time: format.dateTime(r.waitUntil) })}
                    </p>
                  ) : null}
                  {r.status === "approved" && r.usableUntil ? (
                    <p className="text-sm text-muted">
                      {t("ops.recoveryRequests.usableUntil", {
                        time: format.dateTime(r.usableUntil),
                      })}
                    </p>
                  ) : null}
                  {r.status === "pending" && !r.canDecline ? (
                    <p className="text-sm text-muted">{t("ops.recoveryRequests.mine")}</p>
                  ) : null}
                </div>
                {r.canApprove || r.canDecline ? (
                  <div className="flex flex-wrap gap-2">
                    {r.canDecline ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => setOpen({ request: r, decision: "decline" })}
                      >
                        {t("ops.recoveryRequests.decline")}
                      </Button>
                    ) : null}
                    {r.canApprove ? (
                      <Button
                        size="sm"
                        variant="primary"
                        onPress={() => setOpen({ request: r, decision: "approve" })}
                      >
                        {t("ops.recoveryRequests.approve")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </Panel>
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        body={
          open?.decision === "approve"
            ? t("ops.recoveryRequests.approveBody")
            : t("ops.recoveryRequests.declineBody")
        }
        confirmLabel={
          open?.decision === "approve"
            ? t("ops.recoveryRequests.approve")
            : t("ops.recoveryRequests.decline")
        }
        danger={open?.decision === "decline"}
        error={decide.error}
        isOpen={open !== null}
        isPending={decide.isPending}
        title={
          open?.decision === "approve"
            ? t("ops.recoveryRequests.approveTitle", { name })
            : t("ops.recoveryRequests.declineTitle", { name })
        }
        onClose={() => {
          decide.reset();
          setOpen(null);
        }}
        onConfirm={(reason) => {
          if (!open) return;
          decide.mutate(
            { id: open.request.id, decision: open.decision, reason },
            { onSuccess: () => setOpen(null) },
          );
        }}
      />
    </div>
  );
}
