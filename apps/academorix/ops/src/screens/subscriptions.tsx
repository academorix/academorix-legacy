import type { OperatorSubscription } from "@academorix/api";
import { useOperatorSubscriptions } from "@academorix/api/react";
import { ACADEMY_PLANS, isAcademyPlanId } from "@academorix/domain";
import { CircleMinus, CreditCard } from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { useState } from "react";
import { Link } from "react-router";

import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { BillingLabel } from "@/components/academy-state/academy-state";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { matchesAcademy } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import { billingOf } from "@/functions/lifecycle.function";
import { LoadError, Loading } from "@/components/ui";

import { CountryReview, hasCountryMismatch } from "./country-review";

type I18n = ReturnType<typeof useI18n>;

/** The subscriptions grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function subscriptionColumns({
  t,
  format,
}: Pick<I18n, "t" | "format">): DataGridColumn<OperatorSubscription>[] {
  const date = (iso: string | null) => (iso ? format.date(iso) : "—");

  return [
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
            <ToneChip icon={CircleMinus} label={t("ops.subs.flag.cancelling")} tone="warning" />
          ) : null}
          {s.lastPaymentFailedAt ? (
            <ToneChip icon={CreditCard} label={t("ops.subs.flag.paymentFailed")} tone="danger" />
          ) : null}
          {hasCountryMismatch(s) ? (
            <CountryReview compact name={s.name} note={s.reviewNote} tenantId={s.tenantId} />
          ) : null}
        </div>
      ),
    },
  ];
}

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

  const columns = subscriptionColumns({ t, format });

  return (
    <ListScreen
      description={t("ops.subs.note")}
      emptyText={t("ops.subs.empty")}
      isEmpty={shown.length === 0}
      kpis={
        <KpiTiles>
          {tiles.map((x) => (
            <KpiTile key={x.id} hint={x.hint} label={x.label} value={x.value} />
          ))}
        </KpiTiles>
      }
      query={q}
      search={{ label: t("ops.tenants.search"), value: search, onChange: setSearch }}
      title={t("ops.subs.title")}
    >
      <OpsGrid<OperatorSubscription>
        aria-label={t("ops.subs.title")}
        columns={columns}
        contentClassName="min-w-[960px]"
        data={shown}
        getRowId={(s) => s.tenantId}
      />
    </ListScreen>
  );
}
