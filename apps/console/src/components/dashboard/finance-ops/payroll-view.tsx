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
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { ModuleChip, ResourceTable, useResource, type ResourceColumn } from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { notify } from "@/components/platform/notify";
import { PageShell, PageTabs } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  Bound,
  formatDateTime,
  humanize,
  money,
  MoneyText,
  NoAccess,
  toastError,
} from "../commerce/kit";
import {
  downloadText,
  monthLabel,
  PayRunStatusPill,
  PAY_RUN_STATUS,
  percentBps,
  recentMonths,
  useFinanceCan,
} from "./kit";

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
  salary: "Salary",
  per_session: "Per session",
  commission: "Commission",
} as const;

// --- runs -----------------------------------------------------------------------------------------

const RUN_COLUMNS: readonly ResourceColumn<PayRunSummary>[] = [
  {
    id: "period",
    header: "Pay run",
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
    header: "Status",
    card: "status",
    value: (r) => PAY_RUN_STATUS[r.status].label,
    cell: (r) => <PayRunStatusPill status={r.status} />,
  },
  { id: "headcount", header: "People", align: "end", value: (r) => r.headcount },
  {
    id: "gross",
    header: "Gross",
    align: "end",
    value: (r) => r.gross.amountMinor,
    cell: (r) => <MoneyText value={r.gross} />,
  },
  {
    id: "deductions",
    header: "Deductions",
    align: "end",
    value: (r) => r.deductions.amountMinor,
    cell: (r) => <MoneyText dashZero value={r.deductions} />,
  },
  {
    id: "net",
    header: "Net pay",
    align: "end",
    card: "field",
    sortable: true,
    value: (r) => r.net.amountMinor,
    cell: (r) => <MoneyText value={r.net} />,
  },
  {
    id: "people",
    header: "Prepared / approved",
    card: "subtitle",
    value: (r) => `${r.preparedByName} / ${r.approvedByName ?? "—"}`,
  },
  {
    id: "warnings",
    header: "Warnings",
    value: (r) => r.warnings,
    cell: (r) =>
      r.warnings ? (
        <Chip color="warning" size="sm" variant="soft">
          <Chip.Label>{r.warnings}</Chip.Label>
        </Chip>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
];

function RunsTab() {
  const navigate = useNavigate();
  const list = usePayRuns();
  const resource = useResource<PayRunSummary>({
    noun: "pay run",
    plural: "pay runs",
    module: "M11",
    list,
  });
  return (
    <ResourceTable
      ariaLabel="Pay runs"
      columns={RUN_COLUMNS}
      csvFilename="pay-runs"
      empty={{ title: "No pay runs yet", illustration: "payment" }}
      getRowId={(r) => r.id}
      initialSort={{ column: "period", direction: "descending" }}
      resource={resource}
      rowActions={[
        { id: "open", label: "Open", onAction: (r) => void navigate(`${BASE}/runs/${r.id}`) },
      ]}
      searchPlaceholder="Run number or month"
    />
  );
}

// --- profiles -----------------------------------------------------------------------------------

const PROFILE_COLUMNS: readonly ResourceColumn<PayProfileView>[] = [
  {
    id: "staff",
    header: "Person",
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
  { id: "branch", header: "Cost centre", card: "subtitle", value: (p) => p.branch.name },
  {
    id: "models",
    header: "Pay model",
    value: (p) => p.models.map((m) => MODEL_LABEL[m]).join(", "),
    cell: (p) => (
      <span className="flex flex-wrap gap-1">
        {p.models.map((m) => (
          <Chip key={m} size="sm" variant="soft">
            <Chip.Label>{MODEL_LABEL[m]}</Chip.Label>
          </Chip>
        ))}
      </span>
    ),
  },
  {
    id: "salary",
    header: "Salary / month",
    align: "end",
    value: (p) => p.salaryMonthly.amountMinor,
    cell: (p) => <MoneyText dashZero value={p.salaryMonthly} />,
  },
  {
    id: "rate",
    header: "Session / match",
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
    header: "Commission",
    align: "end",
    value: (p) => p.commissionBps,
    cell: (p) => (p.commissionBps ? percentBps(p.commissionBps) : "—"),
  },
  {
    id: "bank",
    header: "Bank (masked)",
    value: (p) => p.bank?.ibanMasked ?? "",
    cell: (p) =>
      p.bank ? (
        <span className="flex flex-col">
          <span className="type-data">{p.bank.ibanMasked}</span>
          <span className="type-small text-muted">{p.bank.bankName}</span>
        </span>
      ) : (
        <Chip color="warning" size="sm" variant="soft">
          <Chip.Label>Missing</Chip.Label>
        </Chip>
      ),
  },
  {
    id: "wps",
    header: "WPS person id",
    value: (p) => p.wpsPersonIdMasked ?? "",
    cell: (p) =>
      p.wpsPersonIdMasked ? (
        <span className="type-data">{p.wpsPersonIdMasked}</span>
      ) : (
        <Chip color="warning" size="sm" variant="soft">
          <Chip.Label>Missing</Chip.Label>
        </Chip>
      ),
  },
];

function ProfilesTab() {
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
      ariaLabel="Pay profiles"
      columns={PROFILE_COLUMNS}
      csvFilename="pay-profiles"
      empty={{ title: "No pay profiles", pictogram: "payment" }}
      getRowId={(p) => p.id}
      resource={resource}
      rowActions={
        manage.can
          ? [
              {
                id: "edit",
                label: "Edit",
                onAction: (p) => void navigate(`${BASE}/profiles/${p.id}`),
              },
            ]
          : []
      }
      searchPlaceholder="Name, branch or title"
    />
  );
}

export function PayrollView() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = useFinanceCan("payroll.view");
  const prepare = useFinanceCan("payroll.prepare");
  const manage = useFinanceCan("payroll.manage");
  const tab = params.get("tab") ?? "runs";
  if (!view.can)
    return (
      <PageShell title="Payroll" variant="list">
        <NoAccess what="payroll" />
      </PageShell>
    );
  return (
    <PageShell
      actions={
        <>
          <ModuleChip module="M11" status="live" />
          {tab === "profiles" && manage.can ? (
            <Button variant="primary" onPress={() => void navigate(`${BASE}/profiles/new`)}>
              Add pay profile
            </Button>
          ) : prepare.can ? (
            <Button variant="primary" onPress={() => void navigate(`${BASE}/new`)}>
              Prepare pay run
            </Button>
          ) : null}
        </>
      }
      description="Salary, per-session pay from delivered sessions, and commission on private sessions. Finance prepares, an owner or admin approves, then the bank / WPS file is exported."
      title="Payroll"
      variant="list"
    >
      <PageTabs
        ariaLabel="Payroll views"
        value={tab}
        onChange={(k) => setParams(k === "runs" ? {} : { tab: String(k) }, { replace: true })}
        tabs={[
          { id: "runs", label: "Pay runs" },
          { id: "profiles", label: "Pay profiles" },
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
  const m = (n: number) => formatMoney({ amountMinor: n, currency: slip.currency });
  return (
    <details className="rounded-md border border-separator">
      <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2">
        <span className="min-w-0">
          <span className="font-semibold">{slip.staff.name}</span>
          <span className="type-small block text-muted">
            {slip.staff.title} · {slip.branch.name}
            {slip.bank ? ` · ${slip.bank.ibanMasked}` : " · no bank details"}
          </span>
        </span>
        <span className="flex items-center gap-2">
          {slip.warnings.length ? (
            <Chip color="warning" size="sm" variant="soft">
              <Chip.Label>
                {slip.warnings.length} warning{slip.warnings.length === 1 ? "" : "s"}
              </Chip.Label>
            </Chip>
          ) : null}
          <span className="type-data font-semibold">{money(slip.net)}</span>
        </span>
      </summary>
      <div className="space-y-3 border-t border-separator px-3 py-3">
        <table className="w-full text-sm">
          <caption className="sr-only">Payslip lines for {slip.staff.name}</caption>
          <thead>
            <tr className="text-xs text-muted">
              <th className="py-1 text-start font-semibold" scope="col">
                Line
              </th>
              <th className="py-1 text-end font-semibold" scope="col">
                Qty
              </th>
              <th className="py-1 text-end font-semibold" scope="col">
                Rate
              </th>
              <th className="py-1 text-end font-semibold" scope="col">
                Amount
              </th>
            </tr>
          </thead>
          <tbody className="type-data">
            {slip.lines.map((l, i) => (
              <tr key={i} className="border-t border-separator">
                <th className="py-1 text-start font-normal" scope="row">
                  {l.label}
                </th>
                <td className="py-1 text-end">{l.quantity ?? ""}</td>
                <td className="py-1 text-end">{l.rateMinor !== null ? m(l.rateMinor) : ""}</td>
                <td className={l.amountMinor < 0 ? "py-1 text-end text-danger" : "py-1 text-end"}>
                  {m(l.amountMinor)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="type-data">
            <tr className="border-t border-separator">
              <th className="py-1 text-start" scope="row">
                Gross
              </th>
              <td colSpan={3} className="py-1 text-end">
                {money(slip.gross)}
              </td>
            </tr>
            <tr>
              <th className="py-1 text-start" scope="row">
                Deductions
              </th>
              <td colSpan={3} className="py-1 text-end">
                {money(slip.deductions)}
              </td>
            </tr>
            <tr>
              <th className="py-1 text-start" scope="row">
                Net pay
              </th>
              <td colSpan={3} className="py-1 text-end font-semibold">
                {money(slip.net)}
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="type-small text-muted">
          WPS fixed {money(slip.fixed)} · variable {money(slip.variable)}
        </p>
        {slip.warnings.length ? (
          <ul
            className="type-small space-y-1 rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
            role="note"
          >
            {slip.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        ) : null}
        {slip.adjustments.length && onRemoveAdjustment ? (
          <ul className="space-y-1">
            {slip.adjustments.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {humanize(a.kind)} · {a.label} · {money(a.amount)}
                </span>
                <Button size="sm" variant="ghost" onPress={() => onRemoveAdjustment(a.id)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </details>
  );
}

// --- prepare --------------------------------------------------------------------------------------

interface PrepareValues extends Record<string, unknown> {
  month: string;
  idempotencyKey: string;
}

function PreviewStep({ month }: { month: string }) {
  const q = usePayrollPreview(month);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label="Calculating payslips" rows={4} />;
  const total = q.data.reduce((s, x) => s + x.net.amountMinor, 0);
  const currency = q.data[0]?.currency ?? "AED";
  return (
    <div className="space-y-2">
      <p className="type-small text-muted">
        {q.data.length} people · net {formatMoney({ amountMinor: total, currency })}. Sessions
        without a submitted register aren&apos;t paid until it&apos;s in.
      </p>
      {q.data.map((s) => (
        <PayslipCard key={s.staff.id} slip={s} />
      ))}
    </div>
  );
}

const prepareFlow = defineCreateFlow<PrepareValues, { months: readonly string[] }>({
  id: "finance.payroll.prepare",
  resource: "payroll",
  tier: "drawer",
  module: "M11",
  title: "Prepare pay run",
  description:
    "Calculated from pay profiles, delivered sessions and private-session sales. Nothing is posted until an owner or admin approves.",
  submitLabel: "Prepare draft run",
  review: true,
  draft: false,
  initialValues: (d) => ({ month: d.months[0]!, idempotencyKey: newIdempotencyKey() }),
  steps: [
    {
      id: "month",
      title: "Pay month",
      fields: (d) => [
        {
          name: "month",
          label: "Month",
          kind: "select",
          required: true,
          options: d.months.map((m) => ({ id: m, label: monthLabel(m) })),
        },
      ],
    },
    {
      id: "preview",
      title: "Payslip preview",
      render: ({ values }) => <PreviewStep month={values.month} />,
    },
  ],
});

export function PrepareRunRoute() {
  const prepare = usePreparePayRun();
  return (
    <CreateFlow
      data={{ months: recentMonths(3) }}
      flow={prepareFlow}
      size="lg"
      onSubmit={async (v) => {
        const run = await prepare.mutateAsync({ month: v.month, idempotencyKey: v.idempotencyKey });
        notify.success(`${run.number} prepared`, {
          description: `${run.headcount} people · net ${money(run.net)}`,
        });
        return { to: `${BASE}/runs/${run.id}` };
      }}
    />
  );
}

// --- run detail -----------------------------------------------------------------------------------

export function PayRunRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Pay run" size="xl">
      <PayRunDetail id={id as PayRunId | undefined} />
    </RouteDrawer>
  );
}

const ADJ_LABEL: Record<PayAdjustmentKind, string> = {
  bonus: "Bonus",
  overtime: "Overtime",
  allowance: "One-off allowance",
  deduction: "Deduction",
  advance_recovery: "Advance recovery",
  unpaid_leave: "Unpaid leave",
};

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
  const add = useAddPayAdjustment();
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
    if (!v.staffId) e.staffId = "Pick a person.";
    if (!v.kind) e.kind = "Pick a kind.";
    if (v.label.trim().length < 3) e.label = "At least 3 characters.";
    if (!v.amountMinor || v.amountMinor <= 0) e.amountMinor = "A positive amount.";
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
      notify.success("Adjustment added");
      const next = { staffId: v.staffId, kind: "bonus", label: "", amountMinor: null };
      setV(next);
      setBaseline(next);
      setKey(newIdempotencyKey());
    } catch (err) {
      toastError(err);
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
        error={errors.staffId}
        field={{
          name: "staffId",
          label: "Person",
          kind: "select",
          required: true,
          options: run.payslips.map((s) => ({ id: s.staff.id, label: s.staff.name })),
        }}
        value={v.staffId}
        onChange={(x) => setV({ ...v, staffId: x as string | null })}
      />
      <Bound
        error={errors.kind}
        field={{
          name: "kind",
          label: "Kind",
          kind: "select",
          required: true,
          options: PAY_ADJUSTMENT_KINDS.map((k) => ({ id: k, label: ADJ_LABEL[k] })),
        }}
        value={v.kind}
        onChange={(x) => setV({ ...v, kind: x as string | null })}
      />
      <Bound
        error={errors.label}
        field={{ name: "label", label: "Description", kind: "text", required: true }}
        value={v.label}
        onChange={(x) => setV({ ...v, label: String(x ?? "") })}
      />
      <Bound
        error={errors.amountMinor}
        field={{ name: "amountMinor", label: "Amount", kind: "money", currency, required: true }}
        value={v.amountMinor}
        onChange={(x) => setV({ ...v, amountMinor: (x as number | null) ?? null })}
      />
      <div className="sm:col-span-2">
        <Button isPending={add.isPending} variant="secondary" onPress={() => void submit()}>
          Add adjustment
        </Button>
      </div>
    </RouteOverlayForm>
  );
}

function PayRunDetail({ id }: { id: PayRunId | undefined }) {
  const q = usePayRun(id);
  const setup = useFinanceSetup();
  const approve = useApprovePayRun();
  const exportRun = useExportPayRun();
  const markPaid = useMarkPayRunPaid();
  const prepare = usePreparePayRun();
  const remove = useRemovePayAdjustment();
  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Pay run">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const r = q.data;
  if (!r)
    return (
      <ResourceDrawer cancelLabel="Close" title="Pay run">
        <RowsSkeleton label="Loading pay run" rows={6} />
      </ResourceDrawer>
    );

  const download = async (format: PayrollExportFormat) => {
    try {
      const f = await exportRun.mutateAsync({ runId: r.id, format });
      downloadText(f.filename, f.content, f.contentType);
      notify.success(format === "wps_sif" ? "WPS file downloaded" : "Bank file downloaded", {
        description: `${f.filename} — upload it to the bank portal, then mark the run paid.`,
      });
    } catch (e) {
      toastError(e, "Couldn't export");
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

  const primary =
    r.status === "draft"
      ? {
          label: "Approve run",
          isPending: approve.isPending,
          isDisabled: !r.can.approve,
          onPress: () =>
            void act(
              () => approve.mutateAsync({ runId: r.id }),
              `${r.number} approved — accrual posted`,
            ),
        }
      : r.status === "approved"
        ? r.can.export
          ? {
              label: "Download bank CSV",
              isPending: exportRun.isPending,
              onPress: () => void download("bank_csv"),
            }
          : undefined
        : r.status === "exported" && r.can.markPaid
          ? {
              label: "Mark paid",
              isPending: markPaid.isPending,
              onPress: () =>
                void act(
                  () => markPaid.mutateAsync({ runId: r.id }),
                  `${r.number} paid — payment posted`,
                ),
            }
          : undefined;

  const secondary = [
    ...(r.status === "draft" && r.can.edit
      ? [
          {
            label: "Recalculate",
            onPress: () =>
              void act(
                () =>
                  prepare.mutateAsync({
                    month: r.period.start.slice(0, 7),
                    idempotencyKey: newIdempotencyKey(),
                  }),
                "Recalculated from the latest sessions",
              ),
          },
        ]
      : []),
    ...((r.status === "approved" || r.status === "exported") && r.can.export
      ? [
          ...(r.status === "exported"
            ? [{ label: "Bank CSV", onPress: () => void download("bank_csv") }]
            : []),
          {
            label: "WPS SIF",
            isDisabled: r.wpsProblems.length > 0,
            onPress: () => void download("wps_sif"),
          },
        ]
      : []),
  ];

  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={<PayRunStatusPill status={r.status} />}
      primary={primary}
      secondary={secondary}
      subtitle={`${r.number} · ${r.headcount} people`}
      title={`Payroll · ${monthLabel(r.period.start.slice(0, 7))}`}
    >
      <div className="space-y-6">
        {r.status === "draft" && r.can.blocker ? (
          <p
            className="type-small rounded-md bg-surface-secondary px-3 py-2 text-muted"
            role="note"
          >
            {r.can.blocker}
          </p>
        ) : null}
        {(r.status === "approved" || r.status === "exported") && r.wpsProblems.length ? (
          <div
            className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
            role="note"
          >
            <p className="font-semibold">WPS file not ready</p>
            <ul className="list-disc ps-5">
              {r.wpsProblems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p>Fix it in Pay profiles; the bank CSV works meanwhile.</p>
          </div>
        ) : null}
        <DrawerFacts
          items={[
            {
              label: "Period",
              value: `${formatDate(r.period.start)} – ${formatDate(r.period.end)}`,
            },
            { label: "Gross", value: money(r.gross) },
            { label: "Deductions", value: money(r.deductions) },
            { label: "Net pay", value: <strong>{money(r.net)}</strong> },
            { label: "Prepared", value: `${r.preparedByName} · ${formatDateTime(r.preparedAt)}` },
            {
              label: "Approved",
              value: r.approvedAt ? `${r.approvedByName} · ${formatDateTime(r.approvedAt)}` : "—",
            },
            {
              label: "Exported",
              value: r.exportedAt ? `${r.exportedByName} · ${formatDateTime(r.exportedAt)}` : "—",
            },
            { label: "Paid", value: r.paidAt ? formatDateTime(r.paidAt) : "—" },
          ]}
        />
        <DrawerSection title="Payslips">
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
                          "Adjustment removed",
                        )
                    : undefined
                }
              />
            ))}
          </div>
        </DrawerSection>
        {r.can.edit ? (
          <DrawerSection title="Adjustments & deductions">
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

function profileFlow(edit: boolean) {
  return defineCreateFlow<ProfileValues, ProfileData>({
    id: edit ? "finance.payroll.profile.edit" : "finance.payroll.profile.create",
    resource: "payroll",
    tier: "drawer",
    module: "M11",
    action: edit ? "edit" : "create",
    title: edit ? "Edit pay profile" : "Add pay profile",
    description:
      "Bank details are personal data: they're stored for payroll and only ever shown masked.",
    submitLabel: edit ? "Save profile" : "Add profile",
    review: true,
    draft: false,
    initialValues: ({ profile: p }) => ({
      staffId: p?.staff.id ?? null,
      branchScopeId: p?.branch.id ?? null,
      startsOn: p?.startsOn ?? new Date().toISOString().slice(0, 10),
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
        title: "Person",
        fields: ({ setup }) => [
          {
            name: "staffId",
            label: "Staff member",
            kind: "select",
            required: true,
            options: setup.staff.map((s) => ({ id: s.id, label: s.name })),
          },
          {
            name: "branchScopeId",
            label: "Cost centre",
            kind: "select",
            required: true,
            options: setup.branches.map((b) => ({ id: b.id, label: b.name })),
          },
          { name: "startsOn", label: "Employed from", kind: "date", required: true },
          {
            name: "endsOn",
            label: "Employed until",
            kind: "date",
            description: "Optional. Pay is pro-rated by calendar days.",
          },
        ],
      },
      {
        id: "pay",
        title: "Pay",
        description:
          "Any mix: a salary, a rate per delivered session / match, commission on private sessions.",
        fields: ({ setup }) => [
          {
            name: "salaryMinor",
            label: "Salary per month",
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "housingMinor",
            label: "Housing allowance / month",
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "transportMinor",
            label: "Transport allowance / month",
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "perSessionMinor",
            label: "Per delivered session",
            kind: "money",
            currency: setup.currency,
          },
          {
            name: "perMatchMinor",
            label: "Per match",
            kind: "money",
            currency: setup.currency,
            description: "Empty = the session rate.",
          },
          {
            name: "assistantPct",
            label: "Assistant rate (% of the rate)",
            kind: "number",
            min: 0,
            max: 100,
          },
          {
            name: "commissionPct",
            label: "Commission on private sessions (%)",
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
            : { salaryMinor: "Set a salary, a session rate or a commission." },
      },
      {
        id: "bank",
        title: "Bank & WPS",
        fields: ({ profile }) => [
          { name: "bankName", label: "Bank", kind: "text" },
          { name: "accountName", label: "Account holder", kind: "text" },
          {
            name: "iban",
            label: "IBAN",
            kind: "text",
            wide: true,
            placeholder: profile?.bank ? profile.bank.ibanMasked : "AE07 0331 2345 6789 0123 456",
            description: profile?.bank ? "Leave empty to keep the stored IBAN." : undefined,
          },
          {
            name: "routingCode",
            label: "WPS routing code",
            kind: "text",
            description: "9 digits (the bank's agent id).",
          },
          {
            name: "wpsPersonId",
            label: "MOL personal number",
            kind: "text",
            placeholder: profile?.wpsPersonIdMasked ?? "14 digits",
            description: profile?.wpsPersonIdMasked
              ? "Leave empty to keep the stored number."
              : "14 digits, for the WPS file.",
          },
        ],
        validate: (v, { profile }) => {
          const e: Record<string, string> = {};
          const iban = v.iban.replace(/\s+/g, "");
          if (iban && !/^[A-Za-z]{2}\d{2}[A-Za-z0-9]{10,30}$/.test(iban))
            e.iban = "That doesn't look like an IBAN.";
          if (!profile?.bank && (v.bankName || v.accountName) && !iban) e.iban = "Enter the IBAN.";
          if (v.routingCode && !/^\d{9}$/.test(v.routingCode)) e.routingCode = "9 digits.";
          if (v.wpsPersonId && !/^\d{14}$/.test(v.wpsPersonId)) e.wpsPersonId = "14 digits.";
          return e;
        },
      },
    ],
  });
}
const createProfileFlow = profileFlow(false);
const editProfileFlow = profileFlow(true);

function ProfileRoute({ edit }: { edit: boolean }) {
  const { id } = useParams();
  const setup = useFinanceSetup();
  const profiles = usePayProfiles();
  const save = useSavePayProfile();
  const profile = edit ? (profiles.data?.find((p) => p.id === id) ?? null) : null;
  const ready = setup.data && profiles.data && (!edit || profile);
  return (
    <CreateFlow
      data={ready ? { setup: setup.data!, profile } : undefined}
      flow={edit ? editProfileFlow : createProfileFlow}
      subtitle={profile?.staff.name}
      onSubmit={async (v) => {
        const iban = v.iban.replace(/\s+/g, "").toUpperCase();
        const allowances: Allowance[] = [
          { label: "Housing", monthlyMinor: v.housingMinor ?? 0 },
          { label: "Transport", monthlyMinor: v.transportMinor ?? 0 },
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
        notify.success(edit ? "Pay profile saved" : "Pay profile added", {
          description: saved.bank
            ? `${saved.staff.name} · ${saved.bank.ibanMasked}`
            : saved.staff.name,
        });
        return { to: `${BASE}?tab=profiles` };
      }}
    />
  );
}

export const PayProfileCreateRoute = () => <ProfileRoute edit={false} />;
export const PayProfileEditRoute = () => <ProfileRoute edit />;
