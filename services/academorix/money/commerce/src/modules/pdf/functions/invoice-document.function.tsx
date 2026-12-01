import {
  Document,
  formatDate,
  formatMoney,
  G,
  Image,
  Page,
  Path,
  PdfTable,
  Polygon,
  Svg,
  Text,
  View,
  type FontFace,
} from "@academorix/pdf";
import type QRCode from "qrcode";

import { lazyRequire } from "#lib/lazy-require";

import { FONT_DATA } from "./font-data.function";
import { WORDMARKS } from "./logo-data.function";

// qrcode loads when the first invoice QR is drawn, not at startup (ACA-2096).
const loadQr = lazyRequire<typeof QRCode>("qrcode");

/*
 * The academy fee invoice as the brand kit lays it out (stationery/{en,ar}/invoice.html): a night
 * band with the academy and the document name, bill-to + meta, the lines, totals, a payment note
 * and a "Powered by Academorix" footer. Latin digits in both languages; Arabic mirrors the page
 * (RTL). Pure: data in, element out; `renderInvoicePdf` (invoice-pdf.ts) loads the fonts.
 */

export type InvoiceLang = "en" | "ar";

export interface InvoicePdfData {
  number: string;
  /** draft | issued | partially_paid | paid | overdue | void */
  status: string;
  issuedOn: string;
  dueOn: string;
  currency: string;
  lines: {
    description: string;
    quantity: number;
    unitMinor: number;
    /** What the row adds to the total (net + VAT). */
    totalMinor: number;
    /** Per line, as stored at issue (money audit D-L3): discount, net before VAT, VAT. */
    discountMinor?: number;
    netMinor?: number;
    taxMinor?: number;
  }[];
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
  /** The payer's address and tax number when the invoice holds them (a full tax invoice); else omitted. */
  payerAddress?: string | null;
  payerTaxNumber?: string | null;
  /**
   * A credit note, not an invoice: the original invoice it credits and why. Amounts print negative,
   * the title is "Tax Credit Note" when VAT applies, "Credit Note" otherwise; no amount due.
   */
  creditNote?: { originalNumber: string; originalDate: string; reason: string } | null;
  /** The ZATCA QR payload (base64 TLV) of a KSA issuer's invoice; null elsewhere — no QR block. */
  zatcaQr: string | null;
  /** The academy's own footer line and refund policy (Settings Registry); absent = none printed. */
  footerText?: string | null;
  refundPolicy?: string | null;
  /**
   * Spec 057 V.19: the academy letterhead (an entitled academy's name, contrast-checked band
   * colours and uploaded logo, from tenancy `brandingFor`); absent = the Academorix night band
   * and volt rule.
   */
  academy?: {
    name: string;
    /** Null = the Academorix night band, chalk text and volt rule under the academy's name. */
    palette: { band: string; bandForeground: string; keyline: string } | null;
    /** The uploaded logo's bytes (PNG / JPEG) and the background it was made for; null = name only. */
    logo?: { data: Buffer; format: "png" | "jpg"; on: "light" | "dark" } | null;
  } | null;
}

/**
 * The ZATCA QR payload (base64 TLV) a stored `zatca` record carries, for an invoice or for its
 * credit note (a KSA credit note is a ZATCA document too and prints its own QR); null otherwise.
 */
export function zatcaQrOf(zatca: Record<string, unknown> | null | undefined): string | null {
  const qr = zatca?.qr;
  return typeof qr === "string" && qr.length > 0 ? qr : null;
}

/** The PDF image format of a logo's content type; null when the renderer can't draw it. */
export function logoFormat(contentType: string | null): "png" | "jpg" | null {
  const t = contentType?.split(";")[0]?.trim().toLowerCase();
  return t === "image/png" ? "png" : t === "image/jpeg" || t === "image/jpg" ? "jpg" : null;
}

const LOGO_MAX_BYTES = 512 * 1024;

/**
 * The letterhead logo's bytes: only our own brand-assets copy of an uploaded logo (never an
 * address the academy typed), PNG or JPEG, at most 512 KB, within 2 s. Anything else, or any
 * failure, prints the name only — a logo never stops the invoice.
 */
export async function letterheadLogo(
  b: { source: string; logoUrl: string | null; logoHosted?: boolean; logoOn: string } | null,
  get: (url: string, init: { signal: AbortSignal }) => Promise<Response> = fetch,
): Promise<NonNullable<NonNullable<InvoicePdfData["academy"]>["logo"]> | null> {
  if (!b || b.source !== "academy" || !b.logoHosted || !b.logoUrl?.startsWith("https://"))
    return null;
  try {
    const res = await get(b.logoUrl, { signal: AbortSignal.timeout(2_000) });
    const format = logoFormat(res.headers.get("content-type"));
    if (!res.ok || !format) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (!data.length || data.length > LOGO_MAX_BYTES) return null;
    return { data, format, on: b.logoOn === "dark" ? "dark" : "light" };
  } catch {
    return null;
  }
}

/** Pure: the academy letterhead from a brandingFor answer; only an entitled academy gets one. */
export function letterheadOf(
  b: {
    source: string;
    academy: { name: string };
    palette: { band: string; bandForeground: string; keyline: string } | null;
  } | null,
): InvoicePdfData["academy"] {
  if (!b || b.source !== "academy") return null;
  const p = b.palette;
  return {
    name: b.academy.name,
    palette: p ? { band: p.band, bandForeground: p.bandForeground, keyline: p.keyline } : null,
  };
}

const T = {
  en: {
    invoice: "Invoice",
    taxInvoice: "Tax Invoice",
    creditNote: "Credit Note",
    taxCreditNote: "Tax Credit Note",
    creditFor: "Credit for invoice",
    creditReason: "Reason",
    supplyDate: "Date of supply",
    discountCol: "Discount",
    netCol: "Net",
    vatCol: "VAT",
    beforeVat: "Total before VAT",
    pricesIncludeVat: "Prices include VAT",
    ofWhichVat: (pct: string) => `of which VAT (${pct}%)`,
    taxNo: "Tax no.",
    trn: "TRN",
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
    refundPolicy: "Refund policy",
    zatcaQr: "Scan to verify this e-invoice (ZATCA)",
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
    taxInvoice: "فاتورة ضريبية",
    creditNote: "إشعار دائن",
    taxCreditNote: "إشعار دائن ضريبي",
    creditFor: "إشعار دائن للفاتورة",
    creditReason: "السبب",
    supplyDate: "تاريخ التوريد",
    discountCol: "الخصم",
    netCol: "الصافي",
    vatCol: "الضريبة",
    beforeVat: "الإجمالي قبل الضريبة",
    pricesIncludeVat: "الأسعار شاملة الضريبة",
    ofWhichVat: (pct: string) => `منها ضريبة القيمة المضافة (${pct}%)`,
    taxNo: "الرقم الضريبي",
    trn: "الرقم الضريبي",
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
    refundPolicy: "سياسة الاسترداد",
    zatcaQr: "امسح الرمز للتحقق من الفاتورة الإلكترونية (هيئة الزكاة والضريبة والجمارك)",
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

// sRGB renderings of the kit's oklch tokens (a PDF has no oklch).
const C = {
  night: "#0C0D0B",
  paper: "#FAFBF6",
  ink: "#1F211C",
  muted: "#5C6157",
  separator: "#E4E7DF",
  volt: "#B5FF56",
  chalk: "#F5F5F4",
};

/** Families the fonts below register under; one entry per Google Fonts unicode subset. */
export const FONT_STACKS = {
  en: { body: ["Barlow", "Tajawal-ar"], display: ["BarlowCondensed"] },
  ar: { body: ["Tajawal-ar", "Tajawal-lat"], display: ["Changa-ar", "Changa-lat"] },
};

const face = (family: string, key: string, weight = 400, style: "normal" | "italic" = "normal") =>
  ({
    family,
    data: new Uint8Array(Buffer.from(FONT_DATA[key]!, "base64")),
    weight,
    style,
  }) satisfies FontFace;

export const invoiceFonts = (): FontFace[] => [
  face("Barlow", "barlow-latin-400", 400),
  face("Barlow", "barlow-latin-600", 600),
  face("Barlow", "barlow-latin-700", 700),
  face("BarlowCondensed", "barlow-condensed-latin-900-italic", 900, "italic"),
  face("Tajawal-ar", "tajawal-arabic-400", 400),
  face("Tajawal-ar", "tajawal-arabic-700", 700),
  face("Tajawal-lat", "tajawal-latin-400", 400),
  face("Tajawal-lat", "tajawal-latin-700", 700),
  face("Changa-ar", "changa-arabic", 400),
  face("Changa-ar", "changa-arabic", 700),
  face("Changa-lat", "changa-latin", 400),
  face("Changa-lat", "changa-latin", 700),
];

function Wordmark({ variant, height }: { variant: string; height: number }) {
  const w = WORDMARKS[variant]!;
  const [, , vw, vh] = w.viewBox.split(" ").map(Number) as [number, number, number, number];
  return (
    <Svg viewBox={w.viewBox} style={{ height, width: (height * vw) / vh }}>
      <Polygon points={w.polyPoints} fill={w.polyFill} />
      <G transform={w.transform}>
        <Path d={w.d} fill={w.fill} />
      </G>
    </Svg>
  );
}

export function InvoiceDocument({ data, lang }: { data: InvoicePdfData; lang: InvoiceLang }) {
  const t = T[lang];
  const rtl = lang === "ar";
  const body = FONT_STACKS[lang].body;
  const display = FONT_STACKS[lang].display;
  const row = rtl ? "row-reverse" : "row";
  const start = rtl ? "right" : "left";
  const end = rtl ? "left" : "right";
  const money = (n: number) => formatMoney(sign * n, data.currency);
  const pct = String(data.rateBps / 100);
  // "Tax Invoice" only when VAT is charged; an unregistered supplier's document is an "Invoice" with
  // no VAT row (money audit D-L2: never print VAT at 0% for a supplier that does not charge it).
  const chargesVat = data.rateBps > 0;
  const cn = data.creditNote ?? null;
  const sign = cn ? -1 : 1; // a credit note's amounts print negative
  const docTitle = cn
    ? chargesVat
      ? t.taxCreditNote
      : t.creditNote
    : chargesVat
      ? t.taxInvoice
      : t.invoice;
  const status = t.statuses[data.status] ?? data.status;
  const issuer = data.issuer;
  const p = data.academy?.palette;
  const band = p
    ? { bg: p.band, fg: p.bandForeground, rule: p.keyline }
    : { bg: C.night, fg: C.chalk, rule: C.volt };
  const subline = issuer
    ? [
        issuer.address,
        // A tax number is printed only on a document that charges VAT (never on a non-VAT invoice).
        chargesVat && issuer.vatNumber ? `${t.trn} ${issuer.vatNumber}` : null,
        issuer.crNumber ? `${t.crNo} ${issuer.crNumber}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const meta: [string, string][] = [
    [t.issued, formatDate(data.issuedOn, lang)],
    // The tax point: the supply is dated the day of issue unless the document says otherwise.
    ...(chargesVat
      ? ([[t.supplyDate, formatDate(data.issuedOn, lang)]] as [string, string][])
      : []),
    ...(cn
      ? ([
          [t.creditFor, `${cn.originalNumber} · ${formatDate(cn.originalDate, lang)}`],
          [t.creditReason, cn.reason],
        ] as [string, string][])
      : [
          [t.due, formatDate(data.dueOn, lang)] as [string, string],
          ...(data.athleteName ? ([[t.athlete, data.athleteName]] as [string, string][]) : []),
          [t.status, status] as [string, string],
        ]),
  ];
  const netTotal = data.totalMinor - data.taxMinor;
  // Prices typed with VAT included: subtotal - discount is the total, not the net.
  const inclusive = chargesVat && data.subtotalMinor - data.discountMinor !== netTotal;
  const totals: [string, string, boolean][] = inclusive
    ? ([
        [t.pricesIncludeVat, "", false],
        [t.total, money(data.totalMinor), true],
        [t.ofWhichVat(pct), money(data.taxMinor), false],
      ] as [string, string, boolean][])
    : ([
        [t.subtotal, money(data.subtotalMinor), false],
        ...(data.discountMinor > 0
          ? ([
              [
                t.discount,
                cn
                  ? formatMoney(data.discountMinor, data.currency)
                  : `-${formatMoney(data.discountMinor, data.currency)}`,
                false,
              ],
            ] as [string, string, boolean][])
          : []),
        ...(chargesVat
          ? ([
              [t.beforeVat, money(netTotal), false],
              [t.vat(pct), money(data.taxMinor), false],
            ] as [string, string, boolean][])
          : []),
        [t.total, money(data.totalMinor), true],
      ] as [string, string, boolean][]);
  const showLineTax = chargesVat && data.lines.every((l) => l.netMinor !== undefined);
  const columns = showLineTax
    ? [
        { header: t.description, flex: 4 },
        { header: t.qty, flex: 1, align: "end" as const },
        { header: t.unit, flex: 2, align: "end" as const },
        { header: t.discountCol, flex: 2, align: "end" as const },
        { header: t.netCol, flex: 2, align: "end" as const },
        { header: t.vat(pct), flex: 2, align: "end" as const },
        { header: t.amount, flex: 2, align: "end" as const },
      ]
    : [
        { header: t.description, flex: 5 },
        { header: t.qty, flex: 1, align: "end" as const },
        { header: t.unit, flex: 2, align: "end" as const },
        { header: t.amount, flex: 2, align: "end" as const },
      ];
  const rows = data.lines.map((l) =>
    showLineTax
      ? [
          l.description,
          String(l.quantity),
          money(l.unitMinor),
          money(l.discountMinor ?? 0),
          money(l.netMinor ?? l.totalMinor),
          money(l.taxMinor ?? 0),
          money(l.totalMinor),
        ]
      : [l.description, String(l.quantity), money(l.unitMinor), money(l.totalMinor)],
  );

  return (
    <Document title={`${docTitle} ${data.number}`} language={lang} creator="Academorix">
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
            backgroundColor: band.bg,
            color: band.fg,
            borderBottomWidth: 4,
            borderBottomColor: band.rule,
            paddingVertical: 28,
            marginTop: -36,
            paddingHorizontal: 45,
            flexDirection: row,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <View style={{ flex: 1 }}>
            {data.academy?.logo ? (
              // On a tile of the background the logo was made for, whatever the band colour.
              <View
                style={{
                  backgroundColor: data.academy.logo.on === "dark" ? C.night : C.paper,
                  borderRadius: 4,
                  padding: 4,
                  marginBottom: 6,
                  alignSelf: rtl ? "flex-end" : "flex-start",
                }}
              >
                <Image
                  src={{ data: data.academy.logo.data, format: data.academy.logo.format }}
                  style={{ height: 28, maxWidth: 120, objectFit: "contain" }}
                />
              </View>
            ) : null}
            {data.academy && data.academy.name !== issuer?.legalName ? (
              <Text
                style={{
                  fontFamily: body,
                  fontWeight: 700,
                  fontSize: 16,
                  color: band.fg,
                  textAlign: start,
                  marginBottom: 2,
                }}
              >
                {data.academy.name}
              </Text>
            ) : null}
            <Text
              style={{
                fontFamily: body,
                fontWeight: 700,
                fontSize: data.academy && data.academy.name !== issuer?.legalName ? 10 : 14,
                color: band.fg,
                textAlign: start,
              }}
            >
              {issuer?.legalName ?? t.noEntity}
            </Text>
            <Text
              style={{
                fontSize: 8.5,
                color: band.fg,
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
                color: band.fg,
                textTransform: rtl ? "none" : "uppercase",
              }}
            >
              {docTitle}
            </Text>
            <Text style={{ fontSize: 9, color: band.fg, marginTop: 2 }}>{data.number}</Text>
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
              {data.payerAddress ? (
                <Text style={{ textAlign: start, lineHeight: 1.5 }}>{data.payerAddress}</Text>
              ) : null}
              {data.payerTaxNumber ? (
                <Text style={{ textAlign: start, lineHeight: 1.5 }}>
                  {`${t.taxNo} ${data.payerTaxNumber}`}
                </Text>
              ) : null}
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
            columns={columns}
            rows={rows}
          />

          <View
            style={{
              marginTop: 18,
              flexDirection: row,
              justifyContent: "space-between",
              alignItems: "flex-start",
            }}
          >
            <View style={{ width: 150 }}>
              {data.zatcaQr ? (
                <View>
                  <ZatcaQr payload={data.zatcaQr} size={96} />
                  <Text style={{ fontSize: 7, color: C.muted, marginTop: 4, textAlign: start }}>
                    {t.zatcaQr}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={{ width: 230 }}>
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
              {!cn && data.amountDueMinor !== data.totalMinor && (
                <View style={{ flexDirection: row, justifyContent: "space-between" }}>
                  <Text style={{ fontWeight: 700 }}>{t.amountDue}</Text>
                  <Text style={{ fontWeight: 700 }}>{money(data.amountDueMinor)}</Text>
                </View>
              )}
            </View>
          </View>

          {data.notes ? (
            <View style={{ marginTop: 24, padding: 12, backgroundColor: "#EEF0E8" }}>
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

          {data.refundPolicy ? (
            <View style={{ marginTop: 16 }}>
              <Text
                style={{
                  color: C.muted,
                  fontSize: 8,
                  fontWeight: 700,
                  marginBottom: 3,
                  textAlign: start,
                }}
              >
                {t.refundPolicy}
              </Text>
              <Text style={{ fontSize: 8, lineHeight: 1.5, textAlign: start }}>
                {data.refundPolicy}
              </Text>
            </View>
          ) : null}
        </View>

        {data.footerText ? (
          <Text
            fixed
            style={{
              position: "absolute",
              bottom: 58,
              [start]: 45,
              [end]: 45,
              fontSize: 7,
              lineHeight: 1.4,
              color: C.muted,
              textAlign: start,
            }}
          >
            {data.footerText}
          </Text>
        ) : null}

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

/**
 * The ZATCA QR as vector modules in one path (no raster). The payload is the base64 TLV itself,
 * as ZATCA's scanner reads it; a 4-module quiet zone keeps it scannable.
 */
export function zatcaQrPath(payload: string): { d: string; size: number } {
  const { modules } = loadQr().create(payload, { errorCorrectionLevel: "M" });
  const quiet = 4;
  let d = "";
  for (let r = 0; r < modules.size; r++)
    for (let c = 0; c < modules.size; c++)
      if (modules.get(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  return { d, size: modules.size + quiet * 2 };
}

function ZatcaQr({ payload, size }: { payload: string; size: number }) {
  const qr = zatcaQrPath(payload);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`}>
      <Path d={qr.d} fill={C.ink} />
    </Svg>
  );
}
