import { notify, Notice, ResourceKpis, SummaryTable } from "@/components/platform";
import {
  newIdempotencyKey,
  type AdminInvoiceRow,
  type DunningRow,
  type PaymentPlanView,
} from "@academorix/api";
import {
  useAdminDunning,
  useAdminInvoices,
  useAdminPaymentPlans,
  useCancelPaymentPlans,
  useCommerceSettings,
  useCreatePaymentPlan,
} from "@academorix/api/react";
import {
  formatMoney,
  scheduleInstalments,
  type Id,
  type PaymentPlanId,
  type PaymentPlanStatus,
} from "@academorix/domain";
import { CircleXmark } from "@gravity-ui/icons";
import { ProgressBar } from "@heroui/react";
import { useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import {
  DUNNING_STAGE,
  humanize,
  money,
  MoneyText,
  NoAccess,
  Pill,
  PLAN_STATUS,
  PlanStatusPill,
  useCommerceCan,
  useCommerceLabels,
  useCommerceToasts,
} from "./kit";
import { PageTabs } from "../layout";
import { fieldHelp } from "../help/registry";
import { academyToday } from "../datetime";

/*
 * /payment-plans — instalment plans (paid / total, next due, status) and a Dunning tab
 * (each overdue invoice's stage, days overdue and next step from the dunning policy).
 * /payment-plans/new — split an open invoice into 2–N instalments (the schedule is
 * previewed with the same `scheduleInstalments` the server uses). Bulk cancel.
 */

const PLAN_STATUSES = Object.keys(PLAN_STATUS) as PaymentPlanStatus[];

function Progress({ plan }: { plan: PaymentPlanView }) {
  const t = useT();
  const total = plan.total.amountMinor || 1;
  const pct = Math.round((plan.paidMinor / total) * 100);
  const paidCount = plan.instalments.filter((i) => i.status === "paid").length;
  return (
    <div className="min-w-[140px] space-y-1">
      <ProgressBar
        aria-label={t("console.commerce.plans.percentPaid", { pct })}
        size="sm"
        value={pct}
      >
        <ProgressBar.Track>
          <ProgressBar.Fill />
        </ProgressBar.Track>
      </ProgressBar>
      <span className="type-small type-data text-muted">
        {money({ amountMinor: plan.paidMinor, currency: plan.total.currency })} /{" "}
        {money(plan.total)} · {paidCount}/{plan.instalments.length}
      </span>
    </div>
  );
}

function usePlanColumns() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<PaymentPlanView>[]>(
    () => [
      {
        id: "payer",
        header: t("console.commerce.plans.col.payer"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.payer.name,
        cell: (r) => (
          <span>
            <span className="block font-semibold">{r.payer.name}</span>
            <span className="type-small block max-w-[240px] truncate text-muted">
              {r.description}
            </span>
          </span>
        ),
      },
      {
        id: "invoice",
        header: t("console.commerce.plans.col.invoice"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.invoiceNumber ?? "",
        cell: (r) => <span className="type-data">{r.invoiceNumber ?? "—"}</span>,
      },
      {
        id: "progress",
        header: t("console.commerce.plans.col.paid"),
        sortable: true,
        card: "field",
        value: (r) => r.paidMinor / (r.total.amountMinor || 1),
        cell: (r) => <Progress plan={r} />,
      },
      {
        id: "next",
        header: t("console.commerce.plans.col.nextDue"),
        sortable: true,
        card: "field",
        value: (r) => r.nextDue?.dueOn ?? "",
        cell: (r) =>
          r.nextDue ? (
            <span className="type-data">
              {formatDate(r.nextDue.dueOn)} · {money(r.nextDue.amount)}
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "autopay",
        header: t("console.commerce.plans.col.autopay"),
        value: (r) =>
          r.autopay ? t("console.commerce.plans.on") : t("console.commerce.plans.off"),
      },
      {
        id: "status",
        header: t("console.commerce.plans.col.status"),
        sortable: true,
        card: "status",
        value: (r) => L.planStatus(r.status),
        cell: (r) => <PlanStatusPill status={r.status} />,
      },
    ],
    [t, L],
  );
}

function useDunningColumns() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<DunningRow>[]>(
    () => [
      {
        id: "invoice",
        header: t("console.commerce.plans.col.invoice"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.invoiceNumber,
        cell: (r) => <span className="type-data font-semibold">{r.invoiceNumber}</span>,
      },
      {
        id: "payer",
        header: t("console.commerce.plans.col.payer"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.payer.name,
      },
      {
        id: "athlete",
        header: t("console.commerce.plans.col.athlete"),
        sortable: true,
        value: (r) => r.athleteName,
      },
      {
        id: "due",
        header: t("console.commerce.plans.col.amountDue"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.amountDue.amountMinor,
        cell: (r) => <MoneyText value={r.amountDue} />,
      },
      {
        id: "overdue",
        header: t("console.commerce.plans.col.daysOverdue"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.state.daysOverdue,
        cell: (r) => <span className="type-data">{r.state.daysOverdue}</span>,
      },
      {
        id: "stage",
        header: t("console.commerce.plans.col.stage"),
        sortable: true,
        card: "status",
        value: (r) => L.dunningStage(r.state.stage),
        cell: (r) => (
          <Pill {...DUNNING_STAGE[r.state.stage]} label={L.dunningStage(r.state.stage)} />
        ),
      },
      {
        id: "next",
        header: t("console.commerce.plans.col.nextStep"),
        value: (r) => (r.state.next ? `${r.state.next.action} ${r.state.next.on}` : ""),
        cell: (r) =>
          r.state.next ? (
            <span>
              {t.dynamic(
                `console.commerce.plans.action.${r.state.next.action.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase())}`,
                humanize(r.state.next.action),
              )}{" "}
              <span className="type-data text-muted">· {formatDate(r.state.next.on)}</span>
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "autopay",
        header: t("console.commerce.plans.col.autopay"),
        value: (r) =>
          r.autopay ? t("console.commerce.plans.on") : t("console.commerce.plans.off"),
      },
    ],
    [t, L],
  );
}

export function PaymentPlansView() {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const planColumns = usePlanColumns();
  const dunningColumns = useDunningColumns();
  const navigate = useNavigate();
  const read = useCommerceCan("orders.manage");
  const manage = useCommerceCan("payment_plans.manage");
  // Instalment plans are a schedule only for now (money audit J-L4): the server says whether they
  // may be offered, and refuses creation while they may not.
  const instalmentsOn = useCommerceSettings().data?.can.instalments !== false;
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "dunning" ? "dunning" : "plans";
  const plansQ = useAdminPaymentPlans();
  const dunningQ = useAdminDunning();
  const plans = useResource<PaymentPlanView>({
    noun: "plan",
    plural: "plans",
    module: "M7",
    list: plansQ,
  });
  const dunning = useResource<DunningRow>({
    noun: "invoice",
    plural: "invoices",
    module: "M7",
    list: dunningQ,
  });
  const cancel = useCancelPaymentPlans();

  if (!read.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M7" status="live" title={t("console.commerce.plans.title")} />
        <NoAccess what={t("console.commerce.plans.noAccessWhat")} />
      </div>
    );

  const bulkActions: BulkAction<PaymentPlanView>[] = manage.can
    ? [
        {
          id: "cancel",
          label: t("console.commerce.plans.cancel"),
          tone: "danger",
          icon: <CircleXmark aria-hidden className="size-4" />,
          onAction: (rows) =>
            runBulk(
              () => cancel.mutateAsync({ planIds: rows.map((r) => r.id as PaymentPlanId) }),
              "cancelled",
            ),
          confirm: (rows) => ({
            title: t("console.commerce.plans.cancelConfirm.title", { count: rows.length }),
            body: t("console.commerce.plans.cancelConfirm.body"),
            confirmLabel: t("console.commerce.plans.cancelConfirm.confirm"),
          }),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={tab === "plans" ? plans.rows?.length : dunning.rows?.length}
        description={t("console.commerce.plans.description")}
        module="M7"
        primary={
          manage.can && instalmentsOn
            ? {
                label: t("console.commerce.plans.new"),
                module: "M7",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        status="live"
        title={t("console.commerce.plans.title")}
      />
      {!instalmentsOn ? (
        <Notice
          data-testid="instalments-unavailable"
          kind="info"
          title={t("console.money.instalments.offTitle")}
        >
          {t("console.money.instalments.offBody")}
        </Notice>
      ) : null}
      <PageTabs
        ariaLabel={t("console.commerce.plans.tabs")}
        value={tab}
        onChange={(k) => setParams(k === "dunning" ? { tab: "dunning" } : {}, { replace: true })}
        tabs={[
          { id: "plans", label: t("console.commerce.plans.tab.plans") },
          {
            id: "dunning",
            label: (
              <>
                {t("console.commerce.plans.tab.dunning")}{" "}
                {dunning.rows?.length ? (
                  <span className="ms-1 tabular-nums text-muted">{dunning.rows.length}</span>
                ) : null}
              </>
            ),
          },
        ]}
      >
        <PageTabs.Panel className="space-y-4 pt-4" id="plans">
          <ResourceKpis
            items={[
              { id: "total", label: t("console.commerce.plans.kpi.total"), value: (r) => r.length },
              {
                id: "active",
                label: t("console.commerce.plans.kpi.active"),
                value: (r) => r.filter((x) => x.status === "active").length,
              },
              {
                id: "defaulted",
                label: t("console.commerce.plans.kpi.defaulted"),
                warn: "danger",
                value: (r) => r.filter((x) => x.status === "defaulted").length,
              },
              {
                id: "outstanding",
                label: t("console.commerce.plans.kpi.outstanding"),
                money: (r) =>
                  r
                    .filter((x) => x.status === "active" || x.status === "defaulted")
                    .map((x) => ({
                      amountMinor: x.total.amountMinor - x.paidMinor,
                      currency: x.total.currency,
                    })),
              },
            ]}
            label={t("console.commerce.plans.kpi.label")}
            rows={plans.rows}
          />
          <ResourceTable
            ariaLabel={t("console.commerce.plans.title")}
            bulkActions={bulkActions}
            columns={planColumns}
            csvFilename="payment-plans"
            empty={{
              title: t("console.commerce.plans.empty.title"),
              description: t("console.commerce.plans.empty.description"),
              pictogram: "invoice",
            }}
            filters={[
              {
                id: "status",
                label: t("console.commerce.plans.col.status"),
                allLabel: t("console.commerce.plans.filter.allStatuses"),
                options: PLAN_STATUSES.map((s) => ({ id: s, label: L.planStatus(s) })),
                match: (r, v) => r.status === v,
              },
            ]}
            getRowId={(r) => r.id}
            initialSort={{ column: "next", direction: "ascending" }}
            resource={plans}
            searchPlaceholder={t("console.commerce.plans.search")}
            selectable={manage.can}
          />
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="dunning">
          <ResourceTable
            ariaLabel={t("console.commerce.plans.tab.dunning")}
            columns={dunningColumns}
            csvFilename="dunning"
            empty={{
              title: t("console.commerce.plans.dunningEmpty"),
              description: t("console.commerce.plans.dunningEmptyWhy"),
              illustration: "pennant-win",
            }}
            filters={[
              {
                id: "stage",
                label: t("console.commerce.plans.col.stage"),
                allLabel: t("console.commerce.plans.filter.anyStage"),
                options: (Object.keys(DUNNING_STAGE) as (keyof typeof DUNNING_STAGE)[]).map(
                  (s) => ({ id: s, label: L.dunningStage(s) }),
                ),
                match: (r, v) => r.state.stage === v,
              },
            ]}
            getRowId={(r) => r.invoiceId}
            initialSort={{ column: "overdue", direction: "descending" }}
            resource={dunning}
            searchPlaceholder={t("console.commerce.plans.dunningSearch")}
            // No selection (ACA-1221): dunning is money, never done in bulk.
            selectable={false}
          />
        </PageTabs.Panel>
      </PageTabs>
    </div>
  );
}

// --- create -----------------------------------------------------------------------------------

interface PlanValues {
  [k: string]: unknown;
  invoiceId: string | null;
  count: number | null;
  firstDueOn: string | null;
  interval: string;
  autopay: boolean;
  promoCode: string;
  idempotencyKey: string;
}

interface PlanData {
  invoices: readonly AdminInvoiceRow[];
  maxInstalments: number;
}

const OPEN = new Set(["issued", "partially_paid", "overdue"]);
const today = () => academyToday();

function Schedule({ values, data }: { values: PlanValues; data: PlanData }) {
  const t = useT();
  const inv = data.invoices.find((i) => i.id === values.invoiceId);
  if (!inv || !values.count || !values.firstDueOn || values.count < 2 || values.count > 12)
    return <p className="type-small text-muted">{t("console.commerce.plans.schedule.empty")}</p>;
  let rows;
  try {
    rows = scheduleInstalments(
      inv.amountDue,
      values.count,
      values.firstDueOn,
      values.interval === "biweekly" ? "biweekly" : "monthly",
    );
  } catch {
    return null;
  }
  return (
    <div className="space-y-1">
      <p className="type-label text-muted">{t("console.commerce.plans.schedule.caption")}</p>
      <SummaryTable
        caption={t("console.commerce.plans.schedule.caption")}
        columns={[
          {
            id: "n",
            header: t("console.commerce.plans.schedule.instalment"),
            cell: (r) => `#${r.n}`,
          },
          {
            id: "due",
            header: t("console.commerce.plans.schedule.due"),
            cell: (r) => formatDate(r.dueOn),
          },
          {
            id: "amount",
            header: t("console.commerce.plans.schedule.amount"),
            align: "end",
            cell: (r) => money(r.amount),
          },
        ]}
        getRowId={(r) => String(r.n)}
        minWidth={320}
        rows={rows}
        totals={[
          {
            id: "total",
            label: t("console.commerce.plans.schedule.total"),
            value: money(inv.amountDue),
            tone: "strong",
          },
        ]}
      />
    </div>
  );
}

function usePlanFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<PlanValues, PlanData>({
        id: "commerce.payment-plan",
        resource: "payment-plans",
        tier: "drawer",
        module: "M7",
        title: t("console.commerce.plans.flow.title"),
        description: t("console.commerce.plans.flow.description"),
        submitLabel: t("console.commerce.plans.flow.submit"),
        review: true,
        draft: false,
        initialValues: () => ({
          invoiceId: null,
          count: 3,
          firstDueOn: null,
          interval: "monthly",
          autopay: true,
          promoCode: "",
          idempotencyKey: newIdempotencyKey(),
        }),
        steps: [
          {
            id: "plan",
            title: t("console.commerce.plans.flow.step"),
            fields: (d) => [
              {
                name: "invoiceId",
                label: t("console.commerce.plans.field.invoice"),
                kind: "select",
                required: true,
                wide: true,
                options: d.invoices.map((i) => ({
                  id: i.id,
                  label: `${i.number} · ${i.payerName} · ${t("console.commerce.plans.field.invoiceDue", { amount: formatMoney(i.amountDue), date: i.dueOn })}`,
                })),
              },
              {
                name: "count",
                help: fieldHelp("paymentPlan", "count"),
                label: t("console.commerce.plans.field.count"),
                kind: "number",
                min: 2,
                max: d.maxInstalments,
                required: true,
              },
              {
                name: "interval",
                label: t("console.commerce.plans.field.every"),
                kind: "select",
                required: true,
                options: [
                  { id: "monthly", label: t("console.commerce.plans.field.month") },
                  { id: "biweekly", label: t("console.commerce.plans.field.twoWeeks") },
                ],
              },
              {
                name: "firstDueOn",
                help: fieldHelp("paymentPlan", "firstDueOn"),
                label: t("console.commerce.plans.field.firstDue"),
                kind: "date",
                required: true,
              },
              {
                name: "autopay",
                help: fieldHelp("paymentPlan", "autopay"),
                label: t("console.commerce.plans.field.autopay"),
                kind: "switch",
                description: t("console.commerce.plans.field.autopayHint"),
              },
              {
                name: "promoCode",
                label: t("console.commerce.plans.field.promoCode"),
                kind: "text",
                description: t("console.commerce.plans.field.promoCodeHint"),
              },
            ],
            render: ({ values, data }) => <Schedule data={data} values={values} />,
            validate: (v): Record<string, string> =>
              v.firstDueOn && v.firstDueOn < today()
                ? { firstDueOn: t("console.commerce.plans.error.firstDuePast") }
                : {},
            summarize: (v, d) => {
              const inv = d.invoices.find((i) => i.id === v.invoiceId);
              if (!inv || !v.count || !v.firstDueOn) return [];
              try {
                const rows = scheduleInstalments(
                  inv.amountDue,
                  v.count,
                  v.firstDueOn,
                  v.interval === "biweekly" ? "biweekly" : "monthly",
                );
                return [
                  {
                    label: t("console.commerce.plans.schedule.label"),
                    value: rows.map((r) => `${r.dueOn}: ${formatMoney(r.amount)}`).join(" · "),
                  },
                ];
              } catch {
                return [];
              }
            },
          },
        ],
      }),
    [t],
  );
}

export function PaymentPlanCreateRoute() {
  const t = useT();
  const planFlow = usePlanFlow();
  const invoices = useAdminInvoices();
  const settings = useCommerceSettings();
  const create = useCreatePaymentPlan();
  const navigate = useNavigate();
  // Not offered (the server's answer): back to the list, which says why.
  useEffect(() => {
    if (settings.data?.can.instalments === false)
      void navigate("/commerce/payment-plans", { replace: true });
  }, [settings.data?.can.instalments, navigate]);
  const data =
    invoices.data && settings.data
      ? {
          invoices: invoices.data.filter((i) => OPEN.has(i.status) && i.amountDue.amountMinor > 0),
          maxInstalments: settings.data.maxInstalments,
        }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={planFlow}
      onSubmit={async (v) => {
        const p = await create.mutateAsync({
          invoiceId: v.invoiceId as Id<"invoice">,
          count: v.count!,
          firstDueOn: v.firstDueOn!,
          interval: v.interval === "biweekly" ? "biweekly" : "monthly",
          autopay: v.autopay,
          promoCode: v.promoCode.trim() || undefined,
          idempotencyKey: v.idempotencyKey,
        });
        notify.success(t("console.commerce.plans.toast.created"), {
          description: t("console.commerce.plans.toast.createdDescription", {
            count: p.instalments.length,
            payer: p.payer.name,
          }),
        });
      }}
    />
  );
}
