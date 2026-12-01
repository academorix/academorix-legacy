import { invoicePdfBytes, invoicePdfLang, type AdminInvoiceRow } from "@academorix/api";
import { useInvoicePdf, useZatcaSubmissions } from "@academorix/api/react";
import { formatMoney, type InvoiceStatus } from "@academorix/domain";
import {
  ArrowDownToLine,
  Bell,
  CircleCheck,
  CircleExclamation,
  CircleXmark,
  Clock,
  CreditCard,
  Eye,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useCan } from "@academorix/tenancy";
import { useNavigate, useSearchParams } from "react-router";
import { Fragment, useMemo, useState } from "react";

import { SummaryTable } from "@/components/platform";
import { StatusChip } from "@/components/platform/status";
import { GuideAnchor } from "@/components/platform/guide-anchor";
import { INVOICE_LIST_CAP, ListCutNote, listCut } from "@/components/platform/list-cut";
import { useOpenRecord } from "@/components/platform/records/use-open-record";
import { useI18n } from "@/components/i18n/i18n";
import { saveFile } from "@/functions/save-file.function";

import {
  ResourceDetail,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
  type RowAction,
} from "./crud";
import { useConsoleList, type InvoiceRecord } from "./refine";
import { toastError } from "./commerce/kit";
import { formatDate, formatMonthYear } from "./format";
import { moneyTotals } from "./labels";
import { INVOICE_LABEL, InvoiceChip } from "./status";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "./analytics";
import { ALL } from "./filters";
import {
  OPEN_STATUSES,
  RecordPaymentSheet,
  VoidInvoicesDialog,
  useInvoiceCan,
  useRemind,
} from "./commerce/invoice-actions";
import { CreditBalanceDialog, InvoicePaymentsSection } from "./commerce/invoice-money";
import { InvoiceFamilySection, InvoicePlanSection } from "./commerce/invoice-plan";
import { dueWords, invoiceActionsByCost } from "./finance-ops/finance-model";
import { useTaxExport } from "./finance-ops/money-alerts";
import { isOpenNotDue, isOverdue, owedNow, periodBilling } from "./finance-ops/overview-model";
import { RoleAvatar } from "./role-avatar";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import {
  ZATCA_LIST_CAP,
  zatcaStateIndex,
  zatcaStateOf,
  type ZatcaStateView,
} from "./settings/money-model";
import { academyToday } from "./datetime";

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

const todayIso = () => academyToday();

/** The due date with how far off it is in words ("3 days overdue"); words only on open invoices. */
function DueCell({ row }: { row: AdminInvoiceRow }) {
  const { t } = useI18n();
  const [today] = useState(todayIso);
  const w = dueWords(row.dueOn, today, row.status);
  const words =
    w.kind === "overdue"
      ? t("console.finance.r162.due.overdue", { count: w.days })
      : w.kind === "today"
        ? t("console.finance.r162.due.today")
        : w.kind === "tomorrow"
          ? t("console.finance.r162.due.tomorrow")
          : w.kind === "soon"
            ? t("console.finance.r162.due.soon", { count: w.days })
            : null;
  return (
    <span className="block whitespace-nowrap">
      <span className="type-data">{formatDate(row.dueOn)}</span>
      {words ? (
        <span className={`type-small block ${w.kind === "overdue" ? "text-danger" : "text-muted"}`}>
          {words}
        </span>
      ) : null}
    </span>
  );
}

const ZATCA_ICON = { check: CircleCheck, clock: Clock, alert: CircleExclamation } as const;

/** The ZATCA state of an invoice as an icon and a word (R1-68): cleared, reported, pending, rejected, failed. */
function ZatcaChip({ view }: { view: ZatcaStateView }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={ZATCA_ICON[view.icon]}
      label={t(`console.money.r119.zatca.state.${view.state}`)}
      tone={view.tone}
    />
  );
}

/**
 * The family an invoice bills (FinanceInvoices): the payer, who stands for the household, with the
 * athlete it is for, or the walk-in sale it was. A drawn avatar, never a photo (5f).
 */
function FamilyCell({ row }: { row: AdminInvoiceRow }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <RoleAvatar
        className="size-8 shrink-0"
        decorative
        name={row.payerName}
        role="guardian"
        seed={row.payerUserId}
      />
      <span className="block min-w-0">
        <span className="block truncate font-semibold">{row.payerName}</span>
        <span className="type-small block truncate text-muted">
          {row.walkIn
            ? t("console.finance.invoices.family.walkIn")
            : row.athleteName
              ? t("console.finance.invoices.family.for", { name: row.athleteName })
              : t("console.finance.invoices.family.pays")}
        </span>
      </span>
    </span>
  );
}

const invoiceColumns = (t: Translate): readonly ResourceColumn<AdminInvoiceRow>[] => [
  {
    id: "number",
    header: t("console.finance.invoices.col.invoice"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.number,
    cell: (r) => (
      <span className="block whitespace-nowrap">
        <span className="block font-mono font-semibold">{r.number}</span>
        <span className="type-small block text-muted">
          {r.status === "draft"
            ? t("console.finance.invoices.notSentYet")
            : t("console.finance.invoices.issuedOn", { date: formatDate(r.issuedOn) })}
        </span>
      </span>
    ),
  },
  {
    id: "family",
    header: t("console.finance.invoices.col.family"),
    sortable: true,
    card: "subtitle",
    group: (r) => r.payerName,
    value: (r) => r.payerName,
    cell: (r) => <FamilyCell row={r} />,
  },
  {
    id: "athlete",
    header: t("console.finance.invoices.col.athlete"),
    sortable: true,
    defaultHidden: true,
    value: (r) => r.athleteName,
  },
  {
    id: "team",
    header: t("console.finance.invoices.col.team"),
    sortable: true,
    defaultHidden: true,
    group: (r) => r.teamName ?? "",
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
    id: "status",
    header: t("console.finance.invoices.col.status"),
    sortable: true,
    card: "status",
    group: (r) => INVOICE_LABEL(r.status),
    value: (r) => INVOICE_LABEL(r.status),
    cell: (r) => <InvoiceChip status={r.status} />,
  },
  {
    id: "due",
    header: t("console.finance.invoices.col.due"),
    sortable: true,
    card: "field",
    value: (r) => r.dueOn,
    cell: (r) => <DueCell row={r} />,
  },
  {
    id: "total",
    header: t("console.finance.invoices.col.amount"),
    align: "end",
    sortable: true,
    value: (r) => r.total.amountMinor,
    cell: (r) => money(r.total),
  },
  {
    id: "amountDue",
    header: t("console.finance.invoices.col.balance"),
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.amountDue.amountMinor,
    cell: (r) =>
      r.amountDue.amountMinor ? money(r.amountDue) : <span className="text-muted">—</span>,
  },
];

function InvoiceDetail({
  row,
  onClose,
  onRecord,
  onVoid,
  allRows,
  onOpen,
}: {
  row: AdminInvoiceRow;
  onClose: () => void;
  onRecord: (r: AdminInvoiceRow) => void;
  onVoid: (r: AdminInvoiceRow) => void;
  /** Every invoice the screen holds: the household's other invoices come from it. */
  allRows: readonly AdminInvoiceRow[];
  onOpen: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const can = useInvoiceCan();
  const remind = useRemind();
  const pdf = useInvoicePdf();
  const [crediting, setCrediting] = useState(false);
  // The server answers finance.manage (or the payer / a guardian) only, so the button follows it.
  const downloadPdf = async () => {
    try {
      const f = await pdf.mutateAsync({ invoiceId: row.id, lang: invoicePdfLang(locale) });
      saveFile(f.filename, new Blob([invoicePdfBytes(f)], { type: f.contentType }));
    } catch (e) {
      toastError(e, t("console.finance.invoices.downloadFailed"));
    }
  };
  const actionIds = invoiceActionsByCost({
    status: row.status,
    canManage: can.manage,
    canRecord: can.record,
  });
  const actionButton = (id: (typeof actionIds)[number]["id"]) => {
    switch (id) {
      case "pdf":
        return (
          <Button
            isPending={pdf.isPending}
            size="sm"
            variant="secondary"
            onPress={() => void downloadPdf()}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            {t("console.finance.invoices.downloadPdf")}
          </Button>
        );
      case "remind":
        return (
          // A guide step on it waits for the person's own press (the AI never sends it).
          <GuideAnchor guideId="invoices.sendReminder">
            <Button
              isPending={remind.isPending}
              size="sm"
              variant="secondary"
              onPress={() => void remind([row])}
            >
              {t("console.finance.invoices.sendReminder")}
            </Button>
          </GuideAnchor>
        );
      case "record":
        return (
          <Button size="sm" variant="secondary" onPress={() => onRecord(row)}>
            {t("console.finance.invoices.recordPayment")}
          </Button>
        );
      case "credit":
        return (
          <Button size="sm" variant="secondary" onPress={() => setCrediting(true)}>
            {t("console.money.creditBalance.action")}
          </Button>
        );
      case "void":
        return (
          <Button size="sm" variant="danger-soft" onPress={() => onVoid(row)}>
            {t("console.finance.invoices.void")}
          </Button>
        );
    }
  };
  return (
    <>
      <ResourceDetail
        isOpen
        actions={
          actionIds.length ? (
            // Ordered by cost: free, people, money, then the one that cannot be taken back.
            <>
              {actionIds.map((a) => (
                <Fragment key={a.id}>{actionButton(a.id)}</Fragment>
              ))}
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
              {
                label: t("console.finance.invoices.detail.issued"),
                value: formatDate(row.issuedOn),
              },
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
              <SummaryTable
                caption={t("console.finance.invoices.detail.linesCaption")}
                columns={[
                  {
                    id: "item",
                    header: t("console.finance.invoices.detail.item"),
                    cell: (l) => l.description,
                  },
                  {
                    id: "qty",
                    header: t("console.finance.invoices.detail.qty"),
                    align: "end",
                    cell: (l) => l.quantity,
                  },
                  {
                    id: "amount",
                    header: t("console.finance.invoices.detail.amount"),
                    align: "end",
                    cell: (l) => money(l.total),
                  },
                ]}
                getRowId={(_, i) => String(i)}
                minWidth={320}
                rows={row.lines}
                totals={[
                  ...(row.discount.amountMinor
                    ? [
                        {
                          id: "discount",
                          label: t("console.finance.invoices.detail.discount"),
                          value: `−${money(row.discount)}`,
                        },
                      ]
                    : []),
                  {
                    id: "tax",
                    label: t("console.finance.invoices.detail.tax"),
                    value: money(row.tax),
                  },
                  {
                    id: "total",
                    label: t("console.finance.invoices.detail.total"),
                    value: money(row.total),
                    tone: "strong" as const,
                  },
                ]}
              />
            ),
          },
          ...(can.record || can.manage
            ? [
                {
                  title: t("console.money.payments.title"),
                  content: <InvoicePaymentsSection canReverse={can.manage} invoice={row} />,
                },
              ]
            : []),
          ...(can.manage
            ? [
                {
                  title: t("console.finance.r162.plan.title"),
                  content: <InvoicePlanSection invoice={row} />,
                },
              ]
            : []),
          {
            title: t("console.finance.r162.family.title"),
            content: <InvoiceFamilySection invoice={row} rows={allRows} onOpen={onOpen} />,
          },
        ]}
        record={{ type: "invoice", id: row.id, history: "invoice" }}
        subtitle={`${row.athleteName} · ${row.payerName}`}
        title={t("console.finance.invoices.detail.title", { number: row.number })}
        onOpenChange={(o) => !o && onClose()}
      />
      {can.manage ? (
        <CreditBalanceDialog invoice={row} isOpen={crediting} onOpenChange={setCrediting} />
      ) : null}
    </>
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
    {
      id: "view",
      label: t("console.finance.invoices.view"),
      icon: <Eye aria-hidden className="size-4" />,
      onAction: h.view,
    },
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
  const { t, format } = useI18n();
  // R1-68: the ZATCA state, only where the server returns a clearance / reporting row (a KSA issuer).
  // A role that may not read the queue, or an academy without one, simply gets no column.
  const zatca = useZatcaSubmissions();
  const zatcaIndex = useMemo(() => zatcaStateIndex(zatca.data), [zatca.data]);
  // At its cap the queue may leave out older submissions: a missing invoice is then unknown (Y5).
  const zatcaComplete = (zatca.data?.length ?? 0) < ZATCA_LIST_CAP;
  const INVOICE_COLUMNS = useMemo(
    (): readonly ResourceColumn<AdminInvoiceRow>[] => [
      ...invoiceColumns(t),
      ...(zatcaIndex.size
        ? [
            {
              id: "zatca",
              header: t("console.money.r119.zatca.col"),
              sortable: true,
              card: "field" as const,
              value: (r: AdminInvoiceRow) => {
                const v = zatcaStateOf(zatcaIndex, r, zatcaComplete);
                return v ? t(`console.money.r119.zatca.state.${v.state}`) : "";
              },
              cell: (r: AdminInvoiceRow) => {
                const v = zatcaStateOf(zatcaIndex, r, zatcaComplete);
                return v ? <ZatcaChip view={v} /> : <span className="text-muted">—</span>;
              },
            },
          ]
        : []),
    ],
    [t, zatcaIndex, zatcaComplete],
  );
  // `/finance/invoices?payer=<userId>` — "All invoices" from a guardian opens the list for that payer.
  const [params, setParams] = useSearchParams();
  const payer = params.get("payer");
  // The desk (payments.record_desk) has no finance.manage: the server lists invoices for it one
  // payer at a time, so it asks for that payer and waits for one (the server's answer decides).
  const canManageFinance = useCan("finance.manage", null);
  const canReadFinance = useCan("reports.finance", null);
  const mayListAll = canManageFinance || canReadFinance;
  const deskPayer = mayListAll ? null : (payer?.split(",")[0] ?? null);
  const everyInvoice = useConsoleList<InvoiceRecord>(
    "invoices",
    deskPayer ? [{ field: "payerUserId", operator: "eq", value: deskPayer }] : [],
    mayListAll || deskPayer !== null,
  );
  // `?q=<invoice number>` — an invoice hit from the command center.
  const q = params.get("q")?.trim().toLowerCase();
  const waitingForPayer = !mayListAll && deskPayer === null;
  const list = useMemo(() => {
    if (waitingForPayer) return { ...everyInvoice, data: [], isPending: false, isFetching: false };
    if (!payer && !q) return everyInvoice;
    const ids = payer?.split(",");
    return {
      ...everyInvoice,
      data: everyInvoice.data?.filter(
        (i) =>
          (!ids || ids.includes(i.payerUserId)) &&
          (!q || String(i.number).toLowerCase().includes(q)),
      ),
    };
  }, [everyInvoice, payer, q, waitingForPayer]);
  const invoices = useResource<AdminInvoiceRow>({
    noun: "invoice",
    plural: "invoices",
    module: "M6",
    list,
  });
  const navigate = useNavigate();
  const can = useInvoiceCan();
  const remind = useRemind();
  // `?open=<invoice id>` (record links, ⌘K, QR codes) or `?invoice=` (the phone) opens its drawer.
  const [paying, setPaying] = useState<AdminInvoiceRow | null>(null);
  const [voiding, setVoiding] = useState<readonly AdminInvoiceRow[]>([]);
  const [status, setStatus] = useState<string>(() => {
    // `?status=open|overdue|…` (from the overview and the payments page) starts the list filtered.
    const asked = params.get("status");
    return asked && (asked === "open" || asked === "notDue" || STATUSES.some((x) => x === asked))
      ? asked
      : ALL;
  });
  const toggle = filterToggle(status, setStatus);
  const [, setOpenId, selected] = useOpenRecord(invoices.rows, (r) => r.id, "invoice");

  // The academy's day and month, not UTC's (FS-4, ACA-1213).
  const [today] = useState(todayIso);
  const academy = useAcademyDefaults();
  const taxExport = useTaxExport();
  const month = today.slice(0, 7);
  const monthRange = useMemo(() => {
    const [y = 1970, m = 1] = month.split("-").map(Number);
    return { from: `${month}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
  }, [month]);
  // One currency on the tiles: an invoice of another currency is left out, never converted.
  const currency = invoices.rows?.[0]?.total.currency ?? academy.currency;
  const summary = useMemo(() => {
    const all = invoices.rows ?? [];
    return {
      billing: periodBilling(all, { ...monthRange, currency }),
      owed: owedNow(all, today, currency),
    };
  }, [invoices.rows, monthRange, currency, today]);
  const monthName = formatMonthYear(month);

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
                guideId: "invoices.new",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        secondary={
          can.manage ? (
            <Button
              aria-label={t("console.money.taxExport.aria")}
              className="max-sm:flex-1"
              isPending={taxExport.isPending}
              variant="secondary"
              onPress={() => void taxExport(monthRange)}
            >
              <ArrowDownToLine aria-hidden className="size-4" />
              {t("console.money.taxExport.button")}
            </Button>
          ) : undefined
        }
        status="live"
        title={t("console.finance.invoices.title")}
      />

      {waitingForPayer ? (
        <p className="type-small text-muted">{t("console.finance.invoices.pickPayer")}</p>
      ) : null}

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
        <KpiStripSkeleton count={4} label={t("console.finance.invoices.kpi.label")} />
      ) : (
        <KpiStrip label={t("console.finance.invoices.kpi.label")}>
          <MetricKpi
            currency={currency}
            detail={t("console.finance.invoices.kpi.billedDetail", {
              count: summary.billing.count,
            })}
            kind="money"
            label={t("console.finance.invoices.kpi.billedIn", { month: monthName })}
            value={summary.billing.billedMinor}
          />
          <MetricKpi
            currency={currency}
            detail={
              summary.billing.share === null
                ? undefined
                : t("console.finance.overview.kpi.collectedDetail", {
                    share: format.percent(summary.billing.share, { maximumFractionDigits: 0 }),
                  })
            }
            kind="money"
            label={t("console.finance.invoices.kpi.collected")}
            value={summary.billing.collectedMinor}
          />
          <MetricKpi
            currency={currency}
            detail={t("console.finance.overview.kpi.overdueDetail", {
              count: summary.owed.notDueCount,
            })}
            kind="money"
            label={t("console.finance.invoices.kpi.notDue")}
            value={summary.owed.notDueMinor}
            {...toggle("notDue")}
          />
          <MetricKpi
            currency={currency}
            detail={
              summary.owed.overdueCount
                ? t("console.finance.invoices.kpi.overdueDetail", {
                    count: summary.owed.overdueCount,
                    days: summary.owed.oldestDays,
                  })
                : t("console.finance.invoices.kpi.nothingOverdue")
            }
            kind="money"
            label={t("console.finance.invoices.kpi.overdue")}
            tone={summary.owed.overdueCount ? "warning" : undefined}
            value={summary.owed.overdueMinor}
            {...toggle("overdue")}
          />
        </KpiStrip>
      )}
      {/* The figures above and the table's totals add up the server's newest page only (N1). */}
      <ListCutNote cut={listCut(everyInvoice.data?.length ?? 0, INVOICE_LIST_CAP)} />

      <ResourceTable
        ariaLabel={t("console.finance.invoices.title")}
        filtersGuideId="invoices.statusFilter"
        rowGuideId="invoices.row"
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
            <span className="flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" onPress={() => void navigate("new")}>
                {t("console.empty.invoices.action")}
              </Button>
              <Button size="sm" variant="secondary" onPress={() => void navigate("import")}>
                {t("console.finance.openingBalances.import")}
              </Button>
            </span>
          ) : undefined,
        }}
        filters={[
          {
            id: "status",
            label: t("console.finance.invoices.filter.status"),
            allLabel: t("console.finance.invoices.filter.allStatuses"),
            options: [
              { id: "open", label: t("console.finance.invoices.filter.open") },
              { id: "notDue", label: t("console.finance.invoices.kpi.notDue") },
              ...STATUSES.map((s) => ({ id: s, label: INVOICE_LABEL(s) })),
            ],
            // Overdue and "open, not yet due" are what the tiles count: an open invoice past its
            // due day is overdue here even before the server's nightly status change.
            match: (r, v) =>
              v === "open"
                ? OPEN.has(r.status)
                : v === "notDue"
                  ? isOpenNotDue(r, today)
                  : v === "overdue"
                    ? isOverdue(r, today)
                    : r.status === v,
            value: status,
            onChange: setStatus,
          },
        ]}
        displayId={(r) => r.id}
        getRowId={(r) => r.id}
        initialSort={{ column: "due", direction: "descending" }}
        presetViews={[
          {
            id: "open",
            label: t("console.finance.invoices.filter.open"),
            filters: { status: "open" },
          },
          {
            id: "overdue",
            label: t("console.finance.invoices.kpi.overdue"),
            filters: { status: "overdue" },
            note: summary.owed.overdueCount
              ? {
                  text: t("console.finance.invoices.view.overdueNote", {
                    amount: formatMoney({ amountMinor: summary.owed.overdueMinor, currency }),
                  }),
                  tone: "danger",
                }
              : undefined,
          },
          {
            id: "drafts",
            label: t("console.finance.invoices.view.drafts"),
            filters: { status: "draft" },
          },
          {
            id: "void",
            label: t("console.finance.invoices.view.void"),
            filters: { status: "void" },
          },
        ]}
        resource={invoices}
        rowActions={invoiceActions(t, can, {
          view: (r) => setOpenId(r.id),
          record: setPaying,
          remind: (r) => void remind([r]),
          void: (r) => setVoiding([r]),
        })}
        searchPlaceholder={t("console.finance.invoices.search")}
        totals={(rows) => [
          {
            id: "total",
            label: t("console.finance.invoices.col.total"),
            // A draft or a voided invoice is not billed: left out here as it is from "due".
            value: moneyTotals(
              rows.filter((r) => r.status !== "draft" && r.status !== "void").map((r) => r.total),
            ),
          },
          {
            id: "due",
            label: t("console.finance.invoices.col.amountDue"),
            // Only invoices still owed count (lead verdict Y5): a draft or a voided invoice is not due.
            value: moneyTotals(rows.filter((r) => OPEN.has(r.status)).map((r) => r.amountDue)),
          },
        ]}
        onView={(r) => setOpenId(r.id)}
      />

      {selected ? (
        <InvoiceDetail
          allRows={everyInvoice.data ?? []}
          row={selected}
          onClose={() => setOpenId(null)}
          onOpen={setOpenId}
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
  // Any invoice the screen holds, not only a paid one: a household link may name an unpaid invoice.
  const selected = list.data?.find((r) => r.id === openId) ?? null;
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
                onPress: () => void navigate("/finance/invoices?status=open"),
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
              onPress={() => void navigate("/finance/invoices?status=open")}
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
          allRows={list.data ?? []}
          row={selected}
          onClose={() => setOpenId(null)}
          onOpen={setOpenId}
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
