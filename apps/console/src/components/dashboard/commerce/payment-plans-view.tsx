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
import { ProgressBar, Tabs, toast } from "@heroui/react";
import { useNavigate, useSearchParams } from "react-router";

import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { plural } from "../labels";
import {
  DUNNING_STAGE,
  humanize,
  money,
  MoneyText,
  NoAccess,
  Pill,
  PLAN_STATUS,
  PlanStatusPill,
  runBulk,
  useCommerceCan,
} from "./kit";

/*
 * /payment-plans — instalment plans (paid / total, next due, status) and a Dunning tab
 * (each overdue invoice's stage, days overdue and next step from the dunning policy).
 * /payment-plans/new — split an open invoice into 2–N instalments (the schedule is
 * previewed with the same `scheduleInstalments` the server uses). Bulk cancel.
 */

const PLAN_STATUSES = Object.keys(PLAN_STATUS) as PaymentPlanStatus[];

function Progress({ plan }: { plan: PaymentPlanView }) {
  const total = plan.total.amountMinor || 1;
  const pct = Math.round((plan.paidMinor / total) * 100);
  const paidCount = plan.instalments.filter((i) => i.status === "paid").length;
  return (
    <div className="min-w-[140px] space-y-1">
      <ProgressBar aria-label={`${pct}% paid`} size="sm" value={pct}>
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

const PLAN_COLUMNS: readonly ResourceColumn<PaymentPlanView>[] = [
  {
    id: "payer",
    header: "Payer",
    isPrimary: true,
    sortable: true,
    value: (r) => r.payer.name,
    cell: (r) => (
      <span>
        <span className="block font-semibold">{r.payer.name}</span>
        <span className="type-small block max-w-[240px] truncate text-muted">{r.description}</span>
      </span>
    ),
  },
  {
    id: "invoice",
    header: "Invoice",
    sortable: true,
    card: "subtitle",
    value: (r) => r.invoiceNumber ?? "",
    cell: (r) => <span className="type-data">{r.invoiceNumber ?? "—"}</span>,
  },
  {
    id: "progress",
    header: "Paid",
    sortable: true,
    card: "field",
    value: (r) => r.paidMinor / (r.total.amountMinor || 1),
    cell: (r) => <Progress plan={r} />,
  },
  {
    id: "next",
    header: "Next due",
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
  { id: "autopay", header: "Autopay", value: (r) => (r.autopay ? "On" : "Off") },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => PLAN_STATUS[r.status].label,
    cell: (r) => <PlanStatusPill status={r.status} />,
  },
];

const DUNNING_COLUMNS: readonly ResourceColumn<DunningRow>[] = [
  {
    id: "invoice",
    header: "Invoice",
    isPrimary: true,
    sortable: true,
    value: (r) => r.invoiceNumber,
    cell: (r) => <span className="type-data font-semibold">{r.invoiceNumber}</span>,
  },
  { id: "payer", header: "Payer", sortable: true, card: "subtitle", value: (r) => r.payer.name },
  { id: "athlete", header: "Athlete", sortable: true, value: (r) => r.athleteName },
  {
    id: "due",
    header: "Amount due",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.amountDue.amountMinor,
    cell: (r) => <MoneyText value={r.amountDue} />,
  },
  {
    id: "overdue",
    header: "Days overdue",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.state.daysOverdue,
    cell: (r) => <span className="type-data">{r.state.daysOverdue}</span>,
  },
  {
    id: "stage",
    header: "Stage",
    sortable: true,
    card: "status",
    value: (r) => DUNNING_STAGE[r.state.stage].label,
    cell: (r) => <Pill {...DUNNING_STAGE[r.state.stage]} />,
  },
  {
    id: "next",
    header: "Next step",
    value: (r) => (r.state.next ? `${r.state.next.action} ${r.state.next.on}` : ""),
    cell: (r) =>
      r.state.next ? (
        <span>
          {humanize(r.state.next.action)}{" "}
          <span className="type-data text-muted">· {formatDate(r.state.next.on)}</span>
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  { id: "autopay", header: "Autopay", value: (r) => (r.autopay ? "On" : "Off") },
];

export function PaymentPlansView() {
  const navigate = useNavigate();
  const read = useCommerceCan("orders.manage");
  const manage = useCommerceCan("payment_plans.manage");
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
        <ResourcePageHeader module="M7" status="live" title="Payment plans" />
        <NoAccess what="payment plans" />
      </div>
    );

  const bulkActions: BulkAction<PaymentPlanView>[] = manage.can
    ? [
        {
          id: "cancel",
          label: "Cancel plan",
          tone: "danger",
          icon: <CircleXmark aria-hidden className="size-4" />,
          onAction: (rows) =>
            runBulk(
              () => cancel.mutateAsync({ planIds: rows.map((r) => r.id as PaymentPlanId) }),
              "cancelled",
            ),
          confirm: (rows) => ({
            title: `Cancel ${plural(rows.length, "plan")}?`,
            body: "Unpaid instalments are dropped and the invoice balance falls due as normal. Paid instalments stay paid.",
            confirmLabel: "Cancel plans",
          }),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={tab === "plans" ? plans.rows?.length : dunning.rows?.length}
        description="Split an invoice into instalments, and follow overdue invoices through reminders, card retries and suspension."
        module="M7"
        primary={
          manage.can
            ? { label: "New plan", module: "M7", onPress: () => void navigate("new") }
            : undefined
        }
        status="live"
        title="Payment plans"
      />
      <Tabs
        selectedKey={tab}
        onSelectionChange={(k) =>
          setParams(k === "dunning" ? { tab: "dunning" } : {}, { replace: true })
        }
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label="Payment plan views">
            <Tabs.Tab id="plans">
              Plans
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="dunning">
              Dunning{" "}
              {dunning.rows?.length ? (
                <span className="ms-1 tabular-nums text-muted">{dunning.rows.length}</span>
              ) : null}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="pt-4" id="plans">
          <ResourceTable
            ariaLabel="Payment plans"
            bulkActions={bulkActions}
            columns={PLAN_COLUMNS}
            csvFilename="payment-plans"
            empty={{
              title: "No payment plans",
              description: "Split a large invoice into monthly or fortnightly instalments.",
              pictogram: "invoice",
            }}
            filters={[
              {
                id: "status",
                label: "Status",
                allLabel: "All statuses",
                options: PLAN_STATUSES.map((s) => ({ id: s, label: PLAN_STATUS[s].label })),
                match: (r, v) => r.status === v,
              },
            ]}
            getRowId={(r) => r.id}
            initialSort={{ column: "next", direction: "ascending" }}
            resource={plans}
            searchPlaceholder="Payer, invoice or description"
            selectable={manage.can}
          />
        </Tabs.Panel>
        <Tabs.Panel className="pt-4" id="dunning">
          <ResourceTable
            ariaLabel="Dunning"
            columns={DUNNING_COLUMNS}
            csvFilename="dunning"
            empty={{ title: "Nothing overdue", pictogram: "invoice" }}
            filters={[
              {
                id: "stage",
                label: "Stage",
                allLabel: "Any stage",
                options: (Object.keys(DUNNING_STAGE) as (keyof typeof DUNNING_STAGE)[]).map(
                  (s) => ({ id: s, label: DUNNING_STAGE[s].label }),
                ),
                match: (r, v) => r.state.stage === v,
              },
            ]}
            getRowId={(r) => r.invoiceId}
            initialSort={{ column: "overdue", direction: "descending" }}
            resource={dunning}
            searchPlaceholder="Invoice, payer or athlete"
            selectable={false}
          />
        </Tabs.Panel>
      </Tabs>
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
  idempotencyKey: string;
}

interface PlanData {
  invoices: readonly AdminInvoiceRow[];
  maxInstalments: number;
}

const OPEN = new Set(["issued", "partially_paid", "overdue"]);

function Schedule({ values, data }: { values: PlanValues; data: PlanData }) {
  const inv = data.invoices.find((i) => i.id === values.invoiceId);
  if (!inv || !values.count || !values.firstDueOn || values.count < 2 || values.count > 12)
    return (
      <p className="type-small text-muted">
        Choose an invoice, a count and a first due date to see the schedule.
      </p>
    );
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
    <table className="w-full text-sm">
      <caption className="type-label pb-1 text-start text-muted">Schedule preview</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Instalment</th>
          <th scope="col">Due</th>
          <th scope="col">Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.n} className="border-t border-separator">
            <th className="py-1.5 text-start font-normal" scope="row">
              #{r.n}
            </th>
            <td className="type-data py-1.5">{formatDate(r.dueOn)}</td>
            <td className="type-data py-1.5 text-end">{money(r.amount)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-separator font-semibold">
          <th className="py-1.5 text-start" colSpan={2} scope="row">
            Total
          </th>
          <td className="type-data py-1.5 text-end">{money(inv.amountDue)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

const planFlow = defineCreateFlow<PlanValues, PlanData>({
  id: "commerce.payment-plan",
  resource: "payment-plans",
  tier: "drawer",
  module: "M7",
  title: "New payment plan",
  description: "Split what's due on an open invoice into instalments.",
  submitLabel: "Create plan",
  review: true,
  draft: false,
  initialValues: () => ({
    invoiceId: null,
    count: 3,
    firstDueOn: null,
    interval: "monthly",
    autopay: true,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "plan",
      title: "Plan",
      fields: (d) => [
        {
          name: "invoiceId",
          label: "Open invoice",
          kind: "select",
          required: true,
          wide: true,
          options: d.invoices.map((i) => ({
            id: i.id,
            label: `${i.number} · ${i.payerName} · ${formatMoney(i.amountDue)} due ${i.dueOn}`,
          })),
        },
        {
          name: "count",
          label: "Instalments",
          kind: "number",
          min: 2,
          max: d.maxInstalments,
          required: true,
        },
        {
          name: "interval",
          label: "Every",
          kind: "select",
          required: true,
          options: [
            { id: "monthly", label: "Month" },
            { id: "biweekly", label: "Two weeks" },
          ],
        },
        { name: "firstDueOn", label: "First due", kind: "date", required: true },
        {
          name: "autopay",
          label: "Autopay with the saved card",
          kind: "switch",
          description: "Failed payments follow the dunning schedule.",
        },
      ],
      render: ({ values, data }) => <Schedule data={data} values={values} />,
      validate: (v): Record<string, string> =>
        v.firstDueOn && v.firstDueOn < new Date().toISOString().slice(0, 10)
          ? { firstDueOn: "The first instalment can't be in the past." }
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
              label: "Schedule",
              value: rows.map((r) => `${r.dueOn}: ${formatMoney(r.amount)}`).join(" · "),
            },
          ];
        } catch {
          return [];
        }
      },
    },
  ],
});

export function PaymentPlanCreateRoute() {
  const invoices = useAdminInvoices();
  const settings = useCommerceSettings();
  const create = useCreatePaymentPlan();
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
          idempotencyKey: v.idempotencyKey,
        });
        toast.success("Payment plan created", {
          description: `${p.instalments.length} instalments for ${p.payer.name}`,
        });
      }}
    />
  );
}
