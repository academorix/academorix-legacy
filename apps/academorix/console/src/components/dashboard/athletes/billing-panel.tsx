import type { AdminInvoiceRow } from "@academorix/api";
import { formatMoney } from "@academorix/domain";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi, moneySum } from "../analytics";
import { formatDate } from "../format";
import { InvoiceChip } from "../status";

/*
 * Billing pieces the athlete's Billing tab and the guardian's Finance tab share: one KPI strip
 * (outstanding · overdue · paid · open count) and one invoice list, over whatever invoices the
 * caller already filtered (by athlete, or by payer).
 */

const OPEN = new Set(["issued", "partially_paid", "overdue"]);

export function InvoiceKpis({ invoices }: { invoices: readonly AdminInvoiceRow[] }) {
  const t = useT();
  const open = invoices.filter((i) => OPEN.has(i.status));
  const overdue = invoices.filter((i) => i.status === "overdue");
  const paid = invoices.filter((i) => i.status === "paid");
  return (
    <KpiStrip label={t("console.people360.billing.kpis")}>
      <MetricKpi
        detail={t("console.finance.invoices.kpi.openCount", { count: open.length })}
        label={t("console.finance.invoices.kpi.outstanding")}
        {...moneySum(open.map((i) => i.amountDue))}
      />
      <MetricKpi
        detail={
          overdue.length
            ? t("console.finance.invoices.kpi.pastDue", { count: overdue.length })
            : t("console.finance.invoices.kpi.nothingOverdue")
        }
        label={t("console.finance.invoices.kpi.overdue")}
        tone={overdue.length ? "danger" : undefined}
        {...moneySum(overdue.map((i) => i.amountDue))}
      />
      <MetricKpi
        detail={t("console.finance.invoices.kpi.paidCount", { count: paid.length })}
        label={t("console.finance.invoices.kpi.collected")}
        {...moneySum(paid.map((i) => i.total))}
      />
    </KpiStrip>
  );
}

export function InvoiceRows({ invoices }: { invoices: readonly AdminInvoiceRow[] }) {
  const t = useT();
  return (
    <ul className="divide-y divide-separator rounded-surface border border-separator">
      {invoices.map((i) => (
        <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <span className="min-w-0">
            <span className="type-data block type-small font-medium">{i.number}</span>
            <span className="type-small text-muted">
              {t("console.athletes.profile.billing.issuedDue", {
                issued: formatDate(i.issuedOn),
                due: formatDate(i.dueOn),
              })}{" "}
              · {i.athleteName} · {i.payerName}
            </span>
          </span>
          <span className="flex items-center gap-2">
            <span className="type-data type-small">{formatMoney(i.total)}</span>
            <InvoiceChip status={i.status} />
          </span>
        </li>
      ))}
    </ul>
  );
}
