import { SummaryTable } from "@/components/platform/summary-table";
import type { TillSession } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useTillDay, useTillReceipt } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Printer, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { DrawerFacts, OverlaySheet, ResourceDrawer } from "../drawer";
import { PrintHeader, PrintStyles } from "../reports/kit";
import { ErrorNote, Panel } from "../ui";
import { timeOf } from "./kit";
import { zReportLines, type ZLineKey } from "./till-model";
import { useI18n, useT } from "@/lib/i18n";

/*
 * Printable till receipt and Z-report (row 12.30, plan §50 "receipts"). Both print the page
 * through the reports' print styles (only `.report-print` prints).
 * shortcut: browser print dialog on A4, not silent printing to the desk's receipt printer —
 * `printDocument("receipt", pdf)` (lib/printing.ts) needs a server-rendered PDF; upgrade when
 * front-desk gets a receipt PDF endpoint on @academorix/pdf.
 */

const LINE_LABEL: Record<ZLineKey, AcademorixMessageKey> = {
  float: "console.rest.till.float",
  cashIn: "console.rest.till.cashIn",
  cashOut: "console.rest.till.cashOut",
  cashTaken: "console.rest.till.cashTaken",
  cardTaken: "console.rest.till.cardTaken",
  expectedCash: "console.rest.till.expectedCash",
  counted: "console.rest.till.counted",
  variance: "console.rest.till.variance",
};

const STATUS_LABEL: Record<TillSession["status"], AcademorixMessageKey> = {
  open: "console.rest.till.status.open",
  pending_review: "console.rest.till.status.pendingReview",
  closed: "console.rest.till.status.closed",
};

function PrintButton() {
  const t = useT();
  return (
    <Button className="print:hidden" size="sm" variant="secondary" onPress={() => window.print()}>
      <Printer aria-hidden className="size-4" />
      {t("console.rest.till.print")}
    </Button>
  );
}

// --- Z-report: the day's tills and totals, inline so a long day prints across pages ----------

export function ZReportPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { format } = useI18n();
  const [generatedAt] = useState(() => new Date().toISOString());
  const day = useTillDay();
  const title = t("console.rest.till.zReport");

  if (day.isError)
    return (
      <Panel title={title}>
        <ErrorNote error={day.error} onRetry={() => void day.refetch()} />
      </Panel>
    );
  if (!day.data) return null;
  const d = day.data;
  const dateLabel = format.date(`${d.date}T00:00:00Z`, { dateStyle: "medium", timeZone: "UTC" });
  const unsettled = d.openTills + d.awaitingReview;

  return (
    <>
      <PrintStyles />
      <Panel
        action={
          <div className="flex items-center gap-2 print:hidden">
            <PrintButton />
            <Button
              isIconOnly
              aria-label={t("console.rest.till.closeReport")}
              size="sm"
              variant="ghost"
              onPress={onClose}
            >
              <Xmark aria-hidden className="size-4" />
            </Button>
          </div>
        }
        className="report-print"
        description={dateLabel}
        title={title}
      >
        <div className="space-y-4">
          <PrintHeader generatedAt={generatedAt} scope={dateLabel} title={title} />
          {unsettled > 0 ? (
            <p className="type-small text-muted" role="status">
              {t("console.rest.till.zNotFinal", { count: unsettled })}
            </p>
          ) : null}
          {d.sessions.length ? (
            <SummaryTable<TillSession>
              caption={t("console.rest.till.zTills")}
              columns={[
                {
                  id: "cashier",
                  header: t("console.rest.till.cashier"),
                  cell: (s) => s.cashierName,
                },
                {
                  id: "hours",
                  header: t("console.rest.till.hours"),
                  cell: (s) => `${timeOf(s.openedAt)} – ${s.closedAt ? timeOf(s.closedAt) : "—"}`,
                },
                {
                  id: "status",
                  header: t("console.rest.till.statusLabel"),
                  cell: (s) => t(STATUS_LABEL[s.status]),
                },
                {
                  id: "expected",
                  header: t("console.rest.till.expectedCash"),
                  align: "end",
                  cell: (s) => formatMoney(s.totals.expectedCash),
                },
                {
                  id: "counted",
                  header: t("console.rest.till.counted"),
                  align: "end",
                  cell: (s) => (s.counted ? formatMoney(s.counted) : "—"),
                },
                {
                  id: "variance",
                  header: t("console.rest.till.variance"),
                  align: "end",
                  cell: (s) => (s.variance ? formatMoney(s.variance) : "—"),
                },
              ]}
              getRowId={(s) => s.id}
              rows={d.sessions}
              totals={zReportLines(d).map((l) => ({
                id: l.key,
                label: t(LINE_LABEL[l.key]),
                value: formatMoney(l.money),
                tone: l.key === "expectedCash" || l.key === "variance" ? "strong" : "muted",
              }))}
            />
          ) : (
            <p className="type-small text-muted">{t("console.rest.till.zEmpty")}</p>
          )}
          <p className="type-small text-muted">
            {t("console.rest.till.payments", { count: d.totals.payments })}
          </p>
        </div>
      </Panel>
    </>
  );
}

// --- receipt: one desk payment -----------------------------------------------------------------

export function ReceiptSheet({
  movementId,
  onClose,
}: {
  movementId: string | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.rest.till.receipt")}
      isOpen={movementId !== null}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {movementId ? <ReceiptBody movementId={movementId} /> : null}
    </OverlaySheet>
  );
}

function ReceiptBody({ movementId }: { movementId: string }) {
  const t = useT();
  const { format } = useI18n();
  const [generatedAt] = useState(() => new Date().toISOString());
  const r = useTillReceipt(movementId);
  const title = r.data
    ? t("console.rest.till.receiptTitle", { number: r.data.receiptNumber })
    : t("console.rest.till.receipt");
  return (
    <ResourceDrawer footerEnd={r.data ? <PrintButton /> : undefined} title={title}>
      {r.isError ? (
        <ErrorNote error={r.error} onRetry={() => void r.refetch()} />
      ) : r.data ? (
        <div className="report-print space-y-4">
          <PrintStyles />
          <PrintHeader
            generatedAt={generatedAt}
            scope={r.data.academyName}
            title={title}
          />
          <p className="text-2xl font-semibold tabular-nums">{formatMoney(r.data.amount)}</p>
          <DrawerFacts
            items={[
              { label: t("console.rest.till.receiptDate"), value: format.dateTime(r.data.at) },
              {
                label: t("console.rest.till.receiptMethod"),
                value: r.data.method ? t(`console.rest.till.method.${r.data.method}`) : "—",
              },
              { label: t("console.rest.till.receiptPaidBy"), value: r.data.payerName ?? "—" },
              { label: t("console.rest.till.receiptOrder"), value: r.data.orderNumber ?? "—" },
              { label: t("console.rest.till.receiptInvoice"), value: r.data.invoiceNumber ?? "—" },
              { label: t("console.rest.till.receiptReference"), value: r.data.reference ?? "—" },
              { label: t("console.rest.till.receiptServedBy"), value: r.data.byName, wide: true },
            ]}
          />
        </div>
      ) : (
        <p className="type-small text-muted">{t("console.rest.till.receiptLoading")}</p>
      )}
    </ResourceDrawer>
  );
}
