import { Document, formatDate, formatMoney, Page, PdfTable, Text, View } from "@academorix/pdf";

import {
  brandFonts,
  FONT_STACKS,
  PDF_COLORS as C,
  Wordmark,
  type PdfLang,
} from "../../../lib/pdf-brand";

/*
 * The academy fee invoice as the brand kit lays it out (stationery/{en,ar}/invoice.html): a night
 * band with the academy and the document name, bill-to + meta, the lines, totals, a payment note
 * and a "Powered by Academorix" footer. Latin digits in both languages; Arabic mirrors the page
 * (RTL). Pure: data in, element out; `renderInvoicePdf` (invoice-pdf.ts) loads the fonts.
 */

export type InvoiceLang = PdfLang;

export interface InvoicePdfData {
  number: string;
  /** draft | issued | partially_paid | paid | overdue | void */
  status: string;
  issuedOn: string;
  dueOn: string;
  currency: string;
  lines: { description: string; quantity: number; unitMinor: number; totalMinor: number }[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  amountDueMinor: number;
  rateBps: number;
  notes: string | null;
  payerName: string;
  athleteName: string | null;
  issuer: {
    legalName: string;
    address: string;
    vatNumber: string | null;
    crNumber: string | null;
  } | null;
}

const T = {
  en: {
    invoice: "Invoice",
    billTo: "Bill to",
    issued: "Issued",
    due: "Due",
    athlete: "Athlete",
    status: "Status",
    description: "Description",
    qty: "Qty",
    unit: "Unit price",
    amount: "Amount",
    subtotal: "Subtotal",
    discount: "Discount",
    vat: (pct: string) => `VAT (${pct}%)`,
    total: "Total",
    amountDue: "Amount due",
    notes: "Notes",
    vatNo: "VAT no.",
    crNo: "CR no.",
    noEntity: "Invoicing entity not set",
    poweredBy: "Powered by",
    page: (n: number, of: number) => `Page ${n} of ${of}`,
    statuses: {
      draft: "Draft",
      issued: "Due",
      partially_paid: "Partly paid",
      paid: "Paid",
      overdue: "Overdue",
      void: "Void",
    } as Record<string, string>,
  },
  ar: {
    invoice: "فاتورة",
    billTo: "الفاتورة إلى",
    issued: "تاريخ الإصدار",
    due: "تاريخ الاستحقاق",
    athlete: "اللاعب",
    status: "الحالة",
    description: "الوصف",
    qty: "الكمية",
    unit: "سعر الوحدة",
    amount: "المبلغ",
    subtotal: "المجموع الفرعي",
    discount: "الخصم",
    vat: (pct: string) => `ضريبة القيمة المضافة (${pct}%)`,
    total: "الإجمالي",
    amountDue: "المبلغ المستحق",
    notes: "ملاحظات",
    vatNo: "الرقم الضريبي",
    crNo: "السجل التجاري",
    noEntity: "جهة الفوترة غير محددة",
    poweredBy: "بدعم من",
    page: (n: number, of: number) => `صفحة ${n} من ${of}`,
    statuses: {
      draft: "مسودة",
      issued: "مستحقة",
      partially_paid: "مدفوعة جزئياً",
      paid: "مدفوعة",
      overdue: "متأخرة",
      void: "ملغاة",
    } as Record<string, string>,
  },
} as const;

export const invoiceFonts = brandFonts;

export function InvoiceDocument({ data, lang }: { data: InvoicePdfData; lang: InvoiceLang }) {
  const t = T[lang];
  const rtl = lang === "ar";
  const body = FONT_STACKS[lang].body;
  const display = FONT_STACKS[lang].display;
  const row = rtl ? "row-reverse" : "row";
  const start = rtl ? "right" : "left";
  const end = rtl ? "left" : "right";
  const money = (n: number) => formatMoney(n, data.currency);
  const pct = String(data.rateBps / 100);
  const status = t.statuses[data.status] ?? data.status;
  const issuer = data.issuer;
  const subline = issuer
    ? [
        issuer.address,
        issuer.vatNumber ? `${t.vatNo} ${issuer.vatNumber}` : null,
        issuer.crNumber ? `${t.crNo} ${issuer.crNumber}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const meta: [string, string][] = [
    [t.issued, formatDate(data.issuedOn, lang)],
    [t.due, formatDate(data.dueOn, lang)],
    ...(data.athleteName ? ([[t.athlete, data.athleteName]] as [string, string][]) : []),
    [t.status, status],
  ];
  const totals: [string, string, boolean][] = [
    [t.subtotal, money(data.subtotalMinor), false],
    ...(data.discountMinor > 0
      ? ([[t.discount, `-${money(data.discountMinor)}`, false]] as [string, string, boolean][])
      : []),
    [t.vat(pct), money(data.taxMinor), false],
    [t.total, money(data.totalMinor), true],
  ];

  return (
    <Document title={`${t.invoice} ${data.number}`} language={lang} creator="Academorix">
      <Page
        size="A4"
        style={{
          backgroundColor: C.paper,
          color: C.ink,
          fontFamily: body,
          fontSize: 9.5,
          paddingTop: 36,
          paddingBottom: 80,
        }}
      >
        <View
          style={{
            backgroundColor: C.night,
            color: C.chalk,
            borderBottomWidth: 4,
            borderBottomColor: C.volt,
            paddingVertical: 28,
            marginTop: -36,
            paddingHorizontal: 45,
            flexDirection: row,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: body,
                fontWeight: 700,
                fontSize: 14,
                color: C.chalk,
                textAlign: start,
              }}
            >
              {issuer?.legalName ?? t.noEntity}
            </Text>
            <Text
              style={{
                fontSize: 8.5,
                color: C.chalk,
                marginTop: 3,
                lineHeight: 1.5,
                textAlign: start,
              }}
            >
              {subline}
            </Text>
          </View>
          <View style={{ alignItems: rtl ? "flex-start" : "flex-end" }}>
            <Text
              style={{
                fontFamily: display,
                fontWeight: rtl ? 700 : 900,
                fontStyle: rtl ? "normal" : "italic",
                fontSize: rtl ? 22 : 26,
                color: C.chalk,
                textTransform: rtl ? "none" : "uppercase",
              }}
            >
              {t.invoice}
            </Text>
            <Text style={{ fontSize: 9, color: C.chalk, marginTop: 2 }}>{data.number}</Text>
          </View>
        </View>

        <View style={{ paddingHorizontal: 45, paddingTop: 28 }}>
          <View style={{ flexDirection: row, justifyContent: "space-between", marginBottom: 22 }}>
            <View style={{ width: "48%" }}>
              <Text
                style={{
                  color: C.muted,
                  fontSize: 8,
                  fontWeight: 700,
                  marginBottom: 4,
                  textAlign: start,
                }}
              >
                {t.billTo}
              </Text>
              <Text style={{ textAlign: start, lineHeight: 1.5 }}>{data.payerName}</Text>
            </View>
            <View style={{ width: "48%" }}>
              {meta.map(([k, v]) => (
                <View key={k} style={{ flexDirection: row, marginBottom: 3 }}>
                  <Text style={{ width: 80, color: C.muted, textAlign: start }}>{k}</Text>
                  <Text style={{ flex: 1, textAlign: start }}>{v}</Text>
                </View>
              ))}
            </View>
          </View>

          <PdfTable
            theme={{
              fontFamily: body,
              muted: C.muted,
              border: C.ink,
              separator: C.separator,
              rtl,
            }}
            columns={[
              { header: t.description, flex: 5 },
              { header: t.qty, flex: 1, align: "end" },
              { header: t.unit, flex: 2, align: "end" },
              { header: t.amount, flex: 2, align: "end" },
            ]}
            rows={data.lines.map((l) => [
              l.description,
              String(l.quantity),
              money(l.unitMinor),
              money(l.totalMinor),
            ])}
          />

          <View style={{ marginTop: 18, width: 230, alignSelf: rtl ? "flex-start" : "flex-end" }}>
            {totals.map(([k, v, grand]) => (
              <View
                key={k}
                style={{
                  flexDirection: row,
                  justifyContent: "space-between",
                  marginBottom: 4,
                  ...(grand
                    ? { borderTopWidth: 2, borderTopColor: C.ink, paddingTop: 6, marginTop: 4 }
                    : {}),
                }}
              >
                <Text style={grand ? { fontWeight: 700, fontSize: 12 } : {}}>{k}</Text>
                <Text style={grand ? { fontWeight: 700, fontSize: 12 } : {}}>{v}</Text>
              </View>
            ))}
            {data.amountDueMinor !== data.totalMinor && (
              <View style={{ flexDirection: row, justifyContent: "space-between" }}>
                <Text style={{ fontWeight: 700 }}>{t.amountDue}</Text>
                <Text style={{ fontWeight: 700 }}>{money(data.amountDueMinor)}</Text>
              </View>
            )}
          </View>

          {data.notes ? (
            <View style={{ marginTop: 24, padding: 12, backgroundColor: C.panel }}>
              <Text
                style={{
                  color: C.muted,
                  fontSize: 8,
                  fontWeight: 700,
                  marginBottom: 3,
                  textAlign: start,
                }}
              >
                {t.notes}
              </Text>
              <Text style={{ lineHeight: 1.5, textAlign: start }}>{data.notes}</Text>
            </View>
          ) : null}
        </View>

        <View
          fixed
          style={{
            position: "absolute",
            bottom: 34,
            [start]: 45,
            [end]: 45,
            flexDirection: row,
            justifyContent: "space-between",
            alignItems: "center",
            borderTopWidth: 1,
            borderTopColor: C.separator,
            paddingTop: 10,
          }}
        >
          <View style={{ flexDirection: row, alignItems: "center", gap: 6 }}>
            <Text style={{ fontSize: 8, color: C.muted }}>{t.poweredBy}</Text>
            <Wordmark variant={`${lang}-light`} height={14} />
          </View>
          <Text
            style={{ fontSize: 8, color: C.muted }}
            render={({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
              t.page(pageNumber, totalPages)
            }
          />
        </View>
      </Page>
    </Document>
  );
}
