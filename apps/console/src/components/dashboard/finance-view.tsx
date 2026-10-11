import type { AdminInvoiceRow } from "@academorix/api";
import { formatMoney, type InvoiceStatus } from "@academorix/domain";
import { Bell, CircleXmark, CreditCard, Xmark } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useNavigate, useSearchParams } from "react-router";
import { useMemo, useState } from "react";

import { useOpenRecord } from "@/components/platform/records/use-open-record";
import { useI18n } from "@/lib/i18n";

import {
  ResourceDetail,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
  type RowAction,
} from "./crud";
import { useConsoleList, type InvoiceRecord } from "./refine";
import { formatDate } from "./format";
import { moneyTotals } from "./labels";
import { INVOICE_LABEL, InvoiceChip } from "./status";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi, moneySum } from "./analytics";
import { ALL } from "./filters";
import {
  OPEN_STATUSES,
  RecordPaymentSheet,
  VoidInvoicesDialog,
  useInvoiceCan,
  useRemind,
} from "./commerce/invoice-actions";

const STATUSES: readonly InvoiceStatus[] = [
  "overdue",
  "issued",
  "partially_paid",
  "paid",
  "draft",
  "void",
];
const OPEN = OPEN_STATUSES;

const money = (m: { amountMinor: number; currency: string }) => formatMoney(m);

type Translate = ReturnType<typeof useI18n>["t"];

// --- invoices ---------------------------------------------------------------------------

const invoiceColumns = (t: Translate): readonly ResourceColumn<AdminInvoiceRow>[] => [
  {
    id: "number",
    header: t("console.finance.invoices.col.invoice"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.number,
    cell: (r) => <span className="type-data font-semibold whitespace-nowrap">{r.number}</span>,
  },
  {
    id: "athlete",
    header: t("console.finance.invoices.col.athlete"),
    sortable: true,
    card: "subtitle",
    value: (r) => r.athleteName,
  },
  {
    id: "payer",
    header: t("console.finance.invoices.col.payer"),
    sortable: true,
    value: (r) => r.payerName,
  },
  {
    id: "team",
    header: t("console.finance.invoices.col.team"),
    sortable: true,
    defaultHidden: true,
    value: (r) => r.teamName ?? "",
  },
  {
    id: "issued",
    header: t("console.finance.invoices.col.issued"),
    sortable: true,
    defaultHidden: true,
    value: (r) => r.issuedOn,
    cell: (r) => <span className="type-data">{formatDate(r.issuedOn)}</span>,
  },
  {
    id: "due",
    header: t("console.finance.invoices.col.due"),
    sortable: true,
    card: "field",
    value: (r) => r.dueOn,
    cell: (r) => <span className="type-data">{formatDate(r.dueOn)}</span>,
  },
  {
    id: "total",
    header: t("console.finance.invoices.col.total"),
    align: "end",
    sortable: true,
    value: (r) => r.total.amountMinor,
    cell: (r) => money(r.total),
  },
  {
    id: "amountDue",
    header: t("console.finance.invoices.col.amountDue"),
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.amountDue.amountMinor,
    cell: (r) =>
      r.amountDue.amountMinor ? money(r.amountDue) : <span className="text-muted">—</span>,
  },
  {
    id: "status",
    header: t("console.finance.invoices.col.status"),
    sortable: true,
    card: "status",
    value: (r) => INVOICE_LABEL(r.status),
    cell: (r) => <InvoiceChip status={r.status} />,
  },
];

function InvoiceDetail({
  row,
  onClose,
  onRecord,
  onVoid,
}: {
  row: AdminInvoiceRow;
  onClose: () => void;
  onRecord: (r: AdminInvoiceRow) => void;
  onVoid: (r: AdminInvoiceRow) => void;
}) {
  const { t } = useI18n();
  const can = useInvoiceCan();
  const open = OPEN.has(row.status);
  const remind = useRemind();
  return (
    <ResourceDetail
      isOpen
      actions={
        open ? (
          <>
            {can.record ? (
              <Button size="sm" variant="secondary" onPress={() => onRecord(row)}>
                {t("console.finance.invoices.recordPayment")}
              </Button>
            ) : null}
            {can.manage ? (
              <Button
                isPending={remind.isPending}
                size="sm"
                variant="secondary"
                onPress={() => void remind([row])}
              >
                {t("console.finance.invoices.sendReminder")}
              </Button>
            ) : null}
            {can.manage ? (
              <Button size="sm" variant="danger-soft" onPress={() => onVoid(row)}>
                {t("console.finance.invoices.void")}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
      sections={[
        {
          title: t("console.finance.invoices.detail.summary"),
          fields: [
            {
              label: t("console.finance.invoices.detail.status"),
              value: <InvoiceChip status={row.status} />,
            },
            {
              label: t("console.finance.invoices.detail.amountDue"),
              value: <span className="type-data">{money(row.amountDue)}</span>,
            },
            { label: t("console.finance.invoices.detail.issued"), value: formatDate(row.issuedOn) },
            { label: t("console.finance.invoices.detail.due"), value: formatDate(row.dueOn) },
            { label: t("console.finance.invoices.detail.athlete"), value: row.athleteName },
            { label: t("console.finance.invoices.detail.payer"), value: row.payerName },
            ...(row.paidOn
              ? [
                  {
                    label: t("console.finance.invoices.detail.paidOn"),
                    value: formatDate(row.paidOn),
                  },
                ]
              : []),
          ],
        },
        {
          title: t("console.finance.invoices.detail.lines"),
          content: (
            <table className="w-full text-sm">
              <caption className="sr-only">
                {t("console.finance.invoices.detail.linesCaption")}
              </caption>
              <thead>
                <tr className="type-label text-muted">
                  <th className="py-1 text-start font-semibold" scope="col">
                    {t("console.finance.invoices.detail.item")}
                  </th>
                  <th className="py-1 text-end font-semibold" scope="col">
                    {t("console.finance.invoices.detail.qty")}
                  </th>
                  <th className="py-1 text-end font-semibold" scope="col">
                    {t("console.finance.invoices.detail.amount")}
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
                      {t("console.finance.invoices.detail.discount")}
                    </th>
                    <td className="py-1 text-end">−{money(row.discount)}</td>
                  </tr>
                ) : null}
                <tr className="border-t border-separator text-muted">
                  <th className="py-1 text-start font-normal" colSpan={2} scope="row">
                    {t("console.finance.invoices.detail.tax")}
                  </th>
                  <td className="py-1 text-end">{money(row.tax)}</td>
                </tr>
                <tr className="border-t border-separator font-semibold">
                  <th className="py-1 text-start" colSpan={2} scope="row">
                    {t("console.finance.invoices.detail.total")}
                  </th>
                  <td className="py-1 text-end">{money(row.total)}</td>
                </tr>
              </tfoot>
            </table>
          ),
        },
      ]}
      record={{ type: "invoice", id: row.id, history: "invoice" }}
      subtitle={`${row.athleteName} · ${row.payerName}`}
      title={t("console.finance.invoices.detail.title", { number: row.number })}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}

function invoiceActions(
  t: Translate,
  can: ReturnType<typeof useInvoiceCan>,
  h: {
    view: (r: AdminInvoiceRow) => void;
    record: (r: AdminInvoiceRow) => void;
    remind: (r: AdminInvoiceRow) => void;
    void: (r: AdminInvoiceRow) => void;
  },
): RowAction<AdminInvoiceRow>[] {
  const open = (r: AdminInvoiceRow) => OPEN.has(r.status);
  return [
    { id: "view", label: t("console.finance.invoices.view"), onAction: h.view },
    ...(can.record
      ? [
          {
            id: "pay",
            label: t("console.finance.invoices.recordPayment"),
            icon: <CreditCard aria-hidden className="size-4" />,
            onAction: (r: AdminInvoiceRow) => (open(r) ? h.record(r) : h.view(r)),
          },
        ]
      : []),
    ...(can.manage
      ? [
          {
            id: "remind",
            label: t("console.finance.invoices.sendReminder"),
            icon: <Bell aria-hidden className="size-4" />,
            onAction: (r: AdminInvoiceRow) => (open(r) ? h.remind(r) : h.view(r)),
          },
          {
            id: "void",
            label: t("console.finance.invoices.void"),
            tone: "danger" as const,
            icon: <CircleXmark aria-hidden className="size-4" />,
            onAction: (r: AdminInvoiceRow) => (open(r) ? h.void(r) : h.view(r)),
          },
        ]
      : []),
  ];
}

export function FinanceView() {
  const { t } = useI18n();
  const INVOICE_COLUMNS = useMemo(() => invoiceColumns(t), [t]);
  const everyInvoice = useConsoleList<InvoiceRecord>("invoices");
  // `/finance?payer=<userId>` — "All invoices" from a guardian opens the list for that payer.
  const [params, setParams] = useSearchParams();
  const payer = params.get("payer");
  const list = useMemo(() => {
    if (!payer) return everyInvoice;
    const ids = payer.split(",");
    return { ...everyInvoice, data: everyInvoice.data?.filter((i) => ids.includes(i.payerUserId)) };
  }, [everyInvoice, payer]);
  const invoices = useResource<AdminInvoiceRow>({
    noun: "invoice",
    plural: "invoices",
    module: "M6",
    list,
  });
  const navigate = useNavigate();
  const can = useInvoiceCan();
  const remind = useRemind();
  // `?open=<invoice id>` opens an invoice's drawer (record links, ⌘K, QR codes).
  const [paying, setPaying] = useState<AdminInvoiceRow | null>(null);
  const [voiding, setVoiding] = useState<readonly AdminInvoiceRow[]>([]);
  const [status, setStatus] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);
  const [, setOpenId, selected] = useOpenRecord(invoices.rows, (r) => r.id);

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

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={invoices.rows?.length}
        description={t("console.finance.invoices.description")}
        module="M6"
        primary={
          can.manage
            ? {
                label: t("console.finance.invoices.new"),
                module: "M6",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        status="live"
        title={t("console.finance.invoices.title")}
      />

      {payer ? (
        <div className="flex flex-wrap items-center gap-2">
          <Chip size="md" variant="soft">
            <Chip.Label>
              {t("console.finance.invoices.filter.payer", {
                name: invoices.rows
                  ? [...new Set(invoices.rows.map((r) => r.payerName))].join(", ") || payer
                  : payer,
              })}
            </Chip.Label>
          </Chip>
          <Button
            size="sm"
            variant="ghost"
            onPress={() =>
              setParams(
                (p) => {
                  p.delete("payer");
                  return p;
                },
                { replace: true },
              )
            }
          >
            <Xmark aria-hidden className="size-4" />
            {t("console.finance.invoices.filter.clearPayer")}
          </Button>
        </div>
      ) : null}

      {!invoices.rows ? (
        <KpiStripSkeleton count={3} label={t("console.finance.invoices.kpi.label")} />
      ) : (
        <KpiStrip label={t("console.finance.invoices.kpi.label")}>
          <MetricKpi
            detail={t("console.finance.invoices.kpi.openCount", { count: summary.openCount })}
            label={t("console.finance.invoices.kpi.outstanding")}
            {...summary.outstanding}
            {...toggle("open")}
          />
          <MetricKpi
            detail={
              summary.overdueCount
                ? t("console.finance.invoices.kpi.pastDue", { count: summary.overdueCount })
                : t("console.finance.invoices.kpi.nothingOverdue")
            }
            label={t("console.finance.invoices.kpi.overdue")}
            tone={summary.overdueCount ? "danger" : undefined}
            {...summary.overdue}
            {...toggle("overdue")}
          />
          <MetricKpi
            detail={t("console.finance.invoices.kpi.paidCount", { count: summary.paidCount })}
            label={t("console.finance.invoices.kpi.collected")}
            {...summary.collected}
            {...toggle("paid")}
          />
        </KpiStrip>
      )}

      <ResourceTable
        ariaLabel={t("console.finance.invoices.title")}
        bulkActions={
          can.manage
            ? [
                {
                  id: "remind",
                  label: t("console.finance.invoices.sendReminder"),
                  icon: <Bell aria-hidden className="size-4" />,
                  onAction: (rows) => remind(rows),
                },
                {
                  id: "void",
                  label: t("console.finance.invoices.void"),
                  tone: "danger",
                  onAction: (rows) => setVoiding(rows),
                },
              ]
            : []
        }
        columns={INVOICE_COLUMNS}
        csvFilename="invoices"
        empty={{
          title: t("console.empty.invoices.title"),
          description: t("console.empty.invoices.body"),
          illustration: "payment",
          action: can.manage ? (
            <Button size="sm" onPress={() => void navigate("new")}>
              {t("console.empty.invoices.action")}
            </Button>
          ) : undefined,
        }}
        filters={[
          {
            id: "status",
            label: t("console.finance.invoices.filter.status"),
            allLabel: t("console.finance.invoices.filter.allStatuses"),
            options: [
              { id: "open", label: t("console.finance.invoices.filter.open") },
              ...STATUSES.map((s) => ({ id: s, label: INVOICE_LABEL(s) })),
            ],
            match: (r, v) => (v === "open" ? OPEN.has(r.status) : r.status === v),
            value: status,
            onChange: setStatus,
          },
        ]}
        displayId={(r) => r.id}
        getRowId={(r) => r.id}
        initialSort={{ column: "due", direction: "descending" }}
        resource={invoices}
        rowActions={invoiceActions(t, can, {
          view: (r) => setOpenId(r.id),
          record: setPaying,
          remind: (r) => void remind([r]),
          void: (r) => setVoiding([r]),
        })}
        searchPlaceholder={t("console.finance.invoices.search")}
        onView={(r) => setOpenId(r.id)}
      />

      {selected ? (
        <InvoiceDetail
          row={selected}
          onClose={() => setOpenId(null)}
          onRecord={setPaying}
          onVoid={(r) => setVoiding([r])}
        />
      ) : null}
      <RecordPaymentSheet
        invoice={paying}
        isOpen={paying !== null}
        onOpenChange={(o) => !o && setPaying(null)}
      />
      <VoidInvoicesDialog
        invoices={voiding}
        isOpen={voiding.length > 0}
        onOpenChange={(o) => !o && setVoiding([])}
      />
    </div>
  );
}

// --- payments (derived: settled invoices) ------------------------------------------------

type PaymentRow = AdminInvoiceRow & { paidOn: string };

const paymentColumns = (t: Translate): readonly ResourceColumn<PaymentRow>[] => [
  {
    id: "paidOn",
    header: t("console.finance.payments.col.paidOn"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.paidOn,
    cell: (r) => <span className="type-data font-semibold">{formatDate(r.paidOn)}</span>,
  },
  {
    id: "payer",
    header: t("console.finance.payments.col.paidBy"),
    sortable: true,
    card: "subtitle",
    value: (r) => r.payerName,
  },
  {
    id: "athlete",
    header: t("console.finance.payments.col.athlete"),
    sortable: true,
    card: "field",
    value: (r) => r.athleteName,
  },
  {
    id: "invoice",
    header: t("console.finance.payments.col.invoice"),
    sortable: true,
    value: (r) => r.number,
    cell: (r) => <span className="type-data">{r.number}</span>,
  },
  {
    id: "amount",
    header: t("console.finance.payments.col.amount"),
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.total.amountMinor,
    cell: (r) => money(r.total),
  },
  {
    id: "status",
    header: t("console.finance.payments.col.status"),
    card: "status",
    value: (r) => INVOICE_LABEL(r.status),
    cell: (r) => <InvoiceChip status={r.status} />,
  },
];

/** Payments, derived from settled invoices (the payments ledger view arrives later). */
export function PaymentsView() {
  const { t } = useI18n();
  const PAYMENT_COLUMNS = useMemo(() => paymentColumns(t), [t]);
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
  const navigate = useNavigate();
  const can = useInvoiceCan();
  const [openId, setOpenId] = useState<string | null>(null);
  const [paying, setPaying] = useState<AdminInvoiceRow | null>(null);
  const [voiding, setVoiding] = useState<readonly AdminInvoiceRow[]>([]);
  const selected = payments.rows?.find((r) => r.id === openId) ?? null;
  const total = moneyTotals((payments.rows ?? []).map((r) => r.total));
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={payments.rows?.length}
        description={t("console.finance.payments.description", { total })}
        module="M6"
        primary={
          can.record
            ? {
                label: t("console.finance.payments.record"),
                module: "M6",
                onPress: () => void navigate("/finance?status=open"),
              }
            : undefined
        }
        status="live"
        title={t("console.finance.payments.title")}
      />
      <ResourceTable
        ariaLabel={t("console.finance.payments.title")}
        columns={PAYMENT_COLUMNS}
        csvFilename="payments"
        empty={{
          title: t("console.empty.payments.title"),
          description: t("console.empty.payments.body"),
          illustration: "payment",
          action: (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void navigate("/finance?status=open")}
            >
              {t("console.empty.payments.action")}
            </Button>
          ),
        }}
        getRowId={(r) => r.id}
        initialSort={{ column: "paidOn", direction: "descending" }}
        resource={payments}
        rowActions={[
          {
            id: "view",
            label: t("console.finance.payments.viewInvoice"),
            onAction: (r) => setOpenId(r.id),
          },
        ]}
        searchPlaceholder={t("console.finance.payments.search")}
        onView={(r) => setOpenId(r.id)}
      />
      {selected ? (
        <InvoiceDetail
          row={selected}
          onClose={() => setOpenId(null)}
          onRecord={setPaying}
          onVoid={(r) => setVoiding([r])}
        />
      ) : null}
      <RecordPaymentSheet
        invoice={paying}
        isOpen={paying !== null}
        onOpenChange={(o) => !o && setPaying(null)}
      />
      <VoidInvoicesDialog
        invoices={voiding}
        isOpen={voiding.length > 0}
        onOpenChange={(o) => !o && setVoiding([])}
      />
    </div>
  );
}
