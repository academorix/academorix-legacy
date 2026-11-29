import { PageState } from "@/components/platform/page-states";
import { useConnectBalance, useConnectPayouts, useReport } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { classifyError, isSecondFactorRequired } from "@/components/platform/errors";
import { Kpi, KpiGroup, type KpiState } from "@/components/platform/kpi";
import { openSecurityPrompt } from "@/components/platform/security-prompt";
import { MONO } from "@/components/platform/figure";
import { useI18n } from "@/components/i18n/i18n";

import { Panel } from "../ui";
import { nextPayoutsByCurrency, worstOverdue } from "./finance-home-model";

/*
 * Finance home widgets that read beyond the finance stats (R1-20): the money on its way to the
 * bank, and the worst overdue invoices. A figure the server does not serve says "not available"
 * and why; it is never filled in.
 */

const link = "type-small text-link underline-offset-4 hover:underline";

/** The state a failed read draws on a KPI: a refusal is "no access", anything else "failed". */
const failedState = (e: unknown): KpiState =>
  classifyError(e) === "permission" ? "no-access" : "failed";

/**
 * Balance and next payout, from the merchant wallet and the connected account's payouts (the
 * balance read, M1). What the server returns is shown; what it does not return says "not
 * available".
 */
export function PayoutWidget() {
  const { t, format } = useI18n();
  const balance = useConnectBalance();
  const payouts = useConnectPayouts();
  // Every currency the wallet holds, not the first only.
  const wallets = balance.data?.balances ?? [];
  const nexts = payouts.data ? nextPayoutsByCurrency(payouts.data.payouts) : [];
  const next = nexts[0] ?? null;
  const money = (minor: number, currency: string) => format.money({ amountMinor: minor, currency });
  const label = t("console.home.finance.payout.label");
  return (
    <Panel
      action={
        <Link className={link} to="/settings/payments">
          {t("console.home.finance.payout.open")}
        </Link>
      }
      title={t("console.home.finance.payout.title")}
    >
      <KpiGroup label={label}>
        <Kpi
          emptyNote={t("console.home.finance.payout.noBalance")}
          label={t("console.home.finance.payout.balance")}
          state={
            balance.isPending
              ? "loading"
              : balance.isError
                ? failedState(balance.error)
                : wallets.length
                  ? "ready"
                  : "empty"
          }
          value={
            wallets.length
              ? wallets.map((w) => money(w.balanceMinor, w.currency)).join(" · ")
              : null
          }
          onRetry={() => void balance.refetch()}
        />
        <Kpi
          detail={
            next && nexts.length === 1
              ? t("console.home.finance.payout.arrives", {
                  date: format.date(next.arrivalDate, { dateStyle: "medium" }),
                })
              : undefined
          }
          emptyNote={
            payouts.data && payouts.data.status.state !== "active"
              ? t("console.home.finance.payout.afterSetup")
              : t("console.home.finance.payout.none")
          }
          label={t("console.home.finance.payout.next")}
          state={
            payouts.isPending
              ? "loading"
              : payouts.isError
                ? failedState(payouts.error)
                : next
                  ? "ready"
                  : "empty"
          }
          value={
            nexts.length
              ? nexts.map((n) => money(n.amount.amountMinor, n.amount.currency)).join(" · ")
              : null
          }
          onRetry={() => void payouts.refetch()}
        />
      </KpiGroup>
      {isSecondFactorRequired(balance.error) || isSecondFactorRequired(payouts.error) ? (
        // A retry cannot succeed without a second factor: offer the enrolment instead.
        <div className="flex flex-wrap items-center gap-3 pt-3" role="status">
          <p className="type-small m-0 text-muted">{t("console.error.secondFactor.body")}</p>
          <Button size="sm" variant="primary" onPress={openSecurityPrompt}>
            {t("console.error.secondFactor.setUp")}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

/** The longest-overdue invoices, from the arrears report (needs `reports.finance`). */
export function WorstOverdueWidget() {
  const { t, format } = useI18n();
  const q = useReport({ key: "arrears", filters: { period: "month" } });
  const data = q.data?.data.key === "arrears" ? q.data.data : null;
  const payers = new Map(data?.payers.map((p) => [p.payerUserId as string, p.payerName]) ?? []);
  const rows = data ? worstOverdue(data.ageing.lines, 5) : [];
  return (
    <Panel
      action={
        <Link className={link} to="/reports/arrears">
          {t("console.home.finance.worst.open")}
        </Link>
      }
      bodyClassName="pb-2"
      title={t("console.home.finance.worst.title")}
    >
      <PageState error={q.error} isPending={!data} onRetry={() => void q.refetch()}>
        {data ? (
          rows.length ? (
            <ul className="divide-y divide-separator">
              {rows.map((l) => (
                <li
                  key={l.invoiceId}
                  className="flex min-h-11 items-center justify-between gap-3 py-2"
                >
                  <span className="min-w-0">
                    <Link
                      className={`block truncate font-medium underline-offset-4 hover:underline ${MONO}`}
                      to="/finance/invoices"
                    >
                      {l.number}
                    </Link>
                    <span className="type-small block truncate text-muted">
                      {payers.get(l.payerUserId as string) ?? t("console.home.finance.worst.payer")}
                      {" · "}
                      {t("console.home.finance.worst.days", { count: l.daysOverdue })}
                    </span>
                  </span>
                  <span className="type-data shrink-0">
                    {format.money({
                      amountMinor: l.amountDueMinor,
                      currency: data.ageing.currency,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              className="py-6"
              title={t("console.analytics.finance.nothingOverdue")}
              why={t("console.home.finance.worst.noneWhy")}
            />
          )
        ) : null}
      </PageState>
    </Panel>
  );
}
