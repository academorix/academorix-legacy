import { PageState } from "@/components/platform/page-states";
import { ResourceKpis, Notice } from "@/components/platform";
import {
  newIdempotencyKey,
  ocrValue,
  type ExpenseView,
  type FinanceSetup,
  type RecurringExpenseView,
  type VendorView,
  type FileRef as UploadedFile,
  type OcrJob,
} from "@academorix/api";
import {
  useDecideExpenses,
  useFileDownloadUrl,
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
import { Button, Chip, Tooltip } from "@heroui/react";
import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useT } from "@/components/i18n/i18n";
import {
  ModuleChip,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { FileLinkList } from "@/components/platform/files/file-link-list";
import { OcrReview } from "@/components/platform/files/ocr-review";
import { notify } from "@/components/platform/notify";
import { placeActions, useActionRunner, type ActionDef } from "@/components/platform/actions";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { moneyTotals } from "../labels";
import { PageShell, PageTabs } from "../layout";
import { DetailSkeleton, ErrorNote } from "../ui";
import {
  formatDateTime,
  money,
  MoneyText,
  NoAccess,
  NotePrompt,
  useCommerceToasts,
} from "../commerce/kit";
import { claimOrThrow } from "./claim-result";
import { expenseStatusLabel, ExpenseStatusPill, percentBps, useFinanceCan } from "./kit";
import { fieldHelp } from "../help/registry";
import { useAllOfLevel } from "@academorix/tenancy";
import { academyToday } from "../datetime";
import { ownStaffPayee } from "./expense-payee-model";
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

type Translate = ReturnType<typeof useT>;

const CLOSE = (t: Translate) => t("console.finance.expenses.detail.close");

const CADENCE_KEY = {
  monthly: "console.finance.expenses.cadence.monthly",
  quarterly: "console.finance.expenses.cadence.quarterly",
  yearly: "console.finance.expenses.cadence.yearly",
} as const satisfies Record<RecurrenceCadence, string>;

const payeeFrom = (key: string): ExpensePayee | null => {
  const [kind, id] = key.split(":");
  if (kind === "vendor" && id) return { kind: "vendor", vendorId: id as VendorId };
  if (kind === "staff" && id) return { kind: "staff", staffId: id as Id<"staff"> };
  return null;
};
const payeeOptions = (t: Translate, s: FinanceSetup) => [
  ...s.vendors
    .filter((v) => !v.archived)
    .map((v) => ({
      id: `vendor:${v.id}`,
      label: t("console.finance.expenses.payee.vendorOption", { name: v.name }),
    })),
  ...s.staff.map((p) => ({
    id: `staff:${p.id}`,
    label: t("console.finance.expenses.payee.reimburseOption", { name: p.name }),
  })),
];

// --- the table ------------------------------------------------------------------------------------

function DecisionCell({ e }: { e: ExpenseView }) {
  const t = useT();
  if (e.status !== "submitted")
    return <span className="type-small text-muted">{e.decidedByName ?? "—"}</span>;
  if (e.can.decide)
    return (
      <Chip color="accent" size="sm" variant="soft">
        <Chip.Label>{t("console.finance.expenses.decision.youCan")}</Chip.Label>
      </Chip>
    );
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={t("console.finance.expenses.decision.cantAria", {
          reason: e.can.blocker ?? t("console.finance.expenses.decision.notAllowed"),
        })}
        className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Chip size="sm" variant="soft">
          <Chip.Label>{t("console.finance.expenses.decision.someoneElse")}</Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">
        {e.can.blocker ?? t("console.finance.expenses.decision.cantDecide")}
      </Tooltip.Content>
    </Tooltip>
  );
}

const expenseColumns = (t: Translate): readonly ResourceColumn<ExpenseView>[] => [
  {
    id: "number",
    header: t("console.finance.expenses.col.expense"),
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
  {
    id: "description",
    header: t("console.finance.expenses.col.description"),
    card: "subtitle",
    value: (e) => e.description,
  },
  {
    id: "branch",
    header: t("console.finance.expenses.col.costCentre"),
    sortable: true,
    value: (e) => e.branch.name,
  },
  {
    id: "category",
    header: t("console.finance.expenses.col.category"),
    sortable: true,
    value: (e) => e.category.name,
  },
  {
    id: "payee",
    header: t("console.finance.expenses.col.payee"),
    value: (e) => e.payee.name,
    cell: (e) => (
      <span>
        {e.payee.name}
        <span className="type-small block text-muted">
          {e.payee.kind === "staff"
            ? t("console.finance.expenses.payee.reimbursement")
            : t("console.finance.expenses.payee.vendorBill")}
        </span>
      </span>
    ),
  },
  {
    id: "total",
    header: t("console.finance.expenses.col.total"),
    align: "end",
    sortable: true,
    card: "field",
    value: (e) => e.total.amountMinor,
    cell: (e) => (
      <span className="inline-flex items-center justify-end gap-1.5">
        {e.overThreshold ? (
          <Chip color="warning" size="sm" variant="soft">
            <Chip.Label>{t("console.finance.expenses.overThreshold")}</Chip.Label>
          </Chip>
        ) : null}
        <MoneyText value={e.total} />
      </span>
    ),
  },
  {
    id: "vat",
    header: t("console.finance.expenses.col.vat"),
    align: "end",
    value: (e) => e.vat.amountMinor,
    cell: (e) => (
      <span className="flex flex-col items-end">
        <MoneyText dashZero value={e.vat} />
        {e.vat.amountMinor ? (
          <span className="type-small text-muted">
            {e.vatReclaimable
              ? t("console.finance.expenses.vat.reclaimable")
              : t("console.finance.expenses.vat.notReclaimable")}
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "receipt",
    header: t("console.finance.expenses.col.receipt"),
    value: (e) => e.receipt?.name ?? "",
    cell: (e) =>
      e.receipt ? (
        <span className="inline-flex items-center gap-1 type-small" title={e.receipt.name}>
          <Paperclip aria-hidden className="size-3.5" />
          <span className="sr-only">{t("console.finance.expenses.receiptAttachedSr")} </span>
          <span className="max-w-32 truncate">{e.receipt.name}</span>
          <ReceiptScan fileId={e.receipt.fileId as Id<"file">} />
        </span>
      ) : (
        <span className="text-muted">{t("console.finance.expenses.none")}</span>
      ),
  },
  {
    id: "status",
    header: t("console.finance.expenses.col.status"),
    sortable: true,
    card: "status",
    value: (e) => expenseStatusLabel(t, e.status),
    cell: (e) => <ExpenseStatusPill status={e.status} />,
  },
  {
    id: "decision",
    header: t("console.finance.expenses.col.decision"),
    value: (e) => e.can.blocker ?? e.decidedByName ?? "",
    cell: (e) => <DecisionCell e={e} />,
  },
  {
    id: "submittedBy",
    header: t("console.finance.expenses.col.submittedBy"),
    defaultHidden: true,
    value: (e) => e.submittedByName,
  },
];

function ExpensesTab({ setup }: { setup: FinanceSetup }) {
  const t = useT();
  const allOf = useAllOfLevel();
  const { runBulk } = useCommerceToasts();
  const COLUMNS = useMemo(() => expenseColumns(t), [t]);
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
            label: t("console.finance.expenses.action.approve"),
            icon: <CircleCheck aria-hidden className="size-4" />,
            onAction: (rows: readonly ExpenseView[]) => decideRows(only("submitted")(rows)),
            confirm: (rows: readonly ExpenseView[]) => ({
              title: t("console.finance.expenses.bulk.approveTitle", {
                count: only("submitted")(rows).length,
              }),
              body: t("console.finance.expenses.bulk.approveBody", {
                total: moneyTotals(only("submitted")(rows).map((r) => r.total)),
              }),
              confirmLabel: t("console.finance.expenses.action.approve"),
              tone: "default" as const,
            }),
          },
          {
            id: "reject",
            label: t("console.finance.expenses.action.reject"),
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
            label: t("console.finance.expenses.action.markPaid"),
            icon: <CreditCard aria-hidden className="size-4" />,
            onAction: (rows: readonly ExpenseView[]) => payRows(only("approved")(rows)),
            confirm: (rows: readonly ExpenseView[]) => ({
              title: t("console.finance.expenses.bulk.payTitle", {
                count: only("approved")(rows).length,
              }),
              body: t("console.finance.expenses.bulk.payBody", {
                total: moneyTotals(only("approved")(rows).map((r) => r.total)),
              }),
              confirmLabel: t("console.finance.expenses.action.markPaid"),
              tone: "default" as const,
            }),
          },
        ]
      : []),
  ];

  const rowActions: RowAction<ExpenseView>[] = [
    {
      id: "open",
      label: t("console.finance.expenses.action.open"),
      onAction: (r) => void navigate(`${BASE}/${r.id}`),
    },
    ...(approve.can
      ? [
          {
            id: "approve",
            label: t("console.finance.expenses.action.approve"),
            onAction: (r: ExpenseView) => {
              if (r.can.decide) void decideRows([r]);
              else
                notify.warning(
                  r.can.blocker ?? t("console.finance.expenses.decision.cantDecideToast"),
                );
            },
          },
          {
            id: "reject",
            label: t("console.finance.expenses.action.reject"),
            tone: "danger" as const,
            onAction: (r: ExpenseView) => setRejecting([r]),
          },
        ]
      : []),
    ...(payCan.can
      ? [
          {
            id: "pay",
            label: t("console.finance.expenses.action.markPaid"),
            onAction: (r: ExpenseView) => {
              if (r.can.pay) void payRows([r]);
              else notify.warning(t("console.finance.expenses.onlyApprovedPaid"));
            },
          },
        ]
      : []),
  ];

  const statuses = ["submitted", "approved", "paid", "rejected"] as const;
  return (
    <div className="space-y-4">
      <ResourceKpis
        items={[
          { id: "total", label: t("console.finance.expenses.kpi.total"), value: (r) => r.length },
          {
            id: "submitted",
            label: t("console.finance.expenses.kpi.submitted"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "submitted").length,
          },
          {
            id: "submittedValue",
            label: t("console.finance.expenses.kpi.submittedValue"),
            money: (r) => r.filter((x) => x.status === "submitted").map((x) => x.total),
          },
          {
            id: "approved",
            label: t("console.finance.expenses.kpi.approved"),
            value: (r) => r.filter((x) => x.status === "approved").length,
          },
          {
            id: "paid",
            label: t("console.finance.expenses.kpi.paid"),
            value: (r) => r.filter((x) => x.status === "paid").length,
          },
        ]}
        label={t("console.finance.expenses.kpi.label")}
        rows={resource.rows}
      />
      <ResourceTable
        ariaLabel={t("console.finance.expenses.title")}
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="expenses"
        empty={{
          title: t("console.finance.expenses.empty"),
          description: t("console.finance.expenses.emptyWhy"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: t("console.finance.expenses.filter.status"),
            allLabel: t("console.finance.expenses.filter.allExpenses"),
            options: statuses.map((s) => ({
              id: s,
              label:
                s === "submitted"
                  ? t("console.finance.expenses.filter.approvalQueue")
                  : s === "approved"
                    ? t("console.finance.expenses.filter.awaitingPayment")
                    : expenseStatusLabel(t, s),
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) => v === ALL || r.status === v,
          },
          {
            id: "branch",
            label: t("console.finance.expenses.filter.costCentre"),
            allLabel: allOf("branch", t("console.finance.expenses.filter.allBranches")),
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
        searchPlaceholder={t("console.finance.expenses.search")}
      />
      <NotePrompt
        required
        confirmLabel={
          rejecting && rejecting.length > 1
            ? t("console.finance.expenses.reject.confirmMany", { count: rejecting.length })
            : t("console.finance.expenses.reject.title")
        }
        description={t("console.finance.expenses.reject.descriptionBulk")}
        isOpen={rejecting !== null}
        label={t("console.finance.expenses.reject.label")}
        title={t("console.finance.expenses.reject.title")}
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
    </div>
  );
}

// --- recurring + vendors ---------------------------------------------------------------------------

const recurringColumns = (t: Translate): readonly ResourceColumn<RecurringExpenseView>[] => [
  {
    id: "description",
    header: t("console.finance.expenses.recurring.col.expense"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.description,
  },
  {
    id: "payee",
    header: t("console.finance.expenses.col.payee"),
    card: "subtitle",
    value: (r) => r.payee.name,
  },
  {
    id: "branch",
    header: t("console.finance.expenses.col.costCentre"),
    value: (r) => r.branch.name,
  },
  {
    id: "category",
    header: t("console.finance.expenses.col.category"),
    value: (r) => r.category.name,
  },
  {
    id: "total",
    header: t("console.finance.expenses.recurring.col.each"),
    align: "end",
    card: "field",
    value: (r) => r.total.amountMinor,
    cell: (r) => <MoneyText value={r.total} />,
  },
  {
    id: "cadence",
    header: t("console.finance.expenses.recurring.col.every"),
    value: (r) => t(CADENCE_KEY[r.cadence]),
  },
  {
    id: "documents",
    header: t("console.finance.expenses.col.documents"),
    value: (r) => r.documentFileIds.length,
    cell: (r) => <FileLinkList fileIds={r.documentFileIds} />,
  },
  {
    id: "next",
    header: t("console.finance.expenses.recurring.col.next"),
    sortable: true,
    value: (r) => r.nextOn ?? "",
    cell: (r) =>
      r.active ? (
        r.nextOn ? (
          formatDate(r.nextOn)
        ) : (
          t("console.finance.expenses.recurring.ended")
        )
      ) : (
        <span className="text-muted">{t("console.finance.expenses.recurring.paused")}</span>
      ),
  },
  {
    id: "generated",
    header: t("console.finance.expenses.recurring.col.raised"),
    align: "end",
    value: (r) => r.generated,
  },
];

function RecurringTab() {
  const t = useT();
  const { toastError } = useCommerceToasts();
  const RECURRING_COLUMNS = useMemo(() => recurringColumns(t), [t]);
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
      notify.success(
        r.active
          ? t("console.finance.expenses.recurring.toastPaused")
          : t("console.finance.expenses.recurring.toastResumed"),
        { description: r.description },
      );
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <ResourceTable
      ariaLabel={t("console.finance.expenses.recurring.title")}
      columns={RECURRING_COLUMNS}
      csvFilename="recurring-expenses"
      empty={{
        title: t("console.finance.expenses.recurring.empty"),
        description: t("console.finance.expenses.recurring.emptyWhy"),
        pictogram: "invoice",
      }}
      getRowId={(r) => r.id}
      resource={resource}
      rowActions={
        manage.can
          ? [
              {
                id: "toggle",
                label: t("console.finance.expenses.recurring.toggle"),
                onAction: (r) => toggle(r),
              },
            ]
          : []
      }
      searchPlaceholder={t("console.finance.expenses.recurring.search")}
    />
  );
}

const vendorColumns = (t: Translate): readonly ResourceColumn<VendorView>[] => [
  {
    id: "name",
    header: t("console.finance.expenses.vendors.col.vendor"),
    isPrimary: true,
    sortable: true,
    value: (v) => v.name,
  },
  {
    id: "trn",
    header: t("console.finance.expenses.vendors.col.trn"),
    card: "subtitle",
    value: (v) => v.taxNumber ?? "",
    cell: (v) =>
      v.taxNumber ? (
        <span className="type-data">{v.taxNumber}</span>
      ) : (
        <span className="text-muted">{t("console.finance.expenses.vendors.notVatRegistered")}</span>
      ),
  },
  {
    id: "owed",
    header: t("console.finance.expenses.vendors.col.owed"),
    align: "end",
    sortable: true,
    card: "field",
    value: (v) => v.owed.amountMinor,
    cell: (v) => <MoneyText dashZero value={v.owed} />,
  },
  {
    id: "documents",
    header: t("console.finance.expenses.col.documents"),
    value: (v) => v.documentFileIds.length,
    cell: (v) => <FileLinkList fileIds={v.documentFileIds} />,
  },
];

function VendorsTab({ setup }: { setup: FinanceSetup }) {
  const t = useT();
  const VENDOR_COLUMNS = useMemo(() => vendorColumns(t), [t]);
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
        ariaLabel={t("console.finance.expenses.vendors.title")}
        columns={VENDOR_COLUMNS}
        csvFilename="vendors"
        empty={{
          title: t("console.finance.expenses.vendors.empty"),
          description: t("console.finance.expenses.vendors.emptyWhy"),
          pictogram: "invoice",
        }}
        getRowId={(v) => v.id}
        resource={resource}
        searchPlaceholder={t("console.finance.expenses.vendors.search")}
      />
      <section aria-labelledby="exp-cats">
        <h2 className="type-h3 mb-2" id="exp-cats">
          {t("console.finance.expenses.vendors.categories")}
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {setup.categories.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between rounded-surface border border-separator px-3 py-2"
            >
              <span>
                {c.name}
                <span className="type-small block text-muted">
                  <span className="type-data">expense:{c.code}</span>
                </span>
              </span>
              <span className="type-small text-muted">
                {c.vatReclaimable
                  ? t("console.finance.expenses.vendors.vatReclaimable")
                  : t("console.finance.expenses.vendors.noVatReclaim")}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** The receipt's scan as an icon and a word; a held-back file says why. */
function ReceiptScan({ fileId }: { fileId: Id<"file"> }) {
  const scan = useFileScan(fileId);
  return <FileScanChip state={scan.state} />;
}

/** The signed link, only mounted once the file is clean. */
function ReceiptOpen({ fileId, name }: { fileId: Id<"file">; name: string }) {
  const t = useT();
  const url = useFileDownloadUrl(fileId);
  return url.data ? (
    <a
      aria-label={t("console.money.r165.receipt.openA11y", { name })}
      className="type-small text-accent underline"
      href={url.data.url}
      rel="noopener noreferrer"
      target="_blank"
    >
      {t("console.money.r165.receipt.open")}
    </a>
  ) : null;
}

/** The receipt in a claim: name, scan state in words, and a link that opens only a clean file. */
function ReceiptPanel({ receipt }: { receipt: FileRef }) {
  const t = useT();
  const scan = useFileScan(receipt.fileId as Id<"file">);
  const help = fileScanHelpKey(scan.state);
  return (
    <div className="space-y-1.5">
      <p className="inline-flex flex-wrap items-center gap-2">
        <Paperclip aria-hidden className="size-4" />
        <span>{receipt.name}</span>
        <FileScanChip state={scan.state} />
        {scan.canOpen ? (
          <ReceiptOpen fileId={receipt.fileId as Id<"file">} name={receipt.name} />
        ) : null}
      </p>
      {help ? <p className="type-small text-muted">{t(help)}</p> : null}
    </div>
  );
}

// --- the page ---------------------------------------------------------------------------------------

export function ExpensesView() {
  const t = useT();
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
      <PageShell title={t("console.finance.expenses.title")} variant="list">
        <NoAccess what={t("console.finance.expenses.noAccessWhat")} />
      </PageShell>
    );

  const primary =
    tab === "recurring" && manage.can
      ? { label: t("console.finance.expenses.newRecurring"), to: `${BASE}/recurring/new` }
      : tab === "vendors" && manage.can
        ? { label: t("console.finance.expenses.addVendor"), to: `${BASE}/vendors/new` }
        : submit.can
          ? { label: t("console.finance.expenses.newExpense"), to: `${BASE}/new` }
          : null;

  return (
    <PageShell
      actions={
        <>
          <ModuleChip module="M11" status="live" />
          {tab === "vendors" && manage.can ? (
            <Button variant="secondary" onPress={() => void navigate(`${BASE}/categories/new`)}>
              {t("console.finance.expenses.addCategory")}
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
          ? t("console.finance.expenses.descriptionPolicy", {
              threshold: formatMoney({
                amountMinor: s.policy.approvalThresholdMinor,
                currency: s.currency,
              }),
              receipt: formatMoney({
                amountMinor: s.policy.receiptRequiredOverMinor,
                currency: s.currency,
              }),
            })
          : t("console.finance.expenses.description")
      }
      title={t("console.finance.expenses.title")}
      variant="list"
    >
      <PageState
        error={setup.error}
        isPending={!s}
        label={t("console.finance.expenses.loading")}
        onRetry={() => void setup.refetch()}
        rows={8}
      >
        {s ? (
          !view.can ? (
            <ExpensesTab setup={s} />
          ) : (
            <PageTabs
              ariaLabel={t("console.finance.expenses.views")}
              value={tab}
              onChange={(k) =>
                setParams(k === "expenses" ? {} : { tab: String(k) }, { replace: true })
              }
              tabs={[
                { id: "expenses", label: t("console.finance.expenses.tab.expenses") },
                { id: "recurring", label: t("console.finance.expenses.tab.recurring") },
                { id: "vendors", label: t("console.finance.expenses.tab.vendors") },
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
          )
        ) : null}
      </PageState>
    </PageShell>
  );
}

// --- detail ------------------------------------------------------------------------------------------

export function ExpenseDetailRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer kind="expense" ariaLabel={t("console.finance.expenses.detail.title")} size="md">
      <ExpenseDetail id={id} />
    </RouteDrawer>
  );
}

function ExpenseDetail({ id }: { id: string | undefined }) {
  const t = useT();
  const { runBulk } = useCommerceToasts();
  const q = useExpenses();
  const decide = useDecideExpenses();
  const pay = usePayExpenses();
  const [rejecting, setRejecting] = useState(false);
  const runner = useActionRunner();
  if (q.isError)
    return (
      <ResourceDrawer cancelLabel={CLOSE(t)} title={t("console.finance.expenses.detail.title")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer cancelLabel={CLOSE(t)} title={t("console.finance.expenses.detail.title")}>
        <DetailSkeleton label={t("console.finance.expenses.detail.loading")} rows={6} />
      </ResourceDrawer>
    );
  const e = q.data.find((x) => x.id === id);
  if (!e)
    return (
      <ResourceDrawer cancelLabel={CLOSE(t)} title={t("console.finance.expenses.detail.title")}>
        <p className="text-muted">{t("console.finance.expenses.detail.notFound")}</p>
      </ResourceDrawer>
    );
  // Approving a claim tells the person who submitted it (`people`); paying it moves money to
  // them or a vendor (`money`); rejecting asks for the reason in its own sheet (R1-11).
  const claimActions: ActionDef<ExpenseView>[] = [
    {
      id: "approve-claim",
      label: t("console.finance.expenses.action.approve"),
      needs: "one",
      cost: "people",
      allowed: e.status === "submitted" && e.can.decide,
      audience: () => 1,
      confirm: ([x]) => ({
        title: t("console.money.r165.approve.title", { number: x?.number ?? "" }),
        body: t("console.money.r165.approve.body", {
          amount: money(x!.total),
          name: x?.submittedByName ?? "",
        }),
        confirmLabel: t("console.finance.expenses.action.approve"),
        tone: "default",
      }),
      done: ([x]) => t("console.money.r165.approve.done", { number: x?.number ?? "" }),
      run: ([x]) =>
        claimOrThrow(decide.mutateAsync({ expenseIds: [x!.id as ExpenseId], approve: true })),
    },
    {
      id: "reject-claim",
      label: t("console.finance.expenses.action.reject"),
      needs: "one",
      cost: "people",
      tone: "danger",
      collects: true,
      allowed: e.status === "submitted" && e.can.decide,
      audience: () => 1,
      run: () => setRejecting(true),
    },
    {
      id: "pay-claim",
      label:
        e.payee.kind === "staff"
          ? t("console.finance.expenses.action.markReimbursed")
          : t("console.finance.expenses.action.markPaid"),
      needs: "one",
      cost: "money",
      allowed: e.status === "approved" && e.can.pay,
      amount: ([x]) => x?.total ?? null,
      subject: ([x]) => x?.payee.name ?? "",
      done: ([x]) => t("console.money.r165.pay.done", { number: x?.number ?? "" }),
      run: ([x]) => claimOrThrow(pay.mutateAsync({ expenseIds: [x!.id as ExpenseId] })),
    },
  ];
  const runClaim = (actionId: string) => {
    const placed = placeActions(claimActions, "record", [e]).find((a) => a.id === actionId);
    if (placed) void runner.run(placed, [e], { spot: "record", anchor: "menu" });
  };
  return (
    <>
      <ResourceDrawer
        cancelLabel={CLOSE(t)}
        meta={<ExpenseStatusPill status={e.status} />}
        primary={
          e.status === "submitted" && e.can.decide
            ? {
                label: t("console.finance.expenses.action.approve"),
                isPending: decide.isPending,
                onPress: () => runClaim("approve-claim"),
              }
            : e.status === "approved" && e.can.pay
              ? {
                  label:
                    e.payee.kind === "staff"
                      ? t("console.finance.expenses.action.markReimbursed")
                      : t("console.finance.expenses.action.markPaid"),
                  isPending: pay.isPending,
                  onPress: () => runClaim("pay-claim"),
                }
              : undefined
        }
        secondary={
          e.status === "submitted" && e.can.decide
            ? [
                {
                  label: t("console.finance.expenses.action.reject"),
                  variant: "danger-soft",
                  onPress: () => runClaim("reject-claim"),
                },
              ]
            : undefined
        }
        subtitle={`${e.payee.name} · ${e.branch.name}`}
        title={`${e.number} · ${money(e.total)}`}
      >
        <div className="space-y-6">
          {runner.host}
          {e.status === "submitted" && e.can.blocker ? (
            <Notice kind="warning">{e.can.blocker}</Notice>
          ) : null}
          <DrawerFacts
            items={[
              {
                label: t("console.finance.expenses.detail.description"),
                value: e.description,
                wide: true,
              },
              {
                label: t("console.finance.expenses.detail.incurred"),
                value: formatDate(e.incurredOn),
              },
              { label: t("console.finance.expenses.detail.category"), value: e.category.name },
              { label: t("console.finance.expenses.detail.costCentre"), value: e.branch.name },
              {
                label: t("console.finance.expenses.detail.payee"),
                value: t(
                  e.payee.kind === "staff"
                    ? "console.finance.expenses.detail.payeeStaff"
                    : "console.finance.expenses.detail.payeeVendor",
                  { name: e.payee.name },
                ),
              },
              { label: t("console.finance.expenses.detail.net"), value: money(e.net) },
              {
                label: t("console.finance.expenses.detail.vatRate", {
                  rate: percentBps(e.vatRateBps),
                }),
                value: money(e.vat),
              },
              {
                label: t("console.finance.expenses.detail.total"),
                value: <strong>{money(e.total)}</strong>,
              },
              { label: t("console.finance.expenses.detail.vatReclaim"), value: e.vatReclaimReason },
            ]}
          />
          <DrawerSection title={t("console.finance.expenses.detail.receipt")}>
            {e.receipt ? (
              <ReceiptPanel receipt={e.receipt} />
            ) : (
              <p className="text-muted">{t("console.finance.expenses.detail.noReceipt")}</p>
            )}
          </DrawerSection>
          <DrawerSection title={t("console.finance.expenses.detail.history")}>
            <DrawerFacts
              items={[
                {
                  label: t("console.finance.expenses.detail.submitted"),
                  value: `${e.submittedByName} · ${formatDateTime(e.submittedAt)}`,
                },
                {
                  label: t("console.finance.expenses.detail.decided"),
                  value: e.decidedAt ? `${e.decidedByName} · ${formatDateTime(e.decidedAt)}` : "—",
                },
                {
                  label: t("console.finance.expenses.detail.paid"),
                  value: e.paidAt ? formatDateTime(e.paidAt) : "—",
                },
                ...(e.decisionNote
                  ? [
                      {
                        label: t("console.finance.expenses.detail.note"),
                        value: e.decisionNote,
                        wide: true,
                      },
                    ]
                  : []),
                ...(e.recurringId
                  ? [
                      {
                        label: t("console.finance.expenses.detail.raisedBy"),
                        value: t("console.finance.expenses.detail.raisedByRecurring"),
                      },
                    ]
                  : []),
              ]}
            />
          </DrawerSection>
        </div>
      </ResourceDrawer>
      <NotePrompt
        required
        confirmLabel={t("console.finance.expenses.reject.title")}
        description={t("console.finance.expenses.reject.description")}
        isOpen={rejecting}
        label={t("console.finance.expenses.reject.label")}
        title={t("console.finance.expenses.reject.title")}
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

const today = () => academyToday();
const rateOf = (s: FinanceSetup, id: string) => s.vatRates.find((r) => r.id === id)?.bps ?? 0;

/** The receipt slot: uploads straight to the private bucket (purpose `expense_receipt`), keeps only a reference. */
function ReceiptSlot({
  value,
  onChange,
  onRead,
  error,
}: {
  value: FileRef | null;
  onChange: (f: FileRef | null) => void;
  /** The reviewed scan of the receipt (row 12.13): the form takes its total, date and merchant. */
  onRead?: (job: OcrJob) => void;
  error?: string;
}) {
  const t = useT();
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
        description={t("console.finance.expenses.receipt.help")}
        label={t("console.finance.expenses.receipt.label")}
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
      {value && status === "clean" && onRead ? (
        <OcrReview fileId={value.fileId} key={value.fileId} kind="receipt" onApply={onRead} />
      ) : null}
      {error ? <p className="type-small text-danger">{error}</p> : null}
    </div>
  );
}

/** The form values a reviewed receipt scan fills (only what it read, in the academy's currency). */
function receiptToExpense(
  job: Pick<OcrJob, "fields">,
  currency: string,
  todayIso: string,
): Partial<Pick<ExpenseValues, "totalMinor" | "incurredOn" | "description">> {
  const out: Partial<Pick<ExpenseValues, "totalMinor" | "incurredOn" | "description">> = {};
  const total = ocrValue(job, "total");
  const cur = ocrValue(job, "currency");
  if (total && /^\d+$/.test(total) && (!cur || cur === currency)) out.totalMinor = Number(total);
  const on = ocrValue(job, "issued_on");
  if (on && /^\d{4}-\d{2}-\d{2}$/.test(on) && on <= todayIso) out.incurredOn = on;
  const merchant = ocrValue(job, "merchant_name")?.trim();
  if (merchant && merchant.length >= 3) out.description = merchant.slice(0, 200);
  return out;
}

/** `payee` presets the payee (`staff:<staff id>` from a staff profile's "Record an expense"). */
const expenseFlow = (t: Translate, payee: string | null = null) =>
  defineCreateFlow<ExpenseValues, FinanceSetup>({
    id: "finance.expense.submit",
    resource: "expenses",
    tier: "drawer",
    module: "M11",
    title: t("console.finance.expenses.flow.title"),
    description: t("console.finance.expenses.flow.description"),
    submitLabel: t("console.finance.expenses.flow.submit"),
    review: true,
    initialValues: (s) => ({
      branchScopeId: null,
      categoryId: null,
      payee: payee && payeeFrom(payee) ? payee : ownStaffPayee(s),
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
        title: t("console.finance.expenses.flow.stepExpense"),
        fields: (s) => [
          {
            name: "branchScopeId",
            label: t("console.finance.expenses.field.costCentreBranch"),
            kind: "select",
            required: true,
            options: s.branches.map((b) => ({ id: b.id, label: b.name })),
          },
          {
            name: "categoryId",
            label: t("console.finance.expenses.field.category"),
            kind: "select",
            required: true,
            options: s.categories.map((c) => ({ id: c.id, label: c.name })),
          },
          {
            name: "payee",
            label: t("console.finance.expenses.field.payee"),
            kind: "select",
            required: true,
            wide: true,
            description: t("console.finance.expenses.field.payeeHelp"),
            options: payeeOptions(t, s),
          },
          {
            name: "description",
            label: t("console.finance.expenses.field.description"),
            kind: "text",
            required: true,
            wide: true,
          },
          {
            name: "incurredOn",
            label: t("console.finance.expenses.field.incurredOn"),
            kind: "date",
            required: true,
          },
        ],
        validate: (v) => {
          const e: Record<string, string> = {};
          if (v.description.trim().length < 3)
            e.description = t("console.finance.expenses.error.min3");
          if (v.incurredOn && v.incurredOn > today())
            e.incurredOn = t("console.finance.expenses.error.future");
          return e;
        },
      },
      {
        id: "amount",
        title: t("console.finance.expenses.flow.stepAmount"),
        fields: (s) => [
          {
            name: "totalMinor",
            help: fieldHelp("newExpense", "total"),
            label: t("console.finance.expenses.field.totalInclVat"),
            kind: "money",
            currency: s.currency,
            required: true,
          },
          {
            name: "vatRate",
            help: fieldHelp("newExpense", "vatRate"),
            label: t("console.finance.expenses.field.vat"),
            kind: "select",
            required: true,
            options: s.vatRates.map((r) => ({ id: r.id, label: r.label })),
          },
        ],
        render: ({ values, set, errors, showErrors, data }) => (
          <ReceiptSlot
            error={showErrors ? errors.receipt : undefined}
            value={values.receipt}
            onChange={(f) => set("receipt", f)}
            onRead={(job) => {
              const read = receiptToExpense(job, data.currency, today());
              if (read.totalMinor !== undefined) set("totalMinor", read.totalMinor);
              if (read.incurredOn) set("incurredOn", read.incurredOn);
              // Never overwrite what the person already typed.
              if (read.description && !values.description.trim())
                set("description", read.description);
            }}
          />
        ),
        validate: (v, s) => {
          const e: Record<string, string> = {};
          if (v.totalMinor !== null && v.totalMinor <= 0)
            e.totalMinor = t("console.finance.expenses.error.positive");
          if ((v.totalMinor ?? 0) > s.policy.receiptRequiredOverMinor && !v.receipt)
            e.receipt = t("console.finance.expenses.error.receiptRequired", {
              amount: formatMoney({
                amountMinor: s.policy.receiptRequiredOverMinor,
                currency: s.currency,
              }),
            });
          return e;
        },
        summarize: (v, s) => {
          if (v.totalMinor === null) return [];
          const { netMinor, vatMinor } = expenseVat(v.totalMinor, rateOf(s, v.vatRate));
          const m = (n: number) => formatMoney({ amountMinor: n, currency: s.currency });
          return [
            { label: t("console.finance.expenses.summary.net"), value: m(netMinor) },
            { label: t("console.finance.expenses.summary.vat"), value: m(vatMinor) },
            {
              label: t("console.finance.expenses.summary.receipt"),
              value: v.receipt?.name ?? t("console.finance.expenses.none"),
            },
            ...(v.totalMinor > s.policy.approvalThresholdMinor
              ? [
                  {
                    label: t("console.finance.expenses.summary.approval"),
                    value: t("console.finance.expenses.summary.overThreshold"),
                  },
                ]
              : []),
          ];
        },
      },
    ],
  });

export function ExpenseCreateRoute() {
  const t = useT();
  const [params] = useSearchParams();
  const payee = params.get("payee");
  const flow = useMemo(() => expenseFlow(t, payee), [t, payee]);
  const setup = useFinanceSetup();
  const submit = useSubmitExpense();
  return (
    <CreateFlow
      data={setup.data}
      flow={flow}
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
        notify.success(t("console.finance.expenses.toast.submitted", { number: e.number }), {
          description: e.vat.amountMinor
            ? t("console.finance.expenses.toast.submittedVat", {
                vat: money(e.vat),
                reason: e.vatReclaimReason.toLowerCase(),
              })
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
  documents: UploadedFile[];
  idempotencyKey: string;
}

/** A record's papers (contract, lease, trade licence): `finance_document` uploads, refs only. */
function DocumentsSlot({
  value,
  onChange,
}: {
  value: UploadedFile[];
  onChange: (v: UploadedFile[]) => void;
}) {
  const t = useT();
  return (
    <FileDropzone
      multiple
      maxFiles={10}
      accept={["application/pdf", "image/*"]}
      description={t("console.finance.expenses.documents.help")}
      label={t("console.finance.expenses.documents.label")}
      purpose="finance_document"
      value={value}
      onChange={onChange}
    />
  );
}

const recurringFlow = (t: Translate) =>
  defineCreateFlow<RecurringValues, FinanceSetup>({
    id: "finance.expense.recurring",
    resource: "expenses",
    tier: "drawer",
    module: "M11",
    title: t("console.finance.expenses.recurringFlow.title"),
    description: t("console.finance.expenses.recurringFlow.description"),
    submitLabel: t("console.finance.expenses.recurringFlow.submit"),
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
      documents: [],
      idempotencyKey: newIdempotencyKey(),
    }),
    steps: [
      {
        id: "details",
        title: t("console.finance.expenses.recurringFlow.stepDetails"),
        fields: (s) => [
          {
            name: "description",
            label: t("console.finance.expenses.field.description"),
            kind: "text",
            required: true,
            wide: true,
          },
          {
            name: "payee",
            label: t("console.finance.expenses.field.payee"),
            kind: "select",
            required: true,
            wide: true,
            options: payeeOptions(t, s),
          },
          {
            name: "branchScopeId",
            label: t("console.finance.expenses.field.costCentre"),
            kind: "select",
            required: true,
            options: s.branches.map((b) => ({ id: b.id, label: b.name })),
          },
          {
            name: "categoryId",
            label: t("console.finance.expenses.field.category"),
            kind: "select",
            required: true,
            options: s.categories.map((c) => ({ id: c.id, label: c.name })),
          },
          {
            name: "totalMinor",
            label: t("console.finance.expenses.field.eachTime"),
            kind: "money",
            currency: s.currency,
            required: true,
          },
          {
            name: "vatRate",
            label: t("console.finance.expenses.field.vat"),
            kind: "select",
            required: true,
            options: s.vatRates.map((r) => ({ id: r.id, label: r.label })),
          },
          {
            name: "cadence",
            help: fieldHelp("recurringExpense", "cadence"),
            label: t("console.finance.expenses.field.every"),
            kind: "select",
            required: true,
            options: (["monthly", "quarterly", "yearly"] as const).map((id) => ({
              id,
              label: t(CADENCE_KEY[id]),
            })),
          },
          {
            name: "startsOn",
            label: t("console.finance.expenses.field.firstOn"),
            kind: "date",
            required: true,
          },
          {
            name: "endsOn",
            help: fieldHelp("recurringExpense", "endsOn"),
            label: t("console.finance.expenses.field.endsOn"),
            kind: "date",
            description: t("console.finance.expenses.field.endsOnHelp"),
          },
        ],
        render: ({ values, set }) => (
          <DocumentsSlot value={values.documents} onChange={(d) => set("documents", d)} />
        ),
        validate: (v) => {
          const e: Record<string, string> = {};
          if (v.description.trim().length < 3)
            e.description = t("console.finance.expenses.error.min3");
          if (v.totalMinor !== null && v.totalMinor <= 0)
            e.totalMinor = t("console.finance.expenses.error.positive");
          if (v.endsOn && v.startsOn && v.endsOn < v.startsOn)
            e.endsOn = t("console.finance.expenses.error.endsBeforeStart");
          return e;
        },
      },
    ],
  });

export function RecurringCreateRoute() {
  const t = useT();
  const flow = useMemo(() => recurringFlow(t), [t]);
  const setup = useFinanceSetup();
  const save = useSaveRecurringExpense();
  return (
    <CreateFlow
      data={setup.data}
      flow={flow}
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
          documentFileIds: v.documents.map((f) => f.id),
        });
        notify.success(t("console.finance.expenses.toast.recurringCreated"), {
          description: r.nextOn
            ? t("console.finance.expenses.toast.nextOn", { date: formatDate(r.nextOn) })
            : r.description,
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
  documents: UploadedFile[];
  idempotencyKey: string;
}

const vendorFlow = (t: Translate) =>
  defineCreateFlow<VendorValues, FinanceSetup>({
    id: "finance.vendor.create",
    resource: "expenses",
    tier: "drawer",
    module: "M11",
    title: t("console.finance.expenses.addVendor"),
    submitLabel: t("console.finance.expenses.addVendor"),
    review: false,
    draft: false,
    initialValues: () => ({
      name: "",
      taxNumber: "",
      defaultCategoryId: null,
      documents: [],
      idempotencyKey: newIdempotencyKey(),
    }),
    steps: [
      {
        id: "vendor",
        title: t("console.finance.expenses.vendorFlow.step"),
        fields: (s) => [
          {
            name: "name",
            label: t("console.finance.expenses.field.name"),
            kind: "text",
            required: true,
            wide: true,
          },
          {
            name: "taxNumber",
            label: t("console.finance.expenses.field.trn"),
            kind: "text",
            description: t("console.finance.expenses.field.trnHelp"),
          },
          {
            name: "defaultCategoryId",
            label: t("console.finance.expenses.field.usualCategory"),
            kind: "select",
            options: s.categories.map((c) => ({ id: c.id, label: c.name })),
          },
        ],
        render: ({ values, set }) => (
          <DocumentsSlot value={values.documents} onChange={(d) => set("documents", d)} />
        ),
        validate: (v) => {
          const e: Record<string, string> = {};
          if (v.name.trim().length < 2) e.name = t("console.finance.expenses.error.min2");
          const trn = v.taxNumber.replace(/\s+/g, "");
          if (trn && !/^\d{15}$/.test(trn)) e.taxNumber = t("console.finance.expenses.error.trn");
          return e;
        },
      },
    ],
  });

export function VendorCreateRoute() {
  const t = useT();
  const flow = useMemo(() => vendorFlow(t), [t]);
  const setup = useFinanceSetup();
  const save = useSaveVendor();
  return (
    <CreateFlow
      data={setup.data}
      flow={flow}
      onSubmit={async (v) => {
        const r = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          taxNumber: v.taxNumber.replace(/\s+/g, "") || null,
          defaultCategoryId: (v.defaultCategoryId as ExpenseCategoryId | null) ?? null,
          documentFileIds: v.documents.map((f) => f.id),
        });
        notify.success(t("console.finance.expenses.toast.vendorAdded"), { description: r.name });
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

const categoryFlow = (t: Translate) =>
  defineCreateFlow<CategoryValues, FinanceSetup>({
    id: "finance.category.create",
    resource: "expenses",
    tier: "drawer",
    module: "M11",
    title: t("console.finance.expenses.categoryFlow.title"),
    submitLabel: t("console.finance.expenses.addCategory"),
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
        title: t("console.finance.expenses.categoryFlow.step"),
        fields: () => [
          {
            name: "name",
            label: t("console.finance.expenses.field.name"),
            kind: "text",
            required: true,
          },
          {
            name: "code",
            label: t("console.finance.expenses.field.ledgerCode"),
            kind: "text",
            required: true,
            description: t("console.finance.expenses.field.ledgerCodeHelp"),
          },
          {
            name: "vatReclaimable",
            help: fieldHelp("expenseCategory", "vatReclaimable"),
            label: t("console.finance.expenses.field.vatReclaimable"),
            kind: "switch",
          },
        ],
        validate: (v): Record<string, string> =>
          /^[a-z][a-z_]{1,39}$/.test(v.code.trim())
            ? {}
            : { code: t("console.finance.expenses.error.code") },
      },
    ],
  });

export function CategoryCreateRoute() {
  const t = useT();
  const flow = useMemo(() => categoryFlow(t), [t]);
  const setup = useFinanceSetup();
  const save = useSaveExpenseCategory();
  return (
    <CreateFlow
      data={setup.data}
      flow={flow}
      onSubmit={async (v) => {
        const c = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          code: v.code.trim(),
          vatReclaimable: v.vatReclaimable,
        });
        notify.success(t("console.finance.expenses.toast.categoryAdded"), { description: c.name });
        return { to: `${BASE}?tab=vendors` };
      }}
    />
  );
}
