import type { AdminInvoiceRow } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useAdminPaymentPlans } from "@academorix/api/react";
import { formatMoney, type InstalmentStatus } from "@academorix/domain";
import { CircleCheck, CircleExclamation, Clock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ComponentProps } from "react";
import { Link } from "react-router";

import { SummaryTable } from "@/components/platform";
import { ListCutNote } from "@/components/platform/list-cut";
import { useT } from "@/components/i18n/i18n";
import { pathEnabled } from "@/functions/modules.function";

import { formatDate } from "../format";
import { InvoiceChip } from "../status";
import { ErrorNote, RowsSkeleton } from "../ui";
import { familyOf, planFor, planProgress } from "../finance-ops/finance-model";
import { Pill, PlanStatusPill } from "./kit";

type PillSpecLike = Omit<ComponentProps<typeof Pill>, "label">;

/*
 * R1-62, the invoice record's two read-only sections:
 *
 *   InvoicePlanSection    the part-payment (instalment) schedule of this invoice, as the server
 *                         returns it: each instalment with its date, amount and state (icon and word).
 *   InvoiceFamilySection  the household's other invoices (same payer) and what the family still owes
 *                         in all, from the invoice list the screen already holds. The consolidated
 *                         family invoice itself is the guardian-side read (`/commerce/family/invoices`);
 *                         the admin API has no family endpoint, so nothing is summed that the list
 *                         does not return.
 */

const STATE: Record<InstalmentStatus, PillSpecLike> = {
  scheduled: { tone: "default", icon: Clock },
  paid: { tone: "success", icon: CircleCheck },
  overdue: { tone: "danger", icon: CircleExclamation },
  failed: { tone: "danger", icon: CircleExclamation },
};

const STATE_KEY = {
  scheduled: "console.finance.r162.plan.state.scheduled",
  paid: "console.finance.r162.plan.state.paid",
  overdue: "console.finance.r162.plan.state.overdue",
  failed: "console.finance.r162.plan.state.failed",
} as const;

/**
 * Payment plans are the `financeOps` module: while it is off for the academy the server refuses the
 * plans read (ACA-2583), so the section stays out of the way, as the payment-plans page does.
 */
export function InvoicePlanSection({ invoice }: { invoice: AdminInvoiceRow }) {
  return pathEnabled("/commerce/payment-plans") ? <InvoicePlan invoice={invoice} /> : null;
}

function InvoicePlan({ invoice }: { invoice: AdminInvoiceRow }) {
  const t = useT();
  const q = useAdminPaymentPlans();
  // Plans are read with orders.manage; for a role without it the section stays out of the way.
  if (isApiError(q.error, "permission_denied")) return null;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("console.finance.r162.plan.loading")} rows={2} />;
  const plan = planFor(q.data, invoice.id);
  if (!plan) return <p className="type-small text-muted">{t("console.finance.r162.plan.none")}</p>;
  const progress = planProgress(plan);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 type-small">
        <PlanStatusPill status={plan.status} />
        <span className="text-muted">
          {t("console.finance.r162.plan.paidOf", { paid: progress.paid, count: progress.count })}
        </span>
        <span className="text-muted">
          {plan.autopay
            ? t("console.finance.r162.plan.autopayOn")
            : t("console.finance.r162.plan.autopayOff")}
        </span>
      </div>
      <SummaryTable
        caption={t("console.finance.r162.plan.caption", { number: invoice.number })}
        columns={[
          {
            id: "n",
            header: t("console.commerce.plans.schedule.instalment"),
            cell: (i) => `#${i.n}`,
          },
          {
            id: "due",
            header: t("console.commerce.plans.schedule.due"),
            cell: (i) => <span className="type-data">{formatDate(i.dueOn)}</span>,
          },
          {
            id: "amount",
            header: t("console.commerce.plans.schedule.amount"),
            align: "end",
            cell: (i) => <span className="type-data">{formatMoney(i.amount)}</span>,
          },
          {
            id: "state",
            header: t("console.finance.r162.plan.col.state"),
            cell: (i) => <Pill {...STATE[i.status]} label={t(STATE_KEY[i.status])} />,
          },
        ]}
        getRowId={(i) => String(i.n)}
        minWidth={360}
        rows={plan.instalments}
        totals={[
          {
            id: "total",
            label: t("console.commerce.plans.schedule.total"),
            value: formatMoney(plan.total),
            tone: "strong" as const,
          },
        ]}
      />
      <Link
        className="type-small font-medium underline-offset-2 hover:underline"
        to="/commerce/payment-plans"
      >
        {t("console.finance.r162.plan.open")}
      </Link>
    </div>
  );
}

export function InvoiceFamilySection({
  invoice,
  rows,
  onOpen,
}: {
  invoice: AdminInvoiceRow;
  rows: readonly AdminInvoiceRow[];
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const f = familyOf(rows, invoice);
  // At the server's page size "no other invoices" and the sum cover only those rows, and say so
  // (lead verdicts Y5, N1) instead of reading as everything the payer owes.
  if (f.others.length === 0)
    return (
      <div className="space-y-1">
        <p className="type-small text-muted">{t("console.finance.r162.family.none")}</p>
        <ListCutNote cut={f.cut} />
      </div>
    );
  return (
    <div className="space-y-3">
      <p className="type-small">
        {t("console.finance.r162.family.summary", {
          count: f.openCount,
          payer: invoice.payerName,
          amount: formatMoney({ amountMinor: f.openMinor, currency: f.currency }),
        })}
      </p>
      <p className="type-small text-muted">{t("console.money.fu.family.scope")}</p>
      <ListCutNote cut={f.cut} />
      <SummaryTable
        caption={t("console.finance.r162.family.caption", { payer: invoice.payerName })}
        columns={[
          {
            id: "number",
            header: t("console.finance.invoices.col.invoice"),
            cell: (r) => (
              <Button
                aria-label={t("console.finance.r162.family.openInvoice", { number: r.number })}
                className="type-data"
                size="sm"
                variant="ghost"
                onPress={() => onOpen(r.id)}
              >
                {r.number}
              </Button>
            ),
          },
          {
            id: "athlete",
            header: t("console.finance.invoices.col.athlete"),
            cell: (r) => r.athleteName,
          },
          {
            id: "due",
            header: t("console.finance.invoices.col.amountDue"),
            align: "end",
            cell: (r) => <span className="type-data">{formatMoney(r.amountDue)}</span>,
          },
          {
            id: "status",
            header: t("console.finance.invoices.col.status"),
            cell: (r) => <InvoiceChip status={r.status} />,
          },
        ]}
        getRowId={(r) => r.id}
        minWidth={420}
        rows={f.others}
      />
      <Link
        className="type-small font-medium underline-offset-2 hover:underline"
        to={`/finance/invoices?payer=${invoice.payerUserId}`}
      >
        {t("console.finance.r162.family.all")}
      </Link>
    </div>
  );
}
