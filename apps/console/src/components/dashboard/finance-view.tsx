import type { AdminInvoiceRow } from "@academorix/api";
import { formatMoney, type InvoiceStatus } from "@academorix/domain";
import { Bell, CircleXmark, CreditCard } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import {
  GatedButton,
  ResourceDetail,
  ResourceForm,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type FormField,
  type ResourceColumn,
  type RowAction,
} from "./crud";
import { useConsoleList, type InvoiceRecord } from "./refine";
import { HistoryTab } from "./audit";
import { formatDate } from "./format";
import { moneyTotals, plural } from "./labels";
import { INVOICE_LABEL, InvoiceChip } from "./status";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi, moneySum } from "./analytics";
import { ALL } from "./filters";

const STATUSES: readonly InvoiceStatus[] = [
  "overdue",
  "issued",
  "partially_paid",
  "paid",
  "draft",
  "void",
];
const OPEN: ReadonlySet<InvoiceStatus> = new Set(["issued", "partially_paid", "overdue"]);

const money = (m: { amountMinor: number; currency: string }) => formatMoney(m);

// --- invoices ---------------------------------------------------------------------------

type InvoiceForm = {
  athlete: string;
  description: string;
  amount: number | null;
  dueOn: string | null;
  notes: string;
};
const BLANK_INVOICE: InvoiceForm = {
  athlete: "",
  description: "",
  amount: null,
  dueOn: null,
  notes: "",
};

const INVOICE_COLUMNS: readonly ResourceColumn<AdminInvoiceRow>[] = [
  {
    id: "number",
    header: "Invoice",
    isPrimary: true,
    sortable: true,
    value: (r) => r.number,
    cell: (r) => <span className="type-data font-semibold whitespace-nowrap">{r.number}</span>,
  },
  {
    id: "athlete",
    header: "Athlete",
    sortable: true,
    card: "subtitle",
    value: (r) => r.athleteName,
  },
  { id: "payer", header: "Payer", sortable: true, value: (r) => r.payerName },
  {
    id: "team",
    header: "Team",
    sortable: true,
    defaultHidden: true,
    value: (r) => r.teamName ?? "",
  },
  {
    id: "issued",
    header: "Issued",
    sortable: true,
    defaultHidden: true,
    value: (r) => r.issuedOn,
    cell: (r) => <span className="type-data">{formatDate(r.issuedOn)}</span>,
  },
  {
    id: "due",
    header: "Due",
    sortable: true,
    card: "field",
    value: (r) => r.dueOn,
    cell: (r) => <span className="type-data">{formatDate(r.dueOn)}</span>,
  },
  {
    id: "total",
    header: "Total",
    align: "end",
    sortable: true,
    value: (r) => r.total.amountMinor,
    cell: (r) => money(r.total),
  },
  {
    id: "amountDue",
    header: "Amount due",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.amountDue.amountMinor,
    cell: (r) =>
      r.amountDue.amountMinor ? money(r.amountDue) : <span className="text-muted">—</span>,
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => INVOICE_LABEL(r.status),
    cell: (r) => <InvoiceChip status={r.status} />,
  },
];

function InvoiceDetail({ row, onClose }: { row: AdminInvoiceRow; onClose: () => void }) {
  return (
    <ResourceDetail
      isOpen
      actions={
        <>
          <GatedButton module="M6" variant="secondary">
            Record payment
          </GatedButton>
          <GatedButton module="M6" variant="danger-soft">
            Void
          </GatedButton>
        </>
      }
      sections={[
        {
          title: "Summary",
          fields: [
            { label: "Status", value: <InvoiceChip status={row.status} /> },
            {
              label: "Amount due",
              value: <span className="type-data">{money(row.amountDue)}</span>,
            },
            { label: "Issued", value: formatDate(row.issuedOn) },
            { label: "Due", value: formatDate(row.dueOn) },
            { label: "Athlete", value: row.athleteName },
            { label: "Payer", value: row.payerName },
            ...(row.paidOn ? [{ label: "Paid on", value: formatDate(row.paidOn) }] : []),
          ],
        },
        {
          title: "Lines",
          content: (
            <table className="w-full text-sm">
              <caption className="sr-only">Invoice lines</caption>
              <thead>
                <tr className="type-label text-muted">
                  <th className="py-1 text-start font-semibold" scope="col">
                    Item
                  </th>
                  <th className="py-1 text-end font-semibold" scope="col">
                    Qty
                  </th>
                  <th className="py-1 text-end font-semibold" scope="col">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody className="type-data">
                {row.lines.map((l, i) => (
                  <tr key={i} className="border-t border-separator">
                    <th className="py-1.5 text-start font-normal" scope="row">
                      {l.description}
                    </th>
                    <td className="py-1.5 text-end">{l.quantity}</td>
                    <td className="py-1.5 text-end">{money(l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="type-data">
                {row.discount.amountMinor ? (
                  <tr className="border-t border-separator text-muted">
                    <th className="py-1 text-start font-normal" colSpan={2} scope="row">
                      Discount
                    </th>
                    <td className="py-1 text-end">−{money(row.discount)}</td>
                  </tr>
                ) : null}
                <tr className="border-t border-separator text-muted">
                  <th className="py-1 text-start font-normal" colSpan={2} scope="row">
                    Tax
                  </th>
                  <td className="py-1 text-end">{money(row.tax)}</td>
                </tr>
                <tr className="border-t border-separator font-semibold">
                  <th className="py-1 text-start" colSpan={2} scope="row">
                    Total
                  </th>
                  <td className="py-1 text-end">{money(row.total)}</td>
                </tr>
              </tfoot>
            </table>
          ),
        },
        { title: "History", content: <HistoryTab id={row.id} limit={8} targetType="invoice" /> },
      ]}
      subtitle={`${row.athleteName} · ${row.payerName}`}
      title={`Invoice ${row.number}`}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}

const INVOICE_ACTIONS = (onView: (r: AdminInvoiceRow) => void): RowAction<AdminInvoiceRow>[] => [
  { id: "view", label: "View", onAction: onView },
  {
    id: "pay",
    label: "Record payment",
    icon: <CreditCard aria-hidden className="size-4" />,
    availableIn: "M6",
  },
  {
    id: "remind",
    label: "Send reminder",
    icon: <Bell aria-hidden className="size-4" />,
    availableIn: "M6",
  },
  {
    id: "void",
    label: "Void",
    tone: "danger",
    icon: <CircleXmark aria-hidden className="size-4" />,
    availableIn: "M6",
    confirm: (r) => ({
      title: `Void invoice ${r.number}?`,
      body: "A void invoice stays on the ledger with a reversing entry; it can't be reopened.",
      confirmLabel: "Void invoice",
    }),
  },
];

export function FinanceView() {
  const list = useConsoleList<InvoiceRecord>("invoices");
  const invoices = useResource<AdminInvoiceRow, InvoiceForm>({
    noun: "invoice",
    plural: "invoices",
    module: "M6",
    list,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [status, setStatus] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);
  const selected = invoices.rows?.find((r) => r.id === openId) ?? null;
  const currency = invoices.rows?.[0]?.total.currency ?? "AED";

  const summary = useMemo(() => {
    const all = invoices.rows ?? [];
    const open = all.filter((i) => OPEN.has(i.status));
    const overdue = all.filter((i) => i.status === "overdue");
    const paid = all.filter((i) => i.status === "paid");
    return {
      outstanding: moneySum(open.map((i) => i.amountDue)),
      openCount: open.length,
      overdue: moneySum(overdue.map((i) => i.amountDue)),
      overdueCount: overdue.length,
      collected: moneySum(paid.map((i) => i.total)),
      paidCount: paid.length,
    };
  }, [invoices.rows]);

  const fields: FormField<InvoiceForm>[] = [
    { name: "athlete", label: "Athlete", kind: "text", required: true },
    {
      name: "description",
      label: "Line description",
      kind: "text",
      required: true,
      placeholder: "Private session pack × 10",
    },
    {
      name: "amount",
      label: "Amount",
      kind: "money",
      currency,
      required: true,
      description: "Tax is added from the branch's region.",
    },
    { name: "dueOn", label: "Due on", kind: "date", required: true },
    { name: "notes", label: "Notes for the payer", kind: "textarea" },
  ];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={invoices.rows?.length}
        description="Invoices billed to families — one per membership period, plus one-off charges."
        module="M6"
        primary={{ label: "New invoice", module: "M6" }}
        secondary={
          <Button size="sm" variant="ghost" onPress={() => setPreview(true)}>
            Preview form
          </Button>
        }
        status="live"
        title="Invoices"
      />

      {!invoices.rows ? (
        <KpiStripSkeleton count={3} label="Invoice totals" />
      ) : (
        <KpiStrip label="Invoice totals">
          <MetricKpi
            detail={plural(summary.openCount, "open invoice")}
            label="Outstanding"
            {...summary.outstanding}
            {...toggle("open")}
          />
          <MetricKpi
            detail={
              summary.overdueCount
                ? plural(summary.overdueCount, "invoice") + " past due"
                : "Nothing overdue"
            }
            label="Overdue"
            tone={summary.overdueCount ? "danger" : undefined}
            {...summary.overdue}
            {...toggle("overdue")}
          />
          <MetricKpi
            detail={plural(summary.paidCount, "paid invoice")}
            label="Collected"
            {...summary.collected}
            {...toggle("paid")}
          />
        </KpiStrip>
      )}

      <ResourceTable
        ariaLabel="Invoices"
        bulkActions={[
          {
            id: "remind",
            label: "Send reminder",
            icon: <Bell aria-hidden className="size-4" />,
            availableIn: "M6",
          },
          {
            id: "void",
            label: "Void",
            tone: "danger",
            availableIn: "M6",
            confirm: (rows) => ({
              title: `Void ${plural(rows.length, "invoice")}?`,
              body: "Voided invoices stay on the ledger with reversing entries.",
              confirmLabel: "Void",
            }),
          },
        ]}
        columns={INVOICE_COLUMNS}
        csvFilename="invoices"
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All statuses",
            options: [
              { id: "open", label: "Open (due or overdue)" },
              ...STATUSES.map((s) => ({ id: s, label: INVOICE_LABEL(s) })),
            ],
            match: (r, v) => (v === "open" ? OPEN.has(r.status) : r.status === v),
            value: status,
            onChange: setStatus,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "due", direction: "descending" }}
        resource={invoices}
        rowActions={INVOICE_ACTIONS((r) => setOpenId(r.id))}
        searchPlaceholder="Invoice, athlete or payer"
        onView={(r) => setOpenId(r.id)}
      />

      {selected ? <InvoiceDetail row={selected} onClose={() => setOpenId(null)} /> : null}
      <ResourceForm<InvoiceForm>
        fields={fields}
        initialValues={BLANK_INVOICE}
        isOpen={preview}
        module="M6"
        submitLabel="Issue invoice"
        title="Invoice form"
        onOpenChange={setPreview}
      />
    </div>
  );
}

// --- payments (derived: settled invoices) ------------------------------------------------

type PaymentRow = AdminInvoiceRow & { paidOn: string };

const PAYMENT_COLUMNS: readonly ResourceColumn<PaymentRow>[] = [
  {
    id: "paidOn",
    header: "Paid on",
    isPrimary: true,
    sortable: true,
    value: (r) => r.paidOn,
    cell: (r) => <span className="type-data font-semibold">{formatDate(r.paidOn)}</span>,
  },
  { id: "payer", header: "Paid by", sortable: true, card: "subtitle", value: (r) => r.payerName },
  { id: "athlete", header: "Athlete", sortable: true, card: "field", value: (r) => r.athleteName },
  {
    id: "invoice",
    header: "Invoice",
    sortable: true,
    value: (r) => r.number,
    cell: (r) => <span className="type-data">{r.number}</span>,
  },
  {
    id: "amount",
    header: "Amount",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.total.amountMinor,
    cell: (r) => money(r.total),
  },
  {
    id: "status",
    header: "Status",
    card: "status",
    value: (r) => INVOICE_LABEL(r.status),
    cell: (r) => <InvoiceChip status={r.status} />,
  },
];

/** Payments, derived from settled invoices until the M6 ledger exposes transactions. */
export function PaymentsView() {
  const list = useConsoleList<InvoiceRecord>("invoices");
  const data = useMemo(
    () => list.data?.filter((i): i is PaymentRow => i.paidOn !== null),
    [list.data],
  );
  const payments = useResource<PaymentRow>({
    noun: "payment",
    plural: "payments",
    module: "M6",
    list: { ...list, data },
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const selected = payments.rows?.find((r) => r.id === openId) ?? null;
  const total = moneyTotals((payments.rows ?? []).map((r) => r.total));
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={payments.rows?.length}
        description={
          <>
            Money received, from settled invoices ({total} in total). Card, wallet and desk
            payments, refunds and the transaction ledger arrive with M6.
          </>
        }
        module="M6"
        primary={{ label: "Record payment", module: "M6" }}
        status="partial"
        title="Payments"
      />
      <ResourceTable
        ariaLabel="Payments"
        bulkActions={[{ id: "receipt", label: "Send receipts", availableIn: "M6" }]}
        columns={PAYMENT_COLUMNS}
        csvFilename="payments"
        getRowId={(r) => r.id}
        initialSort={{ column: "paidOn", direction: "descending" }}
        resource={payments}
        rowActions={[
          { id: "view", label: "View invoice", onAction: (r) => setOpenId(r.id) },
          { id: "refund", label: "Refund", tone: "danger", availableIn: "M6" },
        ]}
        searchPlaceholder="Payer, athlete or invoice"
        onView={(r) => setOpenId(r.id)}
      />
      {selected ? <InvoiceDetail row={selected} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}
