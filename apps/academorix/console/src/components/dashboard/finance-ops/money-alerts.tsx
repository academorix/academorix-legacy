import { PageState } from "@/components/platform/page-states";
import { isApiError, type FinanceAlert } from "@academorix/api";
import {
  useExportTaxDocuments,
  useFinanceAlerts,
  useResolveFinanceAlert,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";

import { LifecycleChip, notify, SummaryTable } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";
import { saveFile } from "@/functions/save-file.function";

import { NotePrompt, useCommerceToasts } from "../commerce/kit";
import { formatDateTime } from "../format";
import { Panel } from "../ui";

/*
 * Finance › Overview, two money follow-ups (review finding 5):
 *
 *   FinanceAlertsPanel  money facts staff must see (a card payment that matched nothing, an
 *                       overpayment kept as credit, reconciliation drift, dispute funds, a refund
 *                       to pay out by hand), open ones first; each is resolved with a note. Which
 *                       alerts a person sees is the server's answer (scoped to their branches).
 *   useTaxExport        the accountant's CSV of invoices and credit notes for the period, built
 *                       and audited on the server, saved as a file here.
 */

const KIND_KEY = {
  unmatched_payment: "console.money.alerts.kind.unmatchedPayment",
  overpayment_credited: "console.money.alerts.kind.overpaymentCredited",
  reconciliation_drift: "console.money.alerts.kind.reconciliationDrift",
  dispute_funds: "console.money.alerts.kind.disputeFunds",
  refund_payout_due: "console.money.alerts.kind.refundPayoutDue",
  issuing_blocked: "console.money.alerts.kind.issuingBlocked",
  payg_balance_open: "console.money.alerts.kind.paygBalanceOpen",
  walk_in_refund_due: "console.money.alerts.kind.walkInRefundDue",
  currency_mismatch: "console.money.alerts.kind.currencyMismatch",
} as const;

/**
 * What each kind means and what to do, in the reader's language (the row's `detail` is the server's
 * English sentence for the audit trail; the amount has its own column).
 */
const BODY_KEY = {
  unmatched_payment: "console.money.alerts.body.unmatchedPayment",
  overpayment_credited: "console.money.alerts.body.overpaymentCredited",
  reconciliation_drift: "console.money.alerts.body.reconciliationDrift",
  dispute_funds: "console.money.alerts.body.disputeFunds",
  refund_payout_due: "console.money.alerts.body.refundPayoutDue",
  issuing_blocked: "console.money.alerts.body.issuingBlocked",
  payg_balance_open: "console.money.alerts.body.paygBalanceOpen",
  walk_in_refund_due: "console.money.alerts.body.walkInRefundDue",
  currency_mismatch: "console.money.alerts.body.currencyMismatch",
} as const;

export function FinanceAlertsPanel() {
  const t = useT();
  const q = useFinanceAlerts();
  const resolve = useResolveFinanceAlert();
  const { toastError } = useCommerceToasts();
  const [target, setTarget] = useState<FinanceAlert | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  // A role without finance.manage: the server says no, and the panel stays out of the way.
  if (isApiError(q.error, "permission_denied")) return null;
  const all = q.data ?? [];
  const open = all.filter((a) => !a.resolvedAt);
  const rows = showResolved ? all : open;
  return (
    <Panel
      action={
        all.length > open.length ? (
          <Button size="sm" variant="tertiary" onPress={() => setShowResolved((v) => !v)}>
            {showResolved
              ? t("console.money.alerts.hideResolved")
              : t("console.money.alerts.showResolved")}
          </Button>
        ) : undefined
      }
      description={t("console.money.alerts.description")}
      title={t("console.money.alerts.title", { count: open.length })}
    >
      <PageState
        error={q.error}
        isPending={!q.data}
        label={t("console.money.alerts.loading")}
        onRetry={() => void q.refetch()}
        rows={2}
      >
        {rows.length === 0 ? (
          <p className="type-small text-muted">{t("console.money.alerts.none")}</p>
        ) : (
          <SummaryTable
            caption={t("console.money.alerts.caption")}
            columns={[
              {
                id: "kind",
                header: t("console.money.alerts.col.kind"),
                cell: (a) => (
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{t(KIND_KEY[a.kind])}</span>
                    <span className="type-small text-muted">{t(BODY_KEY[a.kind])}</span>
                  </span>
                ),
              },
              {
                id: "amount",
                header: t("console.money.alerts.col.amount"),
                align: "end",
                cell: (a) =>
                  a.amountMinor !== null && a.currency ? (
                    <span className="type-data">
                      {formatMoney({ amountMinor: a.amountMinor, currency: a.currency })}
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  ),
              },
              {
                id: "at",
                header: t("console.money.alerts.col.raised"),
                cell: (a) => formatDateTime(a.createdAt),
              },
              {
                id: "state",
                header: t("console.money.alerts.col.state"),
                align: "end",
                cell: (a) =>
                  a.resolvedAt ? (
                    <LifecycleChip label={t("console.money.alerts.resolved")} status="active" />
                  ) : (
                    <Button
                      aria-label={t("console.money.alerts.resolveLabel", {
                        kind: t(KIND_KEY[a.kind]),
                      })}
                      size="sm"
                      variant="secondary"
                      onPress={() => setTarget(a)}
                    >
                      {t("console.money.alerts.resolve")}
                    </Button>
                  ),
              },
            ]}
            getRowId={(a) => a.id}
            minWidth={560}
            rows={rows}
          />
        )}
      </PageState>
      <NotePrompt
        required
        confirmLabel={t("console.money.alerts.resolve")}
        description={target ? t(BODY_KEY[target.kind]) : undefined}
        isOpen={target !== null}
        label={t("console.money.alerts.resolutionLabel")}
        title={t("console.money.alerts.resolveTitle")}
        onOpenChange={(o) => !o && setTarget(null)}
        onSubmit={async (resolution) => {
          if (!target) return;
          try {
            await resolve.mutateAsync({ alertId: target.id, resolution });
            notify.success(t("console.money.alerts.resolvedToast"));
          } catch (e) {
            toastError(e, t("console.money.alerts.resolveFailed"));
            throw e;
          }
        }}
      />
    </Panel>
  );
}

/** The accountant's CSV for a period: built on the server (audited), saved as a file here. */
export function useTaxExport() {
  const t = useT();
  const exp = useExportTaxDocuments();
  const { toastError } = useCommerceToasts();
  const run = async (period: { from: string; to: string }) => {
    try {
      const f = await exp.mutateAsync(period);
      saveFile(f.filename, new Blob([f.content], { type: f.contentType }), 0);
      notify.success(t("console.money.taxExport.saved", { count: f.rows }));
    } catch (e) {
      toastError(e, t("console.money.taxExport.failed"));
    }
  };
  return Object.assign(run, { isPending: exp.isPending });
}
