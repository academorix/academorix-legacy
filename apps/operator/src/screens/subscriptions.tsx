import type { OperatorSubscription } from "@academorix/api";
import { useOperatorSubscriptions } from "@academorix/api/react";
import { ACADEMY_PLANS, isAcademyPlanId } from "@academorix/domain";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { KPI } from "@heroui-pro/react/kpi";
import { Chip } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { BillingLabel } from "@/components/academy-state";
import { matchesAcademy } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import { billingOf } from "@/lib/lifecycle";
import { Empty, LoadError, Loading, PageHeader, RefreshAction, SearchBox, Toolbar } from "@/ui";

import { CountryReview, hasCountryMismatch } from "./country-review";

/*
 * Subscriptions & revenue (ADR-0015 module 2): MRR / ARR from the plan catalogue (base price
 * only) and each customer academy's plan and Stripe Billing state. Read-only, except resolving
 * a billing-country review (row 20.17) from the Attention column.
 */
export function SubscriptionsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorSubscriptions();
  const [search, setSearch] = useState("");

  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const { summary, subscriptions } = q.data;
  const shown = subscriptions.filter((s) => matchesAcademy(search, s));
  const money = (amountMinor: number) => format.money({ amountMinor, currency: summary.currency });
  const date = (iso: string | null) => (iso ? format.date(iso) : "—");

  const tiles: { id: string; label: string; value: string; hint?: string }[] = [
    { id: "mrr", label: t("ops.subs.mrr"), value: money(summary.mrrMinor) },
    { id: "arr", label: t("ops.subs.arr"), value: money(summary.arrMinor) },
    { id: "paying", label: t("ops.subs.paying"), value: format.number(summary.paying) },
    {
      id: "trialing",
      label: t("ops.subs.trialing"),
      value: format.number(summary.trialing),
      hint: t("ops.subs.trialsEndingSoon", { count: summary.trialsEndingSoon }),
    },
    { id: "pastDue", label: t("ops.subs.pastDue"), value: format.number(summary.pastDue) },
    { id: "cancelling", label: t("ops.subs.cancelling"), value: format.number(summary.cancelling) },
    { id: "readOnly", label: t("ops.subs.readOnly"), value: format.number(summary.readOnly) },
    { id: "churned", label: t("ops.subs.churned"), value: format.number(summary.churned) },
  ];

  const columns: DataGridColumn<OperatorSubscription>[] = [
    {
      id: "name",
      header: t("ops.subs.col.academy"),
      isRowHeader: true,
      cell: (s) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${s.tenantId}`}>
          {s.name}
        </Link>
      ),
    },
    {
      id: "plan",
      header: t("ops.subs.col.plan"),
      cell: (s) => (isAcademyPlanId(s.plan) ? ACADEMY_PLANS[s.plan].name : "—"),
    },
    {
      id: "billingState",
      header: t("ops.billing.label"),
      cell: (s) => <BillingLabel billing={billingOf(s, s)} />,
    },
    {
      id: "interval",
      header: t("ops.subs.col.interval"),
      cell: (s) =>
        s.interval === "month"
          ? t("ops.subs.interval.month")
          : s.interval === "year"
            ? t("ops.subs.interval.year")
            : "—",
    },
    // Stripe's own status code, shown as is (support reads it against the Stripe dashboard).
    {
      id: "billing",
      header: t("ops.subs.col.billing"),
      cell: (s) => <code dir="ltr">{s.billingStatus ?? "—"}</code>,
    },
    { id: "trialEnds", header: t("ops.subs.col.trialEnds"), cell: (s) => date(s.trialEndsAt) },
    { id: "renews", header: t("ops.subs.col.renews"), cell: (s) => date(s.currentPeriodEnd) },
    {
      id: "flags",
      header: t("ops.subs.col.flags"),
      cell: (s) => (
        <div className="flex flex-wrap items-center gap-1">
          {s.cancelAtPeriodEnd ? (
            <Chip color="warning" size="sm" variant="soft">
              <Chip.Label>{t("ops.subs.flag.cancelling")}</Chip.Label>
            </Chip>
          ) : null}
          {s.lastPaymentFailedAt ? (
            <Chip color="danger" size="sm" variant="soft">
              <Chip.Label>{t("ops.subs.flag.paymentFailed")}</Chip.Label>
            </Chip>
          ) : null}
          {hasCountryMismatch(s) ? (
            <CountryReview compact name={s.name} note={s.reviewNote} tenantId={s.tenantId} />
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.subs.note")}
        title={t("ops.subs.title")}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {tiles.map((x) => (
          <KPI key={x.id} className="min-w-0 bg-surface">
            <KPI.Header>
              <KPI.Title className="truncate">{x.label}</KPI.Title>
            </KPI.Header>
            <KPI.Content className="grid-cols-1">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-2xl leading-tight tabular-nums">{x.value}</span>
                {x.hint ? <span className="text-xs text-muted">{x.hint}</span> : null}
              </div>
            </KPI.Content>
          </KPI>
        ))}
      </div>
      <Toolbar>
        <SearchBox label={t("ops.tenants.search")} value={search} onChange={setSearch} />
      </Toolbar>
      {shown.length === 0 ? (
        <Empty>{t("ops.subs.empty")}</Empty>
      ) : (
        <DataGrid<OperatorSubscription>
          aria-label={t("ops.subs.title")}
          columns={columns}
          contentClassName="min-w-[960px]"
          data={shown}
          getRowId={(s) => s.tenantId}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}
