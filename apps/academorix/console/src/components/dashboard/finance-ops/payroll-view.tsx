import { DisclosureSection, ResourceKpis, SummaryTable, Notice } from "@/components/platform";
import { useFieldErrors } from "@/components/platform/use-field-errors";
import { StatusChip } from "@/components/platform/status";
import { CircleExclamation, TriangleExclamation } from "@gravity-ui/icons";
import {
  newIdempotencyKey,
  type FinanceSetup,
  type PayProfileView,
  type PayRunSummary,
  type PayRunView,
  type PayslipView,
  type PayrollExportFormat,
} from "@academorix/api";
import {
  useAddPayAdjustment,
  useApprovePayRun,
  useExportPayRun,
  useFinanceSetup,
  useMarkPayRunPaid,
  usePayProfiles,
  usePayRun,
  usePayRuns,
  usePayrollPreview,
  usePreparePayRun,
  useRemovePayAdjustment,
  useSavePayProfile,
} from "@academorix/api/react";
import {
  formatMoney,
  PAY_ADJUSTMENT_KINDS,
  type Allowance,
  type Id,
  type PayAdjustmentId,
  type PayAdjustmentKind,
  type PayRunId,
} from "@academorix/domain";
import { Button, Chip } from "@heroui/react";
import { useState, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { ModuleChip, ResourceTable, useResource, type ResourceColumn } from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate, percent } from "../format";
import { notify } from "@/components/platform/notify";
import { placeActions, useActionRunner, type ActionDef } from "@/components/platform/actions";
import { isPlanLimitFailure, UpgradePrompt } from "../plan/upgrade-prompt";
import { PageShell, PageTabs } from "../layout";
import { PageState } from "@/components/platform/page-states";
import {
  Bound,
  formatDateTime,
  money,
  MoneyText,
  NoAccess,
  useCommerceToasts,
} from "../commerce/kit";
import {
  payRunStatusLabel,
  PayRunStatusPill,
  percentBps,
  recentMonths,
  useFinanceCan,
  useMonthLabel,
} from "./kit";
import { fieldHelp } from "../help/registry";
import { academyToday } from "../datetime";
/*
 * /finance/payroll — coaches and staff. Pay runs: a draft is computed from each pay
 * profile (salary, per-session from delivered sessions in the schedule + registers,
 * commission on private sessions, allowances) plus adjustments; an owner or admin
 * approves (never whoever prepared it) and the accrual is posted; finance exports the
 * bank CSV or the UAE WPS SIF (generated locally), then marks it paid (payment posted).
 * Pay profiles: bank details are shown masked — the full IBAN only travels in an export.
 *
 * Overlays: /finance/payroll/new (prepare), /runs/:id (run + payslips),
 * /profiles/new and /profiles/:id (pay profile).
 */

const BASE = "/finance/payroll";
const MODEL_LABEL = {
  salary: "console.finance.payroll.model.salary",
  per_session: "console.finance.payroll.model.perSession",
  commission: "console.finance.payroll.model.commission",
} as const;

type Translate = ReturnType<typeof useT>;
type MonthLabel = ReturnType<typeof useMonthLabel>;

// --- runs -----------------------------------------------------------------------------------------

const runColumns = (
  t: Translate,
  monthLabel: MonthLabel,
): readonly ResourceColumn<PayRunSummary>[] => [
  {
    id: "period",
    header: t("console.finance.payroll.col.payRun"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.period.start,
    cell: (r) => (
      <span className="flex flex-col">
        <span className="font-semibold">{monthLabel(r.period.start.slice(0, 7))}</span>
        <span className="type-small type-data text-muted">{r.number}</span>
      </span>
    ),
  },
  {
    id: "status",
    header: t("console.finance.payroll.col.status"),
    card: "status",
    value: (r) => payRunStatusLabel(t, r.status),
    cell: (r) => <PayRunStatusPill status={r.status} />,
  },
  {
    id: "headcount",
    header: t("console.finance.payroll.col.people"),
    align: "end",
    value: (r) => r.headcount,
  },
  {
    id: "gross",
    header: t("console.finance.payroll.col.gross"),
    align: "end",
    value: (r) => r.gross.amountMinor,
    cell: (r) => <MoneyText value={r.gross} />,
  },
  {
    id: "deductions",
    header: t("console.finance.payroll.col.deductions"),
    align: "end",
    value: (r) => r.deductions.amountMinor,
    cell: (r) => <MoneyText dashZero value={r.deductions} />,
  },
  {
    id: "net",
    header: t("console.finance.payroll.col.netPay"),
    align: "end",
    card: "field",
    sortable: true,
    value: (r) => r.net.amountMinor,
    cell: (r) => <MoneyText value={r.net} />,
  },
  {
    id: "people",
    header: t("console.finance.payroll.col.preparedApproved"),
    card: "subtitle",
    value: (r) => `${r.preparedByName} / ${r.approvedByName ?? "—"}`,
  },
  {
    id: "warnings",
    header: t("console.finance.payroll.col.warnings"),
    value: (r) => r.warnings,
    cell: (r) =>
      r.warnings ? (
        <StatusChip
          icon={TriangleExclamation}
          label={t("console.finance.payroll.slip.warnings", { count: r.warnings })}
          tone="warning"
        />
      ) : (
        <span className="text-muted">—</span>
      ),
  },
];

function RunsTab() {
  const t = useT();
  const monthLabel = useMonthLabel();
  const RUN_COLUMNS = useMemo(() => runColumns(t, monthLabel), [t, monthLabel]);
  const navigate = useNavigate();
  const list = usePayRuns();
  const resource = useResource<PayRunSummary>({
    noun: "pay run",
    plural: "pay runs",
    module: "M11",
    list,
  });
  return (
    <div className="space-y-4">
      <ResourceKpis
        items={[
          { id: "total", label: t("console.finance.payroll.kpi.total"), value: (r) => r.length },
          {
            id: "draft",
            label: t("console.finance.payroll.kpi.draft"),
            value: (r) => r.filter((x) => x.status === "draft").length,
          },
          {
            id: "approved",
            label: t("console.finance.payroll.kpi.approved"),
            value: (r) =>
              r.filter((x) => x.status === "approved" || x.status === "exported").length,
          },
          {
            id: "warnings",
            label: t("console.finance.payroll.kpi.warnings"),
            warn: "warning",
            value: (r) => r.filter((x) => x.warnings > 0).length,
          },
        ]}
        label={t("console.finance.payroll.kpi.label")}
        rows={resource.rows}
      />
      <ResourceTable
        ariaLabel={t("console.finance.payroll.runs.title")}
        columns={RUN_COLUMNS}
        csvFilename="pay-runs"
        empty={{
          title: t("console.finance.payroll.runs.empty"),
          description: t("console.finance.payroll.runs.emptyWhy"),
          illustration: "payment",
        }}
        getRowId={(r) => r.id}
        initialSort={{ column: "period", direction: "descending" }}
        resource={resource}
        // Single-row only (ACA-1221): a payroll run only opens; pay is money, never done in bulk.
        rowActions={[
          {
            id: "open",
            label: t("console.finance.payroll.runs.open"),
            onAction: (r) => void navigate(`${BASE}/runs/${r.id}`),
          },
        ]}
        searchPlaceholder={t("console.finance.payroll.runs.search")}
      />
    </div>
  );
}

// --- profiles -----------------------------------------------------------------------------------

const profileColumns = (t: Translate): readonly ResourceColumn<PayProfileView>[] => [
  {
    id: "staff",
    header: t("console.finance.payroll.profiles.col.person"),
    isPrimary: true,
    sortable: true,
    value: (p) => p.staff.name,
    cell: (p) => (
      <span className="flex flex-col">
        <span className="font-semibold">{p.staff.name}</span>
        <span className="type-small text-muted">{p.staff.title}</span>
      </span>
    ),
  },
  {
    id: "branch",
    header: t("console.finance.payroll.profiles.col.costCentre"),
    card: "subtitle",
    value: (p) => p.branch.name,
  },
  {
    id: "models",
    header: t("console.finance.payroll.profiles.col.payModel"),
    value: (p) => p.models.map((m) => t(MODEL_LABEL[m])).join(", "),
    cell: (p) => (
      <span className="flex flex-wrap gap-1">
        {p.models.map((m) => (
          <Chip key={m} size="sm" variant="soft">
            <Chip.Label>{t(MODEL_LABEL[m])}</Chip.Label>
          </Chip>
        ))}
      </span>
    ),
  },
  {
    id: "salary",
    header: t("console.finance.payroll.profiles.col.salary"),
    align: "end",
    value: (p) => p.salaryMonthly.amountMinor,
    cell: (p) => <MoneyText dashZero value={p.salaryMonthly} />,
  },
  {
    id: "rate",
    header: t("console.finance.payroll.profiles.col.rate"),
    align: "end",
    value: (p) => p.perSession.amountMinor,
    cell: (p) =>
      p.perSession.amountMinor || p.perMatch?.amountMinor ? (
        <span className="type-data">
          {money(p.perSession)} / {money(p.perMatch ?? p.perSession)}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  {
    id: "commission",
    header: t("console.finance.payroll.profiles.col.commission"),
    align: "end",
    value: (p) => p.commissionBps,
    cell: (p) => (p.commissionBps ? percentBps(p.commissionBps) : "—"),
  },
  {
    id: "bank",
    header: t("console.finance.payroll.profiles.col.bank"),
    value: (p) => p.bank?.ibanMasked ?? "",
    cell: (p) =>
      p.bank ? (
        <span className="flex flex-col">
          <span className="type-data">{p.bank.ibanMasked}</span>
          <span className="type-small text-muted">{p.bank.bankName}</span>
        </span>
      ) : (
        <StatusChip
          icon={CircleExclamation}
          label={t("console.finance.payroll.profiles.missing")}
          tone="warning"
        />
      ),
  },
  {
    id: "wps",
    header: t("console.finance.payroll.profiles.col.wps"),
    value: (p) => p.wpsPersonIdMasked ?? "",
    cell: (p) =>
      p.wpsPersonIdMasked ? (
        <span className="type-data">{p.wpsPersonIdMasked}</span>
      ) : (
        <StatusChip
          icon={CircleExclamation}
          label={t("console.finance.payroll.profiles.missing")}
          tone="warning"
        />
      ),
  },
];

function ProfilesTab() {
  const t = useT();
  const PROFILE_COLUMNS = useMemo(() => profileColumns(t), [t]);
  const navigate = useNavigate();
  const list = usePayProfiles();
  const manage = useFinanceCan("payroll.manage");
  const resource = useResource<PayProfileView>({
    noun: "pay profile",
    plural: "pay profiles",
    module: "M11",
    list,
  });
  return (
    <ResourceTable
      ariaLabel={t("console.finance.payroll.profiles.title")}
      columns={PROFILE_COLUMNS}
      csvFilename="pay-profiles"
      empty={{
        title: t("console.finance.payroll.profiles.empty"),
        description: t("console.finance.payroll.profiles.emptyWhy"),
        pictogram: "payment",
      }}
      getRowId={(p) => p.id}
      resource={resource}
      // Single-row only (ACA-1221): a pay profile only opens to edit; pay is money, never done in bulk.
      rowActions={
        manage.can
          ? [
              {
                id: "edit",
                label: t("console.finance.payroll.profiles.edit"),
                onAction: (p) => void navigate(`${BASE}/profiles/${p.id}`),
              },
            ]
          : []
      }
      searchPlaceholder={t("console.finance.payroll.profiles.search")}
    />
  );
}

export function PayrollView() {
  const t = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = useFinanceCan("payroll.view");
  const prepare = useFinanceCan("payroll.prepare");
  const manage = useFinanceCan("payroll.manage");
  const tab = params.get("tab") ?? "runs";
  // Asked only once the view says this person may see payroll (lead verdict X13).
  const probe = usePayRuns(view.can);
  if (view.can && probe.isError && isPlanLimitFailure(probe.error))
    return (
      <PageShell title={t("console.finance.payroll.title")} variant="list">
        <UpgradePrompt message={t("console.money.r165.payroll.addOn")} />
      </PageShell>
    );
  if (!view.can)
    return (
      <PageShell title={t("console.finance.payroll.title")} variant="list">
        <NoAccess what={t("console.finance.payroll.noAccessWhat")} />
      </PageShell>
    );
  return (
    <PageShell
      actions={
        <>
          <ModuleChip module="M11" status="live" />
          {tab === "profiles" && manage.can ? (
            <Button variant="primary" onPress={() => void navigate(`${BASE}/profiles/new`)}>
              {t("console.finance.payroll.addProfile")}
            </Button>
          ) : prepare.can ? (
            <Button variant="primary" onPress={() => void navigate(`${BASE}/new`)}>
              {t("console.finance.payroll.prepareRun")}
            </Button>
          ) : null}
        </>
      }
      description={t("console.finance.payroll.description")}
      title={t("console.finance.payroll.title")}
      variant="list"
    >
      <PageTabs
        ariaLabel={t("console.finance.payroll.views")}
        value={tab}
        onChange={(k) => setParams(k === "runs" ? {} : { tab: String(k) }, { replace: true })}
        tabs={[
          { id: "runs", label: t("console.finance.payroll.runs.title") },
          { id: "profiles", label: t("console.finance.payroll.profiles.title") },
        ]}
      >
        <PageTabs.Panel className="pt-4" id="runs">
          <RunsTab />
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="profiles">
          <ProfilesTab />
        </PageTabs.Panel>
      </PageTabs>
    </PageShell>
  );
}

// --- payslip preview -------------------------------------------------------------------------------

function PayslipCard({
  slip,
  onRemoveAdjustment,
}: {
  slip: PayslipView;
  onRemoveAdjustment?: (id: PayAdjustmentId) => void;
}) {
  const t = useT();
  const m = (n: number) => formatMoney({ amountMinor: n, currency: slip.currency });
  return (
    <DisclosureSection
      title={
        <span className="flex w-full min-w-0 items-center justify-between gap-3">
          <span className="min-w-0 text-start">
            <span className="font-semibold">{slip.staff.name}</span>
            <span className="type-small block text-muted">
              {slip.staff.title} · {slip.branch.name}
              {slip.bank
                ? ` · ${slip.bank.ibanMasked}`
                : ` · ${t("console.finance.payroll.slip.noBank")}`}
            </span>
          </span>
          <span className="flex items-center gap-2">
            {slip.warnings.length ? (
              <StatusChip
                icon={TriangleExclamation}
                label={t("console.finance.payroll.slip.warnings", { count: slip.warnings.length })}
                tone="warning"
              />
            ) : null}
            <span className="type-data font-semibold">{money(slip.net)}</span>
          </span>
        </span>
      }
    >
      <div className="space-y-3 border-t border-separator px-3 py-3">
        <SummaryTable
          caption={t("console.finance.payroll.slip.caption", { name: slip.staff.name })}
          columns={[
            {
              id: "line",
              header: t("console.finance.payroll.slip.line"),
              cell: (l) => l.label,
            },
            {
              id: "qty",
              header: t("console.finance.payroll.slip.qty"),
              align: "end",
              cell: (l) => l.quantity ?? "",
            },
            {
              id: "rate",
              header: t("console.finance.payroll.slip.rate"),
              align: "end",
              cell: (l) => (l.rateMinor !== null ? m(l.rateMinor) : ""),
            },
            {
              id: "amount",
              header: t("console.finance.payroll.slip.amount"),
              align: "end",
              cell: (l) => (
                <span className={l.amountMinor < 0 ? "text-danger" : undefined}>
                  {m(l.amountMinor)}
                </span>
              ),
            },
          ]}
          getRowId={(_, i) => String(i)}
          minWidth={360}
          rows={slip.lines}
          totals={[
            {
              id: "gross",
              label: t("console.finance.payroll.slip.gross"),
              value: money(slip.gross),
            },
            {
              id: "deductions",
              label: t("console.finance.payroll.slip.deductions"),
              value: money(slip.deductions),
            },
            {
              id: "net",
              label: t("console.finance.payroll.slip.netPay"),
              value: money(slip.net),
              tone: "strong",
            },
          ]}
        />
        <p className="type-small text-muted">
          {t("console.finance.payroll.slip.wpsSplit", {
            fixed: money(slip.fixed),
            variable: money(slip.variable),
          })}
        </p>
        {slip.costSplit.length > 1 ? (
          <p className="type-small text-muted">
            {t("console.finance.payroll.slip.costSplit", {
              split: slip.costSplit
                .map((c) => `${c.branch.name} ${percent(Math.round(c.ratio * 100))}`)
                .join(" · "),
            })}
          </p>
        ) : null}
        {slip.warnings.length ? (
          <Notice kind="warning">
            <ul className="list-disc space-y-1 ps-5">
              {slip.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        {slip.adjustments.length && onRemoveAdjustment ? (
          <ul className="space-y-1">
            {slip.adjustments.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 type-small">
                <span>
                  {t(ADJ_LABEL[a.kind])} · {a.label} · {money(a.amount)}
                </span>
                <Button size="sm" variant="ghost" onPress={() => onRemoveAdjustment(a.id)}>
                  {t("console.finance.payroll.slip.remove")}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </DisclosureSection>
  );
}

// --- prepare --------------------------------------------------------------------------------------

interface PrepareValues extends Record<string, unknown> {
  month: string;
  idempotencyKey: string;
}

function PreviewStep({ month }: { month: string }) {
  const t = useT();
  const q = usePayrollPreview(month);
  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={t("console.finance.payroll.prepare.calculating")}
      onRetry={() => void q.refetch()}
      rows={4}
    >
      {q.data ? <PreviewBody slips={q.data} /> : null}
    </PageState>
  );
}

function PreviewBody({
  slips,
}: {
  slips: NonNullable<ReturnType<typeof usePayrollPreview>["data"]>;
}) {
  const t = useT();
  const academy = useAcademyDefaults();
  const total = slips.reduce((s, x) => s + x.net.amountMinor, 0);
  const currency = slips[0]?.currency ?? academy.currency;
  return (
    <div className="space-y-2">
      <p className="type-small text-muted">
        {t("console.finance.payroll.prepare.previewSummary", {
          count: slips.length,
          net: formatMoney({ amountMinor: total, currency }),
        })}
      </p>
      {slips.map((s) => (
        <PayslipCard key={s.staff.id} slip={s} />
      ))}
    </div>
  );
}

const prepareFlow = (t: Translate, monthLabel: MonthLabel) =>
  defineCreateFlow<PrepareValues, { months: readonly string[] }>({
    id: "finance.payroll.prepare",
    resource: "payroll",
    tier: "drawer",
    module: "M11",
    title: t("console.finance.payroll.prepareRun"),
    description: t("console.finance.payroll.prepare.description"),
    submitLabel: t("console.finance.payroll.prepare.submit"),
    review: true,
    draft: false,
    initialValues: (d) => ({ month: d.months[0]!, idempotencyKey: newIdempotencyKey() }),
    steps: [
      {
        id: "month",
        title: t("console.finance.payroll.prepare.stepMonth"),
        fields: (d) => [
          {
            name: "month",
            label: t("console.finance.payroll.prepare.month"),
            kind: "select",
            required: true,
            options: d.months.map((m) => ({ id: m, label: monthLabel(m) })),
          },
        ],
      },
      {
        id: "preview",
        title: t("console.finance.payroll.prepare.stepPreview"),
        render: ({ values }) => <PreviewStep month={values.month} />,
      },
    ],
  });

export function PrepareRunRoute() {
  const t = useT();
  const monthLabel = useMonthLabel();
  const flow = useMemo(() => prepareFlow(t, monthLabel), [t, monthLabel]);
  const prepare = usePreparePayRun();
  return (
    <CreateFlow
      data={{ months: recentMonths(3) }}
      flow={flow}
      size="lg"
      onSubmit={async (v) => {
        const run = await prepare.mutateAsync({ month: v.month, idempotencyKey: v.idempotencyKey });
        notify.success(t("console.finance.payroll.toast.prepared", { number: run.number }), {
          description: t("console.finance.payroll.toast.preparedDetail", {
            count: run.headcount,
            net: money(run.net),
          }),
        });
        return { to: `${BASE}/runs/${run.id}` };
      }}
    />
  );
}

// --- run detail -----------------------------------------------------------------------------------

export function PayRunRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer kind="payroll-run" ariaLabel={t("console.finance.payroll.run.title")} size="xl">
      <PayRunDetail id={id as PayRunId | undefined} />
    </RouteDrawer>
  );
}

const ADJ_LABEL = {
  bonus: "console.finance.payroll.adj.bonus",
  overtime: "console.finance.payroll.adj.overtime",
  allowance: "console.finance.payroll.adj.allowance",
  deduction: "console.finance.payroll.adj.deduction",
  advance_recovery: "console.finance.payroll.adj.advanceRecovery",
  unpaid_leave: "console.finance.payroll.adj.unpaidLeave",
} as const satisfies Record<PayAdjustmentKind, string>;

interface AdjustmentValues {
  staffId: string | null;
  kind: string | null;
  label: string;
  amountMinor: number | null;
}

const EMPTY_ADJUSTMENT: AdjustmentValues = {
  staffId: null,
  kind: "bonus",
  label: "",
  amountMinor: null,
};

function AdjustmentForm({ run, setup }: { run: PayRunView; setup: FinanceSetup | undefined }) {
  const t = useT();
  const { toastError } = useCommerceToasts();
  const add = useAddPayAdjustment();
  const fe = useFieldErrors(["staffId", "kind", "label", "amountMinor"]);
  const [v, setV] = useState<AdjustmentValues>(EMPTY_ADJUSTMENT);
  // Clean = the empty form, or the form as it was reset after an adjustment was added.
  const [baseline, setBaseline] = useState<AdjustmentValues>(EMPTY_ADJUSTMENT);
  const isDirty =
    v.staffId !== baseline.staffId ||
    v.kind !== baseline.kind ||
    v.label !== baseline.label ||
    v.amountMinor !== baseline.amountMinor;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key, setKey] = useState(newIdempotencyKey);
  const currency = setup?.currency ?? run.net.currency;
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!v.staffId) e.staffId = t("console.finance.payroll.adjForm.pickPerson");
    if (!v.kind) e.kind = t("console.finance.payroll.adjForm.pickKind");
    if (v.label.trim().length < 3) e.label = t("console.finance.payroll.error.min3");
    if (!v.amountMinor || v.amountMinor <= 0)
      e.amountMinor = t("console.finance.payroll.adjForm.positive");
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await add.mutateAsync({
        idempotencyKey: key,
        runId: run.id,
        staffId: v.staffId as Id<"staff">,
        kind: v.kind as PayAdjustmentKind,
        label: v.label.trim(),
        amountMinor: v.amountMinor!,
      });
      notify.success(t("console.finance.payroll.toast.adjustmentAdded"));
      const next = { staffId: v.staffId, kind: "bonus", label: "", amountMinor: null };
      setV(next);
      setBaseline(next);
      setKey(newIdempotencyKey());
    } catch (err) {
      const rest = fe.capture(err);
      // Merge server field errors with client errors
      setErrors((prev) => ({ ...prev, ...fe.errors }));
      if (rest.length) toastError(err);
    }
  };
  return (
    <RouteOverlayForm
      className="grid gap-3 sm:grid-cols-2"
      id={`pay-adjustment-${run.id}`}
      isDirty={isDirty}
      onSubmit={() => void submit()}
    >
      <Bound
        error={errors.staffId || fe.errorOf("staffId")}
        field={{
          name: "staffId",
          label: t("console.finance.payroll.adjForm.person"),
          kind: "select",
          required: true,
          options: run.payslips.map((s) => ({ id: s.staff.id, label: s.staff.name })),
        }}
        value={v.staffId}
        onChange={(x) => {
          setV({ ...v, staffId: x as string | null });
          fe.clear("staffId");
        }}
      />
      <Bound
        error={errors.kind || fe.errorOf("kind")}
        field={{
          name: "kind",
          label: t("console.finance.payroll.adjForm.kind"),
          kind: "select",
          required: true,
          options: PAY_ADJUSTMENT_KINDS.map((k) => ({ id: k, label: t(ADJ_LABEL[k]) })),
        }}
        value={v.kind}
        onChange={(x) => {
          setV({ ...v, kind: x as string | null });
          fe.clear("kind");
        }}
      />
      <Bound
        error={errors.label || fe.errorOf("label")}
        field={{
          name: "label",
          label: t("console.finance.payroll.adjForm.description"),
          kind: "text",
          required: true,
        }}
        value={v.label}
        onChange={(x) => {
          setV({ ...v, label: String(x ?? "") });
          fe.clear("label");
        }}
      />
      <Bound
        error={errors.amountMinor || fe.errorOf("amountMinor")}
        field={{
          name: "amountMinor",
          label: t("console.finance.payroll.adjForm.amount"),
          kind: "money",
          currency,
          required: true,
        }}
        value={v.amountMinor}
        onChange={(x) => {
          setV({ ...v, amountMinor: (x as number | null) ?? null });
          fe.clear("amountMinor");
        }}
      />
      <div className="sm:col-span-2">
        <Button isPending={add.isPending} variant="secondary" onPress={() => void submit()}>
          {t("console.finance.payroll.adjForm.submit")}
        </Button>
      </div>
    </RouteOverlayForm>
  );
}

function PayRunDetail({ id }: { id: PayRunId | undefined }) {
  const t = useT();
  const q = usePayRun(id);
  if (!q.data)
    return (
      <ResourceDrawer
        cancelLabel={t("console.finance.payroll.run.close")}
        title={t("console.finance.payroll.run.title")}
      >
        <PageState
          error={q.error}
          isPending
          label={t("console.finance.payroll.run.loading")}
          onRetry={() => void q.refetch()}
          rows={6}
        />
      </ResourceDrawer>
    );
  return <PayRunDetailBody r={q.data} />;
}

function PayRunDetailBody({ r }: { r: NonNullable<ReturnType<typeof usePayRun>["data"]> }) {
  const t = useT();
  const monthLabel = useMonthLabel();
  const { toastError } = useCommerceToasts();
  const setup = useFinanceSetup();
  const approve = useApprovePayRun();
  const exportRun = useExportPayRun();
  const markPaid = useMarkPayRunPaid();
  const prepare = usePreparePayRun();
  const remove = useRemovePayAdjustment();
  const runner = useActionRunner();

  const download = async (format: PayrollExportFormat) => {
    try {
      // Row 20.14: a background job — the bell's "Running" group follows it; the finished job
      // offers the file there (the member's alone, removed after a day) and the run moves to
      // exported.
      await exportRun.mutateAsync({ runId: r.id, format });
      notify.info(
        format === "wps_sif"
          ? t("console.finance.payroll.toast.wpsQueued")
          : t("console.finance.payroll.toast.bankQueued"),
        { description: t("console.finance.payroll.toast.queuedHint") },
      );
    } catch (e) {
      toastError(e, t("console.finance.payroll.toast.exportFailed"));
    }
  };
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      notify.success(ok);
    } catch (e) {
      toastError(e);
    }
  };

  // Approving a run posts the accrual and paying it posts the payment: both move money to people,
  // so both are `money` and the dialog names the total and how many are paid (R1-11).
  const payActions: ActionDef<PayRunView>[] = [
    {
      id: "approve-run",
      label: t("console.finance.payroll.run.approve"),
      needs: "one",
      cost: "money",
      allowed: r.can.approve,
      amount: ([x]) => x?.net ?? null,
      subject: ([x]) =>
        t("console.money.r165.subject", { number: x?.number ?? "", count: x?.headcount ?? 0 }),
      done: ([x]) => t("console.finance.payroll.toast.approved", { number: x?.number ?? "" }),
      run: ([x]) => approve.mutateAsync({ runId: x!.id }),
    },
    {
      id: "mark-run-paid",
      label: t("console.finance.payroll.run.markPaid"),
      needs: "one",
      cost: "money",
      allowed: r.can.markPaid,
      amount: ([x]) => x?.net ?? null,
      subject: ([x]) =>
        t("console.money.r165.subject", { number: x?.number ?? "", count: x?.headcount ?? 0 }),
      done: ([x]) => t("console.finance.payroll.toast.paid", { number: x?.number ?? "" }),
      run: ([x]) => markPaid.mutateAsync({ runId: x!.id }),
    },
  ];
  const place = (actionId: string) =>
    placeActions(payActions, "record", [r]).find((a) => a.id === actionId);
  const runPlaced = (actionId: string) => {
    const placed = place(actionId);
    if (placed) void runner.run(placed, [r], { spot: "record", anchor: "menu" });
  };

  const primary =
    r.status === "draft"
      ? {
          label: t("console.finance.payroll.run.approve"),
          isPending: runner.stateOf("approve-run") === "working" || approve.isPending,
          isDisabled: !r.can.approve,
          onPress: () => runPlaced("approve-run"),
        }
      : r.status === "approved"
        ? r.can.export
          ? {
              label: t("console.finance.payroll.run.downloadBankCsv"),
              isPending: exportRun.isPending,
              onPress: () => void download("bank_csv"),
            }
          : undefined
        : r.status === "exported" && r.can.markPaid
          ? {
              label: t("console.finance.payroll.run.markPaid"),
              isPending: runner.stateOf("mark-run-paid") === "working" || markPaid.isPending,
              onPress: () => runPlaced("mark-run-paid"),
            }
          : undefined;

  const secondary = [
    ...(r.status === "draft" && r.can.edit
      ? [
          {
            label: t("console.finance.payroll.run.recalculate"),
            onPress: () =>
              void act(
                () =>
                  prepare.mutateAsync({
                    month: r.period.start.slice(0, 7),
                    idempotencyKey: newIdempotencyKey(),
                  }),
                t("console.finance.payroll.toast.recalculated"),
              ),
          },
        ]
      : []),
    ...((r.status === "approved" || r.status === "exported") && r.can.export
      ? [
          ...(r.status === "exported"
            ? [
                {
                  label: t("console.finance.payroll.run.bankCsv"),
                  onPress: () => void download("bank_csv"),
                },
              ]
            : []),
          {
            label: t("console.finance.payroll.run.wpsSif"),
            isDisabled: r.wpsProblems.length > 0,
            onPress: () => void download("wps_sif"),
          },
        ]
      : []),
  ];

  return (
    <ResourceDrawer
      cancelLabel={t("console.finance.payroll.run.close")}
      meta={<PayRunStatusPill status={r.status} />}
      primary={primary}
      secondary={secondary}
      subtitle={t("console.finance.payroll.run.subtitle", {
        number: r.number,
        count: r.headcount,
      })}
      title={t("console.finance.payroll.run.heading", {
        month: monthLabel(r.period.start.slice(0, 7)),
      })}
    >
      <div className="space-y-6">
        {runner.host}
        {r.status === "draft" && r.can.blocker ? (
          <Notice kind="info">{r.can.blocker}</Notice>
        ) : null}
        {(r.status === "approved" || r.status === "exported") && r.wpsProblems.length ? (
          <Notice kind="warning" title={t("console.finance.payroll.run.wpsNotReady")}>
            <ul className="list-disc ps-5">
              {r.wpsProblems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p>{t("console.finance.payroll.run.wpsFix")}</p>
          </Notice>
        ) : null}
        <DrawerFacts
          items={[
            {
              label: t("console.finance.payroll.run.period"),
              value: `${formatDate(r.period.start)} – ${formatDate(r.period.end)}`,
            },
            { label: t("console.finance.payroll.run.gross"), value: money(r.gross) },
            { label: t("console.finance.payroll.run.deductions"), value: money(r.deductions) },
            {
              label: t("console.finance.payroll.run.netPay"),
              value: <strong>{money(r.net)}</strong>,
            },
            {
              label: t("console.finance.payroll.run.prepared"),
              value: `${r.preparedByName} · ${formatDateTime(r.preparedAt)}`,
            },
            {
              label: t("console.finance.payroll.run.approved"),
              value: r.approvedAt ? `${r.approvedByName} · ${formatDateTime(r.approvedAt)}` : "—",
            },
            {
              label: t("console.finance.payroll.run.exported"),
              value: r.exportedAt ? `${r.exportedByName} · ${formatDateTime(r.exportedAt)}` : "—",
            },
            {
              label: t("console.finance.payroll.run.paid"),
              value: r.paidAt ? formatDateTime(r.paidAt) : "—",
            },
          ]}
        />
        {r.branchCosts.length > 1 ? (
          <DrawerSection title={t("console.finance.payroll.run.branchCosts")}>
            <SummaryTable
              caption={t("console.finance.payroll.run.branchCostsCaption")}
              columns={[
                {
                  id: "branch",
                  header: t("console.finance.payroll.profiles.col.costCentre"),
                  cell: (b) => b.branch.name,
                },
                {
                  id: "people",
                  header: t("console.finance.payroll.col.people"),
                  align: "end",
                  cell: (b) => b.headcount,
                },
                {
                  id: "gross",
                  header: t("console.finance.payroll.col.gross"),
                  align: "end",
                  cell: (b) => money(b.gross),
                },
                {
                  id: "net",
                  header: t("console.finance.payroll.col.netPay"),
                  align: "end",
                  cell: (b) => money(b.net),
                },
              ]}
              getRowId={(b) => b.branch.id}
              minWidth={360}
              rows={r.branchCosts}
            />
          </DrawerSection>
        ) : null}
        <DrawerSection title={t("console.finance.payroll.run.payslips")}>
          <div className="space-y-2">
            {r.payslips.map((s) => (
              <PayslipCard
                key={s.staff.id}
                slip={s}
                onRemoveAdjustment={
                  r.can.edit
                    ? (adjustmentId) =>
                        void act(
                          () => remove.mutateAsync({ runId: r.id, adjustmentId }),
                          t("console.finance.payroll.toast.adjustmentRemoved"),
                        )
                    : undefined
                }
              />
            ))}
          </div>
        </DrawerSection>
        {r.can.edit ? (
          <DrawerSection title={t("console.finance.payroll.run.adjustments")}>
            <AdjustmentForm run={r} setup={setup.data} />
          </DrawerSection>
        ) : null}
      </div>
    </ResourceDrawer>
  );
}

// --- pay profile ------------------------------------------------------------------------------------

interface ProfileValues extends Record<string, unknown> {
  staffId: string | null;
  branchScopeId: string | null;
  startsOn: string | null;
  endsOn: string | null;
  salaryMinor: number | null;
  housingMinor: number | null;
  transportMinor: number | null;
  perSessionMinor: number | null;
  perMatchMinor: number | null;
  assistantPct: number | null;
  commissionPct: number | null;
  bankName: string;
  accountName: string;
  iban: string;
  routingCode: string;
  wpsPersonId: string;
  idempotencyKey: string;
}

interface ProfileData {
  setup: FinanceSetup;
  profile: PayProfileView | null;
}

const allowance = (list: readonly Allowance[], label: string) =>
  list.find((a) => a.label === label)?.monthlyMinor ?? null;

function profileFlow(t: Translate, edit: boolean) {
  return defineCreateFlow<ProfileValues, ProfileData>({
    id: edit ? "finance.payroll.profile.edit" : "finance.payroll.profile.create",
    resource: "payroll",
    tier: "drawer",
    module: "M11",
    action: edit ? "edit" : "create",
    title: edit
      ? t("console.finance.payroll.profileFlow.editTitle")
      : t("console.finance.payroll.addProfile"),
    description: t("console.finance.payroll.profileFlow.description"),
    submitLabel: edit
      ? t("console.finance.payroll.profileFlow.save")
      : t("console.finance.payroll.profileFlow.add"),
    review: true,
    draft: false,
    initialValues: ({ profile: p }) => ({
      staffId: p?.staff.id ?? null,
      branchScopeId: p?.branch.id ?? null,
      startsOn: p?.startsOn ?? academyToday(),
      endsOn: p?.endsOn ?? null,
      salaryMinor: p?.salaryMonthly.amountMinor ?? null,
      housingMinor: p ? allowance(p.allowances, "Housing") : null,
      transportMinor: p ? allowance(p.allowances, "Transport") : null,
      perSessionMinor: p?.perSession.amountMinor ?? null,
      perMatchMinor: p?.perMatch?.amountMinor ?? null,
      assistantPct: p ? p.assistantRateBps / 100 : 60,
      commissionPct: p ? p.commissionBps / 100 : 0,
      bankName: p?.bank?.bankName ?? "",
      accountName: p?.bank?.accountName ?? "",
      iban: "",
      routingCode: p?.bank?.routingCode ?? "",
      wpsPersonId: "",
      idempotencyKey: newIdempotencyKey(),
    }),
    steps: [
      {
        id: "who",
        title: t("console.finance.payroll.profileFlow.stepPerson"),
        fields: ({ setup }) => [
          {
            name: "staffId",
            label: t("console.finance.payroll.field.staff"),
            kind: "select",
            required: true,
            options: setup.staff.map((s) => ({ id: s.id, label: s.name })),
          },
          {
            name: "branchScopeId",
            label: t("console.finance.payroll.field.costCentre"),
            kind: "select",
            required: true,
            options: setup.branches.map((b) => ({ id: b.id, label: b.name })),
          },
          {
            name: "startsOn",
            label: t("console.finance.payroll.field.employedFrom"),
            kind: "date",
            required: true,
          },
          {
            name: "endsOn",
            label: t("console.finance.payroll.field.employedUntil"),
            kind: "date",
            description: t("console.finance.payroll.field.employedUntilHelp"),
          },
        ],
      },
      {
        id: "pay",
        title: t("console.finance.payroll.profileFlow.stepPay"),
        description: t("console.finance.payroll.profileFlow.payDescription"),
        fields: ({ setup }) => [
          {
            name: "salaryMinor",
            help: fieldHelp("payProfile", "salary"),
            label: t("console.finance.payroll.field.salary"),
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "housingMinor",
            label: t("console.finance.payroll.field.housing"),
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "transportMinor",
            label: t("console.finance.payroll.field.transport"),
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "perSessionMinor",
            help: fieldHelp("payProfile", "perSession"),
            label: t("console.finance.payroll.field.perSession"),
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "perMatchMinor",
            label: t("console.finance.payroll.field.perMatch"),
            kind: "money",
            currency: setup.currency,
            description: t("console.finance.payroll.field.perMatchHelp"),
          },
          {
            name: "assistantPct",
            help: fieldHelp("payProfile", "assistantPct"),
            label: t("console.finance.payroll.field.assistantRate"),
            kind: "number",
            min: 0,
            max: 100,
          },
          {
            name: "commissionPct",
            help: fieldHelp("payProfile", "commissionPct"),
            label: t("console.finance.payroll.field.commission"),
            kind: "number",
            min: 0,
            max: 100,
          },
        ],
        validate: (v): Record<string, string> =>
          (v.salaryMinor ?? 0) > 0 ||
          (v.perSessionMinor ?? 0) > 0 ||
          (v.perMatchMinor ?? 0) > 0 ||
          (v.commissionPct ?? 0) > 0
            ? {}
            : { salaryMinor: t("console.finance.payroll.error.noPay") },
      },
      {
        id: "bank",
        title: t("console.finance.payroll.profileFlow.stepBank"),
        fields: ({ profile }) => [
          { name: "bankName", label: t("console.finance.payroll.field.bank"), kind: "text" },
          {
            name: "accountName",
            label: t("console.finance.payroll.field.accountHolder"),
            kind: "text",
          },
          {
            name: "iban",
            help: fieldHelp("payProfile", "iban"),
            label: t("console.finance.payroll.field.iban"),
            kind: "text",
            wide: true,
            placeholder: profile?.bank ? profile.bank.ibanMasked : "AE07 0331 2345 6789 0123 456",
            description: profile?.bank ? t("console.finance.payroll.field.ibanKeep") : undefined,
          },
          {
            name: "routingCode",
            help: fieldHelp("payProfile", "routingCode"),
            label: t("console.finance.payroll.field.routingCode"),
            kind: "text",
            description: t("console.finance.payroll.field.routingCodeHelp"),
          },
          {
            name: "wpsPersonId",
            help: fieldHelp("payProfile", "wpsPersonId"),
            label: t("console.finance.payroll.field.molNumber"),
            kind: "text",
            placeholder: profile?.wpsPersonIdMasked ?? t("console.finance.payroll.error.digits14"),
            description: profile?.wpsPersonIdMasked
              ? t("console.finance.payroll.field.molKeep")
              : t("console.finance.payroll.field.molHelp"),
          },
        ],
        validate: (v, { profile }) => {
          const e: Record<string, string> = {};
          const iban = v.iban.replace(/\s+/g, "");
          if (iban && !/^[A-Za-z]{2}\d{2}[A-Za-z0-9]{10,30}$/.test(iban))
            e.iban = t("console.finance.payroll.error.iban");
          if (!profile?.bank && (v.bankName || v.accountName) && !iban)
            e.iban = t("console.finance.payroll.error.ibanRequired");
          if (v.routingCode && !/^\d{9}$/.test(v.routingCode))
            e.routingCode = t("console.finance.payroll.error.digits9");
          if (v.wpsPersonId && !/^\d{14}$/.test(v.wpsPersonId))
            e.wpsPersonId = t("console.finance.payroll.error.digits14Sentence");
          return e;
        },
      },
    ],
  });
}
function ProfileRoute({ edit }: { edit: boolean }) {
  const t = useT();
  const flow = useMemo(() => profileFlow(t, edit), [t, edit]);
  const { id } = useParams();
  const setup = useFinanceSetup();
  const profiles = usePayProfiles();
  const save = useSavePayProfile();
  const profile = edit ? (profiles.data?.find((p) => p.id === id) ?? null) : null;
  const ready = setup.data && profiles.data && (!edit || profile);
  return (
    <CreateFlow
      data={ready ? { setup: setup.data!, profile } : undefined}
      flow={flow}
      subtitle={profile?.staff.name}
      onSubmit={async (v) => {
        const iban = v.iban.replace(/\s+/g, "").toUpperCase();
        const allowances: Allowance[] = [
          { label: "Housing", monthlyMinor: v.housingMinor ?? 0 }, // i18n-ignore: stored label
          { label: "Transport", monthlyMinor: v.transportMinor ?? 0 }, // i18n-ignore: stored label
          ...(profile?.allowances.filter((a) => a.label !== "Housing" && a.label !== "Transport") ??
            []),
        ].filter((a) => a.monthlyMinor > 0);
        const saved = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          id: profile?.id,
          staffId: v.staffId as Id<"staff">,
          branchScopeId: v.branchScopeId as Id<"scope">,
          startsOn: v.startsOn!,
          endsOn: v.endsOn || null,
          salaryMonthlyMinor: v.salaryMinor ?? 0,
          allowances,
          perSessionMinor: v.perSessionMinor ?? 0,
          perMatchMinor: v.perMatchMinor ?? null,
          assistantRateBps: Math.round((v.assistantPct ?? 100) * 100),
          commissionBps: Math.round((v.commissionPct ?? 0) * 100),
          // Only send bank details when a new IBAN was typed (the client never holds the old one).
          ...(iban
            ? {
                bank: {
                  bankName: v.bankName.trim(),
                  accountName: v.accountName.trim(),
                  iban,
                  routingCode: v.routingCode.trim() || null,
                },
              }
            : {}),
          ...(v.wpsPersonId.trim() ? { wpsPersonId: v.wpsPersonId.trim() } : {}),
        });
        notify.success(
          edit
            ? t("console.finance.payroll.toast.profileSaved")
            : t("console.finance.payroll.toast.profileAdded"),
          {
            description: saved.bank
              ? `${saved.staff.name} · ${saved.bank.ibanMasked}`
              : saved.staff.name,
          },
        );
        return { to: `${BASE}?tab=profiles` };
      }}
    />
  );
}

export const PayProfileCreateRoute = () => <ProfileRoute edit={false} />;
export const PayProfileEditRoute = () => <ProfileRoute edit />;
