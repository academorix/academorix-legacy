import {
  newIdempotencyKey,
  type ExpenseView,
  type FinanceSetup,
  type RecurringExpenseView,
  type VendorView,
  type FileRef as UploadedFile,
} from "@academorix/api";
import {
  useDecideExpenses,
  useFileUpload,
  useExpenses,
  useFinanceSetup,
  usePayExpenses,
  useRecurringExpenses,
  useSaveExpenseCategory,
  useSaveRecurringExpense,
  useSaveVendor,
  useSubmitExpense,
} from "@academorix/api/react";
import {
  expenseVat,
  formatMoney,
  type ExpenseCategoryId,
  type ExpenseId,
  type ExpensePayee,
  type FileRef,
  type Id,
  type RecurrenceCadence,
  type VendorId,
} from "@academorix/domain";
import { CircleCheck, CircleXmark, CreditCard, Paperclip } from "@gravity-ui/icons";
import { Button, Chip, Tabs, Tooltip } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import {
  ModuleChip,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { moneyTotals, plural } from "../labels";
import { PageShell, PageTabs } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  formatDateTime,
  money,
  MoneyText,
  NoAccess,
  NotePrompt,
  runBulk,
  toastError,
} from "../commerce/kit";
import { ExpenseStatusPill, EXPENSE_STATUS, percentBps, useFinanceCan } from "./kit";

/*
 * /finance/expenses — the money-out side. Tabs: Expenses (approval queue first; bulk
 * approve / reject / pay), Recurring (templates that raise an expense each period), and
 * Vendors & categories. Approval is four-eyes (never the submitter, never the person
 * being reimbursed) and over the threshold only an owner or admin decides — the server
 * says so per row (`can.blocker`). Approving posts expense + input VAT against a payable;
 * paying clears it from the bank (the commerce ledger).
 *
 * Overlays: /finance/expenses/new (submit), /:id (detail), /recurring/new,
 * /vendors/new, /categories/new.
 */

const BASE = "/finance/expenses";

const payeeFrom = (key: string): ExpensePayee | null => {
  const [kind, id] = key.split(":");
  if (kind === "vendor" && id) return { kind: "vendor", vendorId: id as VendorId };
  if (kind === "staff" && id) return { kind: "staff", staffId: id as Id<"staff"> };
  return null;
};
const payeeOptions = (s: FinanceSetup) => [
  ...s.vendors
    .filter((v) => !v.archived)
    .map((v) => ({ id: `vendor:${v.id}`, label: `Vendor · ${v.name}` })),
  ...s.staff.map((p) => ({ id: `staff:${p.id}`, label: `Reimburse · ${p.name}` })),
];

// --- the table ------------------------------------------------------------------------------------

function DecisionCell({ e }: { e: ExpenseView }) {
  if (e.status !== "submitted")
    return <span className="type-small text-muted">{e.decidedByName ?? "—"}</span>;
  if (e.can.decide)
    return (
      <Chip color="accent" size="sm" variant="soft">
        <Chip.Label>You can decide</Chip.Label>
      </Chip>
    );
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={`Can't decide — ${e.can.blocker ?? "not allowed"}`}
        className="inline-flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Chip size="sm" variant="soft">
          <Chip.Label>Someone else decides</Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">
        {e.can.blocker ?? "You can't decide this expense."}
      </Tooltip.Content>
    </Tooltip>
  );
}

const COLUMNS: readonly ResourceColumn<ExpenseView>[] = [
  {
    id: "number",
    header: "Expense",
    isPrimary: true,
    sortable: true,
    value: (e) => `${e.incurredOn} ${e.number}`,
    cell: (e) => (
      <span className="flex flex-col">
        <span className="type-data font-semibold whitespace-nowrap">{e.number}</span>
        <span className="type-small text-muted">{formatDate(e.incurredOn)}</span>
      </span>
    ),
  },
  { id: "description", header: "Description", card: "subtitle", value: (e) => e.description },
  { id: "branch", header: "Cost centre", sortable: true, value: (e) => e.branch.name },
  { id: "category", header: "Category", sortable: true, value: (e) => e.category.name },
  {
    id: "payee",
    header: "Payee",
    value: (e) => e.payee.name,
    cell: (e) => (
      <span>
        {e.payee.name}
        <span className="type-small block text-muted">
          {e.payee.kind === "staff" ? "Reimbursement" : "Vendor bill"}
        </span>
      </span>
    ),
  },
  {
    id: "total",
    header: "Total",
    align: "end",
    sortable: true,
    card: "field",
    value: (e) => e.total.amountMinor,
    cell: (e) => (
      <span className="inline-flex items-center justify-end gap-1.5">
        {e.overThreshold ? (
          <Chip color="warning" size="sm" variant="soft">
            <Chip.Label>Over threshold</Chip.Label>
          </Chip>
        ) : null}
        <MoneyText value={e.total} />
      </span>
    ),
  },
  {
    id: "vat",
    header: "VAT",
    align: "end",
    value: (e) => e.vat.amountMinor,
    cell: (e) => (
      <span className="flex flex-col items-end">
        <MoneyText dashZero value={e.vat} />
        {e.vat.amountMinor ? (
          <span className="type-small text-muted">
            {e.vatReclaimable ? "Reclaimable" : "Not reclaimable"}
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "receipt",
    header: "Receipt",
    value: (e) => e.receipt?.name ?? "",
    cell: (e) =>
      e.receipt ? (
        <span className="inline-flex items-center gap-1 text-sm" title={e.receipt.name}>
          <Paperclip aria-hidden className="size-3.5" />
          <span className="sr-only">Receipt attached: </span>
          <span className="max-w-32 truncate">{e.receipt.name}</span>
        </span>
      ) : (
        <span className="text-muted">None</span>
      ),
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (e) => EXPENSE_STATUS[e.status].label,
    cell: (e) => <ExpenseStatusPill status={e.status} />,
  },
  {
    id: "decision",
    header: "Decision",
    value: (e) => e.can.blocker ?? e.decidedByName ?? "",
    cell: (e) => <DecisionCell e={e} />,
  },
  {
    id: "submittedBy",
    header: "Submitted by",
    defaultHidden: true,
    value: (e) => e.submittedByName,
  },
];

function ExpensesTab({ setup }: { setup: FinanceSetup }) {
  const navigate = useNavigate();
  const list = useExpenses();
  const decide = useDecideExpenses();
  const pay = usePayExpenses();
  const approve = useFinanceCan("expenses.approve");
  const payCan = useFinanceCan("expenses.pay");
  const resource = useResource<ExpenseView>({
    noun: "expense",
    plural: "expenses",
    module: "M11",
    list,
  });
  const [status, setStatus] = useState<string>(approve.can ? "submitted" : ALL);
  const [branch, setBranch] = useState<string>(ALL);
  const [rejecting, setRejecting] = useState<readonly ExpenseView[] | null>(null);

  const decideRows = (rows: readonly ExpenseView[]) =>
    runBulk(
      () => decide.mutateAsync({ expenseIds: rows.map((r) => r.id as ExpenseId), approve: true }),
      "approved",
    );
  const payRows = (rows: readonly ExpenseView[]) =>
    runBulk(() => pay.mutateAsync({ expenseIds: rows.map((r) => r.id as ExpenseId) }), "paid");
  const only = (s: ExpenseView["status"]) => (rows: readonly ExpenseView[]) =>
    rows.filter((r) => r.status === s);

  const bulkActions: BulkAction<ExpenseView>[] = [
    ...(approve.can
      ? [
          {
            id: "approve",
            label: "Approve",
            icon: <CircleCheck aria-hidden className="size-4" />,
            onAction: (rows: readonly ExpenseView[]) => decideRows(only("submitted")(rows)),
            confirm: (rows: readonly ExpenseView[]) => ({
              title: `Approve ${plural(only("submitted")(rows).length, "expense")}?`,
              body: `${moneyTotals(only("submitted")(rows).map((r) => r.total))} is posted to the ledger as payable. Expenses you submitted, your own reimbursements and anything over your limit are skipped.`,
              confirmLabel: "Approve",
              tone: "default" as const,
            }),
          },
          {
            id: "reject",
            label: "Reject",
            tone: "danger" as const,
            icon: <CircleXmark aria-hidden className="size-4" />,
            onAction: (rows: readonly ExpenseView[]) => setRejecting(only("submitted")(rows)),
          },
        ]
      : []),
    ...(payCan.can
      ? [
          {
            id: "pay",
            label: "Mark paid",
            icon: <CreditCard aria-hidden className="size-4" />,
            onAction: (rows: readonly ExpenseView[]) => payRows(only("approved")(rows)),
            confirm: (rows: readonly ExpenseView[]) => ({
              title: `Pay ${plural(only("approved")(rows).length, "expense")}?`,
              body: `${moneyTotals(only("approved")(rows).map((r) => r.total))} leaves the bank account: vendors are paid, staff reimbursed.`,
              confirmLabel: "Mark paid",
              tone: "default" as const,
            }),
          },
        ]
      : []),
  ];

  const rowActions: RowAction<ExpenseView>[] = [
    { id: "open", label: "Open", onAction: (r) => void navigate(`${BASE}/${r.id}`) },
    ...(approve.can
      ? [
          {
            id: "approve",
            label: "Approve",
            onAction: (r: ExpenseView) => {
              if (r.can.decide) void decideRows([r]);
              else notify.warning(r.can.blocker ?? "You can't decide this expense");
            },
          },
          {
            id: "reject",
            label: "Reject",
            tone: "danger" as const,
            onAction: (r: ExpenseView) => setRejecting([r]),
          },
        ]
      : []),
    ...(payCan.can
      ? [
          {
            id: "pay",
            label: "Mark paid",
            onAction: (r: ExpenseView) => {
              if (r.can.pay) void payRows([r]);
              else notify.warning("Only approved expenses can be paid");
            },
          },
        ]
      : []),
  ];

  const statuses = ["submitted", "approved", "paid", "rejected"] as const;
  return (
    <>
      <ResourceTable
        ariaLabel="Expenses"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="expenses"
        empty={{ title: "No expenses", pictogram: "invoice" }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All expenses",
            options: statuses.map((s) => ({
              id: s,
              label:
                s === "submitted"
                  ? "Approval queue"
                  : s === "approved"
                    ? "Awaiting payment"
                    : EXPENSE_STATUS[s].label,
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) => v === ALL || r.status === v,
          },
          {
            id: "branch",
            label: "Cost centre",
            allLabel: "All branches",
            options: setup.branches.map((b) => ({ id: b.id, label: b.name })),
            value: branch,
            onChange: setBranch,
            match: (r, v) => v === ALL || r.branch.id === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "number", direction: "descending" }}
        resource={resource}
        rowActions={rowActions}
        searchPlaceholder="Number, description, payee or category"
      />
      <NotePrompt
        required
        confirmLabel={
          rejecting && rejecting.length > 1
            ? `Reject ${plural(rejecting.length, "expense")}`
            : "Reject expense"
        }
        description="The submitter sees this note. Nothing is posted to the ledger."
        isOpen={rejecting !== null}
        label="Why is it rejected?"
        title="Reject expense"
        tone="danger"
        onOpenChange={(open) => !open && setRejecting(null)}
        onSubmit={(note) =>
          runBulk(
            () =>
              decide.mutateAsync({
                expenseIds: (rejecting ?? []).map((r) => r.id as ExpenseId),
                approve: false,
                note,
              }),
            "rejected",
          )
        }
      />
    </>
  );
}

// --- recurring + vendors ---------------------------------------------------------------------------

const RECURRING_COLUMNS: readonly ResourceColumn<RecurringExpenseView>[] = [
  {
    id: "description",
    header: "Recurring expense",
    isPrimary: true,
    sortable: true,
    value: (r) => r.description,
  },
  { id: "payee", header: "Payee", card: "subtitle", value: (r) => r.payee.name },
  { id: "branch", header: "Cost centre", value: (r) => r.branch.name },
  { id: "category", header: "Category", value: (r) => r.category.name },
  {
    id: "total",
    header: "Each",
    align: "end",
    card: "field",
    value: (r) => r.total.amountMinor,
    cell: (r) => <MoneyText value={r.total} />,
  },
  {
    id: "cadence",
    header: "Every",
    value: (r) => ({ monthly: "Month", quarterly: "Quarter", yearly: "Year" })[r.cadence],
  },
  {
    id: "next",
    header: "Next",
    sortable: true,
    value: (r) => r.nextOn ?? "",
    cell: (r) =>
      r.active ? (
        r.nextOn ? (
          formatDate(r.nextOn)
        ) : (
          "Ended"
        )
      ) : (
        <span className="text-muted">Paused</span>
      ),
  },
  { id: "generated", header: "Raised", align: "end", value: (r) => r.generated },
];

function RecurringTab() {
  const list = useRecurringExpenses();
  const save = useSaveRecurringExpense();
  const manage = useFinanceCan("expenses.manage");
  const resource = useResource<RecurringExpenseView>({
    noun: "recurring expense",
    plural: "recurring expenses",
    module: "M11",
    list,
  });
  const toggle = async (r: RecurringExpenseView) => {
    try {
      await save.mutateAsync({
        idempotencyKey: newIdempotencyKey(),
        id: r.id,
        branchScopeId: r.branch.id as Id<"scope">,
        categoryId: r.category.id as ExpenseCategoryId,
        payee:
          r.payee.kind === "vendor"
            ? { kind: "vendor", vendorId: r.payee.vendorId }
            : { kind: "staff", staffId: r.payee.staffId },
        description: r.description,
        totalMinor: r.total.amountMinor,
        vatRateBps: r.vatRateBps,
        cadence: r.cadence,
        startsOn: r.startsOn,
        endsOn: r.endsOn,
        active: !r.active,
      });
      notify.success(r.active ? "Paused" : "Resumed", { description: r.description });
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <ResourceTable
      ariaLabel="Recurring expenses"
      columns={RECURRING_COLUMNS}
      csvFilename="recurring-expenses"
      empty={{ title: "No recurring expenses", pictogram: "invoice" }}
      getRowId={(r) => r.id}
      resource={resource}
      rowActions={
        manage.can ? [{ id: "toggle", label: "Pause / resume", onAction: (r) => toggle(r) }] : []
      }
      searchPlaceholder="Description or payee"
    />
  );
}

const VENDOR_COLUMNS: readonly ResourceColumn<VendorView>[] = [
  { id: "name", header: "Vendor", isPrimary: true, sortable: true, value: (v) => v.name },
  {
    id: "trn",
    header: "TRN / VAT no.",
    card: "subtitle",
    value: (v) => v.taxNumber ?? "",
    cell: (v) =>
      v.taxNumber ? (
        <span className="type-data">{v.taxNumber}</span>
      ) : (
        <span className="text-muted">Not VAT-registered</span>
      ),
  },
  {
    id: "owed",
    header: "Owed",
    align: "end",
    sortable: true,
    card: "field",
    value: (v) => v.owed.amountMinor,
    cell: (v) => <MoneyText dashZero value={v.owed} />,
  },
];

function VendorsTab({ setup }: { setup: FinanceSetup }) {
  const resource = useResource<VendorView>({
    noun: "vendor",
    plural: "vendors",
    module: "M11",
    list: {
      data: setup.vendors,
      isPending: false,
      isError: false,
      error: null,
      refetch: () => undefined,
    },
  });
  return (
    <div className="space-y-6">
      <ResourceTable
        ariaLabel="Vendors"
        columns={VENDOR_COLUMNS}
        csvFilename="vendors"
        empty={{ title: "No vendors", pictogram: "invoice" }}
        getRowId={(v) => v.id}
        resource={resource}
        searchPlaceholder="Vendor or TRN"
      />
      <section aria-labelledby="exp-cats">
        <h2 className="type-h3 mb-2" id="exp-cats">
          Categories
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {setup.categories.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between rounded-md border border-separator px-3 py-2"
            >
              <span>
                {c.name}
                <span className="type-small block text-muted">
                  <span className="type-data">expense:{c.code}</span>
                </span>
              </span>
              <span className="type-small text-muted">
                {c.vatReclaimable ? "VAT reclaimable" : "No VAT reclaim"}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// --- the page ---------------------------------------------------------------------------------------

export function ExpensesView() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const setup = useFinanceSetup();
  const view = useFinanceCan("expenses.view");
  const submit = useFinanceCan("expenses.submit");
  const manage = useFinanceCan("expenses.manage");
  const tab = params.get("tab") ?? "expenses";
  const s = setup.data;

  if (!view.can && !submit.can)
    return (
      <PageShell title="Expenses" variant="list">
        <NoAccess what="expenses" />
      </PageShell>
    );

  const primary =
    tab === "recurring" && manage.can
      ? { label: "New recurring expense", to: `${BASE}/recurring/new` }
      : tab === "vendors" && manage.can
        ? { label: "Add vendor", to: `${BASE}/vendors/new` }
        : submit.can
          ? { label: tab === "expenses" ? "New expense" : "New expense", to: `${BASE}/new` }
          : null;

  return (
    <PageShell
      actions={
        <>
          <ModuleChip module="M11" status="live" />
          {tab === "vendors" && manage.can ? (
            <Button variant="secondary" onPress={() => void navigate(`${BASE}/categories/new`)}>
              Add category
            </Button>
          ) : null}
          {primary ? (
            <Button variant="primary" onPress={() => void navigate(primary.to)}>
              {primary.label}
            </Button>
          ) : null}
        </>
      }
      description={
        s
          ? `Bills and reimbursements, per branch. Over ${formatMoney({ amountMinor: s.policy.approvalThresholdMinor, currency: s.currency })} an owner or admin approves; a receipt is required over ${formatMoney({ amountMinor: s.policy.receiptRequiredOverMinor, currency: s.currency })}.`
          : "Bills and reimbursements, per branch."
      }
      title="Expenses"
      variant="list"
    >
      {setup.isError ? (
        <ErrorNote error={setup.error} onRetry={() => void setup.refetch()} />
      ) : !s ? (
        <RowsSkeleton label="Loading expenses" rows={8} />
      ) : !view.can ? (
        <ExpensesTab setup={s} />
      ) : (
        <PageTabs
          ariaLabel="Expense views"
          value={tab}
          onChange={(k) => setParams(k === "expenses" ? {} : { tab: String(k) }, { replace: true })}
          tabs={[
            { id: "expenses", label: "Expenses" },
            { id: "recurring", label: "Recurring" },
            { id: "vendors", label: "Vendors & categories" },
          ]}
        >
          <PageTabs.Panel className="pt-4" id="expenses">
            <ExpensesTab setup={s} />
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="recurring">
            <RecurringTab />
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="vendors">
            <VendorsTab setup={s} />
          </PageTabs.Panel>
        </PageTabs>
      )}
    </PageShell>
  );
}

// --- detail ------------------------------------------------------------------------------------------

export function ExpenseDetailRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Expense" size="md">
      <ExpenseDetail id={id} />
    </RouteDrawer>
  );
}

function ExpenseDetail({ id }: { id: string | undefined }) {
  const q = useExpenses();
  const decide = useDecideExpenses();
  const pay = usePayExpenses();
  const [rejecting, setRejecting] = useState(false);
  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Expense">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer cancelLabel="Close" title="Expense">
        <RowsSkeleton label="Loading expense" rows={6} />
      </ResourceDrawer>
    );
  const e = q.data.find((x) => x.id === id);
  if (!e)
    return (
      <ResourceDrawer cancelLabel="Close" title="Expense">
        <p className="text-muted">This expense doesn&apos;t exist or you can&apos;t see it.</p>
      </ResourceDrawer>
    );
  const approveIt = async () => {
    const r = await runBulk(
      () => decide.mutateAsync({ expenseIds: [e.id as ExpenseId], approve: true }),
      "approved",
    );
    return r;
  };
  return (
    <>
      <ResourceDrawer
        cancelLabel="Close"
        meta={<ExpenseStatusPill status={e.status} />}
        primary={
          e.status === "submitted" && e.can.decide
            ? { label: "Approve", isPending: decide.isPending, onPress: () => void approveIt() }
            : e.status === "approved" && e.can.pay
              ? {
                  label: e.payee.kind === "staff" ? "Mark reimbursed" : "Mark paid",
                  isPending: pay.isPending,
                  onPress: () =>
                    void runBulk(
                      () => pay.mutateAsync({ expenseIds: [e.id as ExpenseId] }),
                      "paid",
                    ),
                }
              : undefined
        }
        secondary={
          e.status === "submitted" && e.can.decide
            ? [{ label: "Reject", variant: "danger-soft", onPress: () => setRejecting(true) }]
            : undefined
        }
        subtitle={`${e.payee.name} · ${e.branch.name}`}
        title={`${e.number} · ${money(e.total)}`}
      >
        <div className="space-y-6">
          {e.status === "submitted" && e.can.blocker ? (
            <p
              className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
              role="note"
            >
              {e.can.blocker}
            </p>
          ) : null}
          <DrawerFacts
            items={[
              { label: "Description", value: e.description, wide: true },
              { label: "Incurred", value: formatDate(e.incurredOn) },
              { label: "Category", value: e.category.name },
              { label: "Cost centre", value: e.branch.name },
              {
                label: "Payee",
                value: `${e.payee.name} (${e.payee.kind === "staff" ? "reimbursement" : "vendor"})`,
              },
              { label: "Net", value: money(e.net) },
              { label: `VAT ${percentBps(e.vatRateBps)}`, value: money(e.vat) },
              { label: "Total", value: <strong>{money(e.total)}</strong> },
              { label: "VAT reclaim", value: e.vatReclaimReason },
            ]}
          />
          <DrawerSection title="Receipt">
            {e.receipt ? (
              <p className="inline-flex items-center gap-1.5">
                <Paperclip aria-hidden className="size-4" />
                <span>{e.receipt.name}</span>
                <span className="type-small text-muted">({e.receipt.fileId})</span>
              </p>
            ) : (
              <p className="text-muted">No receipt attached.</p>
            )}
          </DrawerSection>
          <DrawerSection title="History">
            <DrawerFacts
              items={[
                {
                  label: "Submitted",
                  value: `${e.submittedByName} · ${formatDateTime(e.submittedAt)}`,
                },
                {
                  label: "Decided",
                  value: e.decidedAt ? `${e.decidedByName} · ${formatDateTime(e.decidedAt)}` : "—",
                },
                { label: "Paid", value: e.paidAt ? formatDateTime(e.paidAt) : "—" },
                ...(e.decisionNote ? [{ label: "Note", value: e.decisionNote, wide: true }] : []),
                ...(e.recurringId ? [{ label: "Raised by", value: "A recurring expense" }] : []),
              ]}
            />
          </DrawerSection>
        </div>
      </ResourceDrawer>
      <NotePrompt
        required
        confirmLabel="Reject expense"
        description="The submitter sees this note."
        isOpen={rejecting}
        label="Why is it rejected?"
        title="Reject expense"
        tone="danger"
        onOpenChange={setRejecting}
        onSubmit={(note) =>
          runBulk(
            () => decide.mutateAsync({ expenseIds: [e.id as ExpenseId], approve: false, note }),
            "rejected",
          )
        }
      />
    </>
  );
}

// --- create: expense -------------------------------------------------------------------------------

interface ExpenseValues extends Record<string, unknown> {
  branchScopeId: string | null;
  categoryId: string | null;
  payee: string | null;
  description: string;
  incurredOn: string | null;
  totalMinor: number | null;
  vatRate: string;
  receipt: FileRef | null;
  idempotencyKey: string;
}

const today = () => new Date().toISOString().slice(0, 10);
const rateOf = (s: FinanceSetup, id: string) => s.vatRates.find((r) => r.id === id)?.bps ?? 0;

/** The receipt slot: uploads straight to the private bucket (purpose `expense_receipt`), keeps only a reference. */
function ReceiptSlot({
  value,
  onChange,
  error,
}: {
  value: FileRef | null;
  onChange: (f: FileRef | null) => void;
  error?: string;
}) {
  const { t } = useI18n();
  const { checkStatus } = useFileUpload({ purpose: "expense_receipt" });
  // A reopened expense has no local upload row: read the real scan status once (shown as attached
  // until it answers) instead of claiming "scanning" forever.
  const [status, setStatus] = useState<UploadedFile["status"]>("clean");
  const fileId = value?.fileId;
  useEffect(() => {
    if (!fileId) return;
    let live = true;
    checkStatus(fileId as UploadedFile["id"]).then(
      (s) => live && setStatus(s),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [fileId, checkStatus]);
  return (
    <div className="space-y-1.5" data-field="receipt">
      <FileDropzone
        accept={["application/pdf", "image/*"]}
        description={t("finance.expense.receiptHelp")}
        label={t("finance.expense.receipt")}
        purpose="expense_receipt"
        value={
          value
            ? {
                id: value.fileId as UploadedFile["id"],
                name: value.name,
                mime: value.contentType ?? "application/octet-stream",
                sizeBytes: value.sizeBytes ?? 0,
                status,
              }
            : null
        }
        onChange={(f) =>
          onChange(
            f ? { fileId: f.id, name: f.name, contentType: f.mime, sizeBytes: f.sizeBytes } : null,
          )
        }
      />
      {error ? <p className="type-small text-danger">{error}</p> : null}
    </div>
  );
}

const expenseFlow = defineCreateFlow<ExpenseValues, FinanceSetup>({
  id: "finance.expense.submit",
  resource: "expenses",
  tier: "drawer",
  module: "M11",
  title: "New expense",
  description: "A vendor bill or a staff reimbursement. It waits for someone else to approve it.",
  submitLabel: "Submit expense",
  review: true,
  initialValues: () => ({
    branchScopeId: null,
    categoryId: null,
    payee: null,
    description: "",
    incurredOn: today(),
    totalMinor: null,
    vatRate: "ae",
    receipt: null,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "what",
      title: "Expense",
      fields: (s) => [
        {
          name: "branchScopeId",
          label: "Cost centre (branch)",
          kind: "select",
          required: true,
          options: s.branches.map((b) => ({ id: b.id, label: b.name })),
        },
        {
          name: "categoryId",
          label: "Category",
          kind: "select",
          required: true,
          options: s.categories.map((c) => ({ id: c.id, label: c.name })),
        },
        {
          name: "payee",
          label: "Payee",
          kind: "select",
          required: true,
          wide: true,
          description: "A vendor you owe, or a staff member who paid out of pocket.",
          options: payeeOptions(s),
        },
        { name: "description", label: "Description", kind: "text", required: true, wide: true },
        { name: "incurredOn", label: "Date incurred", kind: "date", required: true },
      ],
      validate: (v) => {
        const e: Record<string, string> = {};
        if (v.description.trim().length < 3) e.description = "At least 3 characters.";
        if (v.incurredOn && v.incurredOn > today()) e.incurredOn = "Can't be in the future.";
        return e;
      },
    },
    {
      id: "amount",
      title: "Amount & receipt",
      fields: (s) => [
        {
          name: "totalMinor",
          label: "Total incl. VAT",
          kind: "money",
          currency: s.currency,
          required: true,
        },
        {
          name: "vatRate",
          label: "VAT",
          kind: "select",
          required: true,
          options: s.vatRates.map((r) => ({ id: r.id, label: r.label })),
        },
      ],
      render: ({ values, set, errors, showErrors }) => (
        <ReceiptSlot
          error={showErrors ? errors.receipt : undefined}
          value={values.receipt}
          onChange={(f) => set("receipt", f)}
        />
      ),
      validate: (v, s) => {
        const e: Record<string, string> = {};
        if (v.totalMinor !== null && v.totalMinor <= 0) e.totalMinor = "Enter a positive amount.";
        if ((v.totalMinor ?? 0) > s.policy.receiptRequiredOverMinor && !v.receipt)
          e.receipt = `A receipt is required over ${formatMoney({ amountMinor: s.policy.receiptRequiredOverMinor, currency: s.currency })}.`;
        return e;
      },
      summarize: (v, s) => {
        if (v.totalMinor === null) return [];
        const { netMinor, vatMinor } = expenseVat(v.totalMinor, rateOf(s, v.vatRate));
        const m = (n: number) => formatMoney({ amountMinor: n, currency: s.currency });
        return [
          { label: "Net", value: m(netMinor) },
          { label: "VAT", value: m(vatMinor) },
          { label: "Receipt", value: v.receipt?.name ?? "None" },
          ...(v.totalMinor > s.policy.approvalThresholdMinor
            ? [{ label: "Approval", value: "Over the threshold — an owner or admin approves" }]
            : []),
        ];
      },
    },
  ],
});

export function ExpenseCreateRoute() {
  const setup = useFinanceSetup();
  const submit = useSubmitExpense();
  return (
    <CreateFlow
      data={setup.data}
      flow={expenseFlow}
      onSubmit={async (v) => {
        const s = setup.data!;
        const e = await submit.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          branchScopeId: v.branchScopeId as Id<"scope">,
          categoryId: v.categoryId as ExpenseCategoryId,
          payee: payeeFrom(v.payee ?? "")!,
          description: v.description.trim(),
          incurredOn: v.incurredOn!,
          totalMinor: v.totalMinor!,
          vatRateBps: rateOf(s, v.vatRate),
          receipt: v.receipt,
        });
        notify.success(`${e.number} submitted`, {
          description: e.vat.amountMinor
            ? `VAT ${money(e.vat)} — ${e.vatReclaimReason.toLowerCase()}`
            : e.description,
        });
        return { to: BASE };
      }}
    />
  );
}

// --- create: recurring ------------------------------------------------------------------------------

interface RecurringValues extends Record<string, unknown> {
  branchScopeId: string | null;
  categoryId: string | null;
  payee: string | null;
  description: string;
  totalMinor: number | null;
  vatRate: string;
  cadence: string;
  startsOn: string | null;
  endsOn: string | null;
  idempotencyKey: string;
}

const recurringFlow = defineCreateFlow<RecurringValues, FinanceSetup>({
  id: "finance.expense.recurring",
  resource: "expenses",
  tier: "drawer",
  module: "M11",
  title: "New recurring expense",
  description:
    "Rent, hire and subscriptions: an expense is raised each period and still goes through approval.",
  submitLabel: "Create",
  review: true,
  initialValues: () => ({
    branchScopeId: null,
    categoryId: null,
    payee: null,
    description: "",
    totalMinor: null,
    vatRate: "ae",
    cadence: "monthly",
    startsOn: today(),
    endsOn: null,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "details",
      title: "Details",
      fields: (s) => [
        { name: "description", label: "Description", kind: "text", required: true, wide: true },
        {
          name: "payee",
          label: "Payee",
          kind: "select",
          required: true,
          wide: true,
          options: payeeOptions(s),
        },
        {
          name: "branchScopeId",
          label: "Cost centre",
          kind: "select",
          required: true,
          options: s.branches.map((b) => ({ id: b.id, label: b.name })),
        },
        {
          name: "categoryId",
          label: "Category",
          kind: "select",
          required: true,
          options: s.categories.map((c) => ({ id: c.id, label: c.name })),
        },
        {
          name: "totalMinor",
          label: "Each time, incl. VAT",
          kind: "money",
          currency: s.currency,
          required: true,
        },
        {
          name: "vatRate",
          label: "VAT",
          kind: "select",
          required: true,
          options: s.vatRates.map((r) => ({ id: r.id, label: r.label })),
        },
        {
          name: "cadence",
          label: "Every",
          kind: "select",
          required: true,
          options: [
            { id: "monthly", label: "Month" },
            { id: "quarterly", label: "Quarter" },
            { id: "yearly", label: "Year" },
          ],
        },
        { name: "startsOn", label: "First on", kind: "date", required: true },
        {
          name: "endsOn",
          label: "Ends on",
          kind: "date",
          description: "Optional — leave empty to keep going.",
        },
      ],
      validate: (v) => {
        const e: Record<string, string> = {};
        if (v.description.trim().length < 3) e.description = "At least 3 characters.";
        if (v.totalMinor !== null && v.totalMinor <= 0) e.totalMinor = "Enter a positive amount.";
        if (v.endsOn && v.startsOn && v.endsOn < v.startsOn) e.endsOn = "Ends before it starts.";
        return e;
      },
    },
  ],
});

export function RecurringCreateRoute() {
  const setup = useFinanceSetup();
  const save = useSaveRecurringExpense();
  return (
    <CreateFlow
      data={setup.data}
      flow={recurringFlow}
      onSubmit={async (v) => {
        const r = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          branchScopeId: v.branchScopeId as Id<"scope">,
          categoryId: v.categoryId as ExpenseCategoryId,
          payee: payeeFrom(v.payee ?? "")!,
          description: v.description.trim(),
          totalMinor: v.totalMinor!,
          vatRateBps: rateOf(setup.data!, v.vatRate),
          cadence: v.cadence as RecurrenceCadence,
          startsOn: v.startsOn!,
          endsOn: v.endsOn || null,
        });
        notify.success("Recurring expense created", {
          description: r.nextOn ? `Next on ${formatDate(r.nextOn)}` : r.description,
        });
        return { to: `${BASE}?tab=recurring` };
      }}
    />
  );
}

// --- create: vendor / category -------------------------------------------------------------------------

interface VendorValues extends Record<string, unknown> {
  name: string;
  taxNumber: string;
  defaultCategoryId: string | null;
  idempotencyKey: string;
}

const vendorFlow = defineCreateFlow<VendorValues, FinanceSetup>({
  id: "finance.vendor.create",
  resource: "expenses",
  tier: "drawer",
  module: "M11",
  title: "Add vendor",
  submitLabel: "Add vendor",
  review: false,
  draft: false,
  initialValues: () => ({
    name: "",
    taxNumber: "",
    defaultCategoryId: null,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "vendor",
      title: "Vendor",
      fields: (s) => [
        { name: "name", label: "Name", kind: "text", required: true, wide: true },
        {
          name: "taxNumber",
          label: "TRN / VAT number",
          kind: "text",
          description:
            "15 digits. Leave empty if the supplier isn't VAT-registered — its VAT can't be reclaimed.",
        },
        {
          name: "defaultCategoryId",
          label: "Usual category",
          kind: "select",
          options: s.categories.map((c) => ({ id: c.id, label: c.name })),
        },
      ],
      validate: (v) => {
        const e: Record<string, string> = {};
        if (v.name.trim().length < 2) e.name = "At least 2 characters.";
        const trn = v.taxNumber.replace(/\s+/g, "");
        if (trn && !/^\d{15}$/.test(trn)) e.taxNumber = "15 digits.";
        return e;
      },
    },
  ],
});

export function VendorCreateRoute() {
  const setup = useFinanceSetup();
  const save = useSaveVendor();
  return (
    <CreateFlow
      data={setup.data}
      flow={vendorFlow}
      onSubmit={async (v) => {
        const r = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          taxNumber: v.taxNumber.replace(/\s+/g, "") || null,
          defaultCategoryId: (v.defaultCategoryId as ExpenseCategoryId | null) ?? null,
        });
        notify.success("Vendor added", { description: r.name });
        return { to: `${BASE}?tab=vendors` };
      }}
    />
  );
}

interface CategoryValues extends Record<string, unknown> {
  name: string;
  code: string;
  vatReclaimable: boolean;
  idempotencyKey: string;
}

const categoryFlow = defineCreateFlow<CategoryValues, FinanceSetup>({
  id: "finance.category.create",
  resource: "expenses",
  tier: "drawer",
  module: "M11",
  title: "Add expense category",
  submitLabel: "Add category",
  review: false,
  draft: false,
  initialValues: () => ({
    name: "",
    code: "",
    vatReclaimable: true,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "category",
      title: "Category",
      fields: () => [
        { name: "name", label: "Name", kind: "text", required: true },
        {
          name: "code",
          label: "Ledger code",
          kind: "text",
          required: true,
          description:
            "Lowercase and _, e.g. pool_chemicals. Postings go to expense:<code>; it can't change later.",
        },
        { name: "vatReclaimable", label: "Input VAT is reclaimable", kind: "switch" },
      ],
      validate: (v): Record<string, string> =>
        /^[a-z][a-z_]{1,39}$/.test(v.code.trim()) ? {} : { code: "Lowercase letters and _ only." },
    },
  ],
});

export function CategoryCreateRoute() {
  const setup = useFinanceSetup();
  const save = useSaveExpenseCategory();
  return (
    <CreateFlow
      data={setup.data}
      flow={categoryFlow}
      onSubmit={async (v) => {
        const c = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          code: v.code.trim(),
          vatReclaimable: v.vatReclaimable,
        });
        notify.success("Category added", { description: c.name });
        return { to: `${BASE}?tab=vendors` };
      }}
    />
  );
}
