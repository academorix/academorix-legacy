import { toPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { loadNames } from "./names";
import { tenantRoot, userActor, writeOp } from "./op";
import { me, staff } from "./shared";

/*
 * The accountant's export (money audit D-L7): the issued tax documents of a date range as a CSV —
 * invoices and credit notes with number, type, date, payer, net, VAT rate, VAT, total, status and
 * the document each links to. `finance.manage` (at the tenant); the export is audited with the
 * range and the row count only — never the rows. Credit notes are negative; amounts are decimals in
 * the currency's own exponent; a text cell that could run as a spreadsheet formula is neutralised.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;

/** Minor units → a decimal string with the currency's own number of decimals (never a float). */
export function decimalOf(minor: number, currency: string): string {
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits as number;
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor)
    .toString()
    .padStart(digits + 1, "0");
  return digits === 0 ? `${sign}${abs}` : `${sign}${abs.slice(0, -digits)}.${abs.slice(-digits)}`;
}

/** One CSV cell: quoted when needed; a leading = + - @ is neutralised (spreadsheet formula). */
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const TAX_EXPORT_HEADER = [
  "Number",
  "Type",
  "Date",
  "Payer",
  "Currency",
  "Net",
  "VAT rate %",
  "VAT",
  "Total",
  "Status",
  "Linked document",
] as const;

export interface TaxDocumentRow {
  number: string;
  type: "invoice" | "credit_note";
  date: string;
  payer: string;
  currency: string;
  netMinor: number;
  rateBps: number;
  taxMinor: number;
  totalMinor: number;
  status: string;
  linked: string;
}

export function taxDocumentsCsv(rows: readonly TaxDocumentRow[]): string {
  const lines = [TAX_EXPORT_HEADER.join(",")];
  for (const r of rows)
    lines.push(
      [
        r.number,
        r.type === "invoice" ? "Invoice" : "Credit note",
        r.date,
        r.payer,
        r.currency,
        decimalOf(r.netMinor, r.currency),
        (r.rateBps / 100).toString(),
        decimalOf(r.taxMinor, r.currency),
        decimalOf(r.totalMinor, r.currency),
        r.status,
        r.linked,
      ]
        .map(csvCell)
        .join(","),
    );
  return `${lines.join("\n")}\n`;
}

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** `POST /commerce/admin/exports/tax-documents` — `{ from, to }` (inclusive, ≤ 400 days). */
export const exportTaxDocuments = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/exports/tax-documents",
    tags: ["financial"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    from: string;
    to: string;
  }): Promise<{ filename: string; contentType: string; content: string; rows: number }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      if (!ISO_DATE.test(req.from) || !ISO_DATE.test(req.to) || req.from > req.to)
        throw APIError.invalidArgument("Choose a period: from and to as YYYY-MM-DD");
      if ((Date.parse(req.to) - Date.parse(req.from)) / 86_400_000 > MAX_DAYS)
        throw APIError.invalidArgument(`Choose at most ${MAX_DAYS} days at a time`);
      return writeOp(
        userActor(a),
        {
          op: "exportTaxDocuments",
          key: req.idempotencyKey,
          request: { from: req.from, to: req.to },
        },
        async (tx) => {
          const inv = await tx.em.execute<
            {
              id: string;
              number: string;
              issued_on: string;
              payer: string;
              currency: string;
              total: string;
              tax: string;
              rate_bps: number;
              status: string;
              credits: string[] | null;
            }[]
          >(
            `SELECT i.id::text AS id, i.number, i.issued_on::text AS issued_on, i.payer_user_id::text AS payer,
                    i.currency, i.total_minor::text AS total, i.tax_minor::text AS tax, i.rate_bps, i.status,
                    (SELECT array_agg(c.number ORDER BY c.number) FROM credit_notes c
                      WHERE c.tenant_id = i.tenant_id AND c.invoice_id = i.id) AS credits
               FROM invoices i
              WHERE i.tenant_id = ${TENANT} AND i.issued_on BETWEEN ?::date AND ?::date
              ORDER BY i.issued_on, i.number`,
            [req.from, req.to],
          );
          const cns = await tx.em.execute<
            {
              number: string;
              issued_on: string;
              payer: string;
              currency: string;
              total: string;
              tax: string;
              rate_bps: number;
              invoice_number: string;
            }[]
          >(
            `SELECT c.number, c.issued_on::text AS issued_on, i.payer_user_id::text AS payer, c.currency,
                    c.total_minor::text AS total, c.tax_minor::text AS tax, i.rate_bps, i.number AS invoice_number
               FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id
              WHERE c.tenant_id = ${TENANT} AND c.issued_on BETWEEN ?::date AND ?::date
              ORDER BY c.issued_on, c.number`,
            [req.from, req.to],
          );
          const payerIds = [...new Set([...inv, ...cns].map((r) => toPublicId("user", r.payer)))];
          const names = await loadNames([], payerIds);
          const out: TaxDocumentRow[] = [
            ...inv.map((r) => ({
              number: r.number,
              type: "invoice" as const,
              date: r.issued_on,
              payer: names.payer(toPublicId("user", r.payer)).name,
              currency: r.currency,
              netMinor: Number(r.total) - Number(r.tax),
              rateBps: r.rate_bps,
              taxMinor: Number(r.tax),
              totalMinor: Number(r.total),
              status: r.status,
              linked: (r.credits ?? []).join(" "),
            })),
            ...cns.map((r) => ({
              number: r.number,
              type: "credit_note" as const,
              date: r.issued_on,
              payer: names.payer(toPublicId("user", r.payer)).name,
              currency: r.currency,
              netMinor: -(Number(r.total) - Number(r.tax)),
              rateBps: r.rate_bps,
              taxMinor: -Number(r.tax),
              totalMinor: -Number(r.total),
              status: "issued",
              linked: r.invoice_number,
            })),
          ].sort((x, y) => x.date.localeCompare(y.date) || x.number.localeCompare(y.number));
          await tx.audit({
            action: "export.tax_documents",
            scopePath: await tenantRoot(tx),
            target: { type: "export", id: `${req.from}_${req.to}`, label: "Tax documents CSV" },
            changes: [
              { field: "from", after: req.from, class: "public" },
              { field: "to", after: req.to, class: "public" },
              { field: "rows", after: out.length, class: "public" },
            ],
          });
          return {
            filename: `tax-documents-${req.from}_${req.to}.csv`,
            contentType: "text/csv; charset=utf-8",
            content: taxDocumentsCsv(out),
            rows: out.length,
          };
        },
      );
    }),
);
