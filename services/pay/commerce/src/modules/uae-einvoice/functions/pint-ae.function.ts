import { createHash } from "node:crypto";

/*
 * UAE e-invoicing: the PINT AE invoice (ACA-28, flag `commerce.einvoicing.uae`, off everywhere).
 *
 * The UAE's e-invoicing runs on the Peppol five-corner model: the seller's Accredited Service
 * Provider (ASP) receives a UBL 2.1 document in the PINT AE specialisation (the Peppol
 * International invoice, UAE profile), validates it, delivers it to the buyer's ASP and reports
 * its tax data to the Federal Tax Authority. This file writes that document and checks the rules
 * we can check offline. Every amount is integer minor units (fils for AED) and every VAT rate is
 * integer basis points (500 = 5.00 %), so nothing here touches a float; the XML text is the only
 * place a decimal point appears. The chosen ASP's own validation is the authority on the bytes:
 * the field-level conformance run belongs to the provider ADR once the owner picks one.
 *
 * A tax invoice is `Invoice` (type code 380), a tax credit note is `CreditNote` (381) with the
 * invoice it corrects in `BillingReference`. The eight PINT AE transaction flags (free zone,
 * deemed supply, margin scheme, summary, continuous supply, disclosed agent, e-commerce, export)
 * are the `name` attribute of the type code, one `0` / `1` each, in the order of
 * `PINT_AE_TRANSACTION_FLAGS`.
 */

/** PINT AE customisation id (Peppol International, UAE billing profile). */
export const PINT_AE_CUSTOMIZATION_ID = "urn:peppol:pint:billing-1@ae-1";
/** Peppol BIS billing process id. */
export const PINT_AE_PROFILE_ID = "urn:peppol:bis:billing";
/** Peppol participant scheme for a UAE Tax Identification Number (the TRN's first ten digits). */
export const PINT_AE_ENDPOINT_SCHEME = "0235";
/** The tax currency of every UAE invoice. */
export const AED = "AED";

/** Which UBL document a PINT AE document is. */
export type PintAeDocumentType = "invoice" | "credit_note";

/**
 * VAT category (UNCL5305 subset PINT AE uses): S standard rated, Z zero rated, E exempt,
 * O outside the scope of VAT, AE reverse charge.
 */
export type PintAeVatCategory = "S" | "Z" | "E" | "O" | "AE";

/** Every VAT category, checked against the union. */
export const PINT_AE_VAT_CATEGORIES = [
  "S",
  "Z",
  "E",
  "O",
  "AE",
] as const satisfies readonly PintAeVatCategory[];

/** The UAE standard VAT rate in basis points (5 %). */
export const UAE_STANDARD_RATE_BP = 500;

/** Emirate codes PINT AE uses for a UAE address's country subdivision. */
export type PintAeEmirate = "AUH" | "DXB" | "SHJ" | "AJM" | "UAQ" | "RAK" | "FUJ";

/** Every emirate code, checked against the union. */
export const PINT_AE_EMIRATES = [
  "AUH",
  "DXB",
  "SHJ",
  "AJM",
  "UAQ",
  "RAK",
  "FUJ",
] as const satisfies readonly PintAeEmirate[];

/** The eight PINT AE transaction flags, in the order they are written. */
export type PintAeTransactionFlag =
  | "freeZone"
  | "deemedSupply"
  | "marginScheme"
  | "summaryInvoice"
  | "continuousSupply"
  | "disclosedAgent"
  | "eCommerce"
  | "export";

/** The transaction flags in their written order (position 1 to 8 of the type code's `name`). */
export const PINT_AE_TRANSACTION_FLAGS = [
  "freeZone",
  "deemedSupply",
  "marginScheme",
  "summaryInvoice",
  "continuousSupply",
  "disclosedAgent",
  "eCommerce",
  "export",
] as const satisfies readonly PintAeTransactionFlag[];

/** A postal address on a PINT AE party. */
export interface PintAeAddress {
  street: string;
  city: string;
  /** ISO 3166-1 alpha-2 country code. */
  country: string;
  /** Required for a UAE address (`country` `AE`). */
  emirate?: PintAeEmirate | null;
  postalCode?: string | null;
}

/** The seller or the buyer. */
export interface PintAeParty {
  /** Registered legal name. */
  name: string;
  /** UAE Tax Registration Number (15 digits). Required for the seller. */
  trn: string | null;
  address: PintAeAddress;
  /**
   * Peppol endpoint (the UAE TIN, 10 digits). Defaults to the first ten digits of `trn`; a party
   * with neither is written without an endpoint (the ASP routes it as a non-Peppol buyer).
   */
  endpointId?: string | null;
}

/** One invoice line. */
export interface PintAeLine {
  id: string;
  name: string;
  /** Whole units, at least 1. */
  quantity: number;
  /** Price of one unit before any line discount, minor units. */
  unitPriceMinor: number;
  /** Line net (quantity × unit price less the line discount), minor units. */
  netMinor: number;
  vatCategory: PintAeVatCategory;
  /** VAT rate in basis points: 500 for S, 0 for every other category. */
  vatRateBp: number;
}

/** The invoice this credit note corrects. */
export interface PintAeBillingReference {
  number: string;
  /** YYYY-MM-DD */
  issueDate: string;
}

/** Everything a PINT AE document is written from. */
export interface PintAeInvoice {
  type: PintAeDocumentType;
  /** The academy's own invoice number. */
  number: string;
  /** A UUID, unique per document. */
  uuid: string;
  /** YYYY-MM-DD */
  issueDate: string;
  /** YYYY-MM-DD; invoices only. */
  dueDate?: string | null;
  /** ISO 4217 code of the document currency. */
  currency: string;
  /** Required when `currency` is not AED: the VAT total in fils (the AED tax total). */
  vatInAedMinor?: number | null;
  /** Required for a credit note. */
  billingReference?: PintAeBillingReference | null;
  /** Flags that apply; any flag left out is `0`. */
  transactionFlags?: Partial<Record<PintAeTransactionFlag, boolean>>;
  seller: PintAeParty;
  buyer: PintAeParty;
  lines: PintAeLine[];
  /** Already paid against this document, minor units. */
  prepaidMinor?: number;
}

/** One VAT breakdown row (per category and rate). */
export interface PintAeVatSubtotal {
  category: PintAeVatCategory;
  rateBp: number;
  taxableMinor: number;
  vatMinor: number;
}

/** The document totals, minor units. */
export interface PintAeTotals {
  lineTotalMinor: number;
  taxExclusiveMinor: number;
  vatMinor: number;
  taxInclusiveMinor: number;
  prepaidMinor: number;
  payableMinor: number;
  subtotals: PintAeVatSubtotal[];
}

/** What an offline check can refuse. */
export type PintAeIssue =
  | "number_missing"
  | "uuid_invalid"
  | "date_invalid"
  | "currency_invalid"
  | "aed_vat_missing"
  | "seller_name_missing"
  | "seller_trn_missing"
  | "seller_trn_invalid"
  | "buyer_name_missing"
  | "buyer_trn_invalid"
  | "emirate_missing"
  | "endpoint_invalid"
  | "no_lines"
  | "quantity_invalid"
  | "amount_not_integer"
  | "line_net_above_gross"
  | "vat_rate_invalid"
  | "credit_reference_missing"
  | "payable_negative";

/** A written document, ready for an ASP. */
export interface PintAeDocument {
  xml: string;
  /** Hex SHA-256 of `xml` (UTF-8). */
  sha256: string;
  totals: PintAeTotals;
}

/** The builder's answer: the document, or every offline issue found. */
export type PintAeBuildResult =
  | { ok: true; document: PintAeDocument }
  | { ok: false; issues: PintAeIssue[] };

// --- checks -------------------------------------------------------------------------------------

const TRN = /^1\d{14}$/;
const TIN = /^1\d{9}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURRENCY = /^[A-Z]{3}$/;

/** True for a well-formed UAE Tax Registration Number (15 digits, starting with 1). */
export const isUaeTrn = (v: string): boolean => TRN.test(v);

const isDate = (v: string): boolean => DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** The Peppol endpoint of a party: its own, or the TIN inside its TRN, or none. */
export function endpointOf(p: PintAeParty): string | null {
  if (p.endpointId) return p.endpointId;
  return p.trn && isUaeTrn(p.trn) ? p.trn.slice(0, 10) : null;
}

/** Every rule this file can check without the ASP; empty when the document can be written. */
export function checkPintAe(inv: PintAeInvoice): PintAeIssue[] {
  const issues = new Set<PintAeIssue>();
  if (!inv.number.trim()) issues.add("number_missing");
  if (!UUID.test(inv.uuid)) issues.add("uuid_invalid");
  if (!isDate(inv.issueDate) || (inv.dueDate != null && !isDate(inv.dueDate)))
    issues.add("date_invalid");
  if (!CURRENCY.test(inv.currency)) issues.add("currency_invalid");
  else if (inv.currency !== AED && inv.vatInAedMinor == null) issues.add("aed_vat_missing");
  if (inv.vatInAedMinor != null && !Number.isSafeInteger(inv.vatInAedMinor))
    issues.add("amount_not_integer");

  if (!inv.seller.name.trim()) issues.add("seller_name_missing");
  if (!inv.seller.trn) issues.add("seller_trn_missing");
  else if (!isUaeTrn(inv.seller.trn)) issues.add("seller_trn_invalid");
  if (!inv.buyer.name.trim()) issues.add("buyer_name_missing");
  if (inv.buyer.trn && !isUaeTrn(inv.buyer.trn)) issues.add("buyer_trn_invalid");
  for (const p of [inv.seller, inv.buyer]) {
    if (p.address.country === "AE" && !p.address.emirate) issues.add("emirate_missing");
    if (p.endpointId != null && !TIN.test(p.endpointId)) issues.add("endpoint_invalid");
  }

  if (inv.lines.length === 0) issues.add("no_lines");
  for (const l of inv.lines) {
    if (!Number.isSafeInteger(l.quantity) || l.quantity < 1) issues.add("quantity_invalid");
    if (
      !Number.isSafeInteger(l.unitPriceMinor) ||
      !Number.isSafeInteger(l.netMinor) ||
      !Number.isSafeInteger(l.vatRateBp)
    )
      issues.add("amount_not_integer");
    else if (l.netMinor > l.unitPriceMinor * l.quantity) issues.add("line_net_above_gross");
    const rateOk = l.vatCategory === "S" ? l.vatRateBp === UAE_STANDARD_RATE_BP : l.vatRateBp === 0;
    if (!rateOk) issues.add("vat_rate_invalid");
  }
  if (inv.prepaidMinor != null && !Number.isSafeInteger(inv.prepaidMinor))
    issues.add("amount_not_integer");
  if (inv.type === "credit_note" && !inv.billingReference) issues.add("credit_reference_missing");

  if (issues.size === 0 && pintAeTotals(inv).payableMinor < 0) issues.add("payable_negative");
  return [...issues];
}

// --- totals -------------------------------------------------------------------------------------

/** VAT on a taxable amount: half up, away from zero, all in integers. */
export function vatOf(taxableMinor: number, rateBp: number): number {
  const sign = taxableMinor < 0 ? -1 : 1;
  const abs = Math.abs(taxableMinor) * rateBp;
  return sign * Math.floor((abs + 5_000) / 10_000);
}

/**
 * The document totals. VAT is worked out once per category and rate on the summed line nets
 * (the EN 16931 / PINT rule), never per line, so the breakdown and the total agree to the fil.
 */
export function pintAeTotals(inv: PintAeInvoice): PintAeTotals {
  const groups = new Map<string, PintAeVatSubtotal>();
  let lineTotalMinor = 0;
  for (const l of inv.lines) {
    lineTotalMinor += l.netMinor;
    const key = `${l.vatCategory}:${l.vatRateBp}`;
    const g = groups.get(key) ?? {
      category: l.vatCategory,
      rateBp: l.vatRateBp,
      taxableMinor: 0,
      vatMinor: 0,
    };
    g.taxableMinor += l.netMinor;
    groups.set(key, g);
  }
  const subtotals = [...groups.values()]
    .map((g) => ({ ...g, vatMinor: vatOf(g.taxableMinor, g.rateBp) }))
    .sort((a, b) =>
      a.category === b.category ? a.rateBp - b.rateBp : a.category < b.category ? -1 : 1,
    );
  const vatMinor = subtotals.reduce((s, g) => s + g.vatMinor, 0);
  const prepaidMinor = inv.prepaidMinor ?? 0;
  const taxInclusiveMinor = lineTotalMinor + vatMinor;
  return {
    lineTotalMinor,
    taxExclusiveMinor: lineTotalMinor,
    vatMinor,
    taxInclusiveMinor,
    prepaidMinor,
    payableMinor: taxInclusiveMinor - prepaidMinor,
    subtotals,
  };
}

// --- XML ----------------------------------------------------------------------------------------

const NS = {
  invoice: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
  creditNote: "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2",
  cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
};

const text = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#xD;");
const attr = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");

/** One element, attributes sorted by name; falsy children are skipped. */
function el(
  name: string,
  attrs: Record<string, string> | null,
  ...content: (string | false | null | undefined)[]
): string {
  const a = attrs
    ? Object.keys(attrs)
        .sort()
        .map((k) => ` ${k}="${attr(attrs[k]!)}"`)
        .join("")
    : "";
  return `<${name}${a}>${content.filter((c): c is string => typeof c === "string").join("")}</${name}>`;
}

/** A text-only element. */
const t = (name: string, value: string, attrs: Record<string, string> | null = null): string =>
  el(name, attrs, text(value));

/** Minor units as a two-decimal amount (`12345` → `123.45`), with no float in between. */
export function minorToAmount(m: number): string {
  const neg = m < 0;
  const v = Math.abs(m).toString().padStart(3, "0");
  return `${neg ? "-" : ""}${v.slice(0, -2)}.${v.slice(-2)}`;
}

/** Basis points as a percent (`500` → `5.00`). */
const percent = (bp: number): string => minorToAmount(bp);

/** The type code's `name`: one `0` / `1` per transaction flag, in order. */
export function transactionFlagCode(flags: PintAeInvoice["transactionFlags"]): string {
  return PINT_AE_TRANSACTION_FLAGS.map((f) => (flags?.[f] ? "1" : "0")).join("");
}

function party(p: PintAeParty): string {
  const endpoint = endpointOf(p);
  const a = p.address;
  return el(
    "cac:Party",
    null,
    endpoint ? t("cbc:EndpointID", endpoint, { schemeID: PINT_AE_ENDPOINT_SCHEME }) : null,
    el(
      "cac:PostalAddress",
      null,
      t("cbc:StreetName", a.street),
      t("cbc:CityName", a.city),
      a.postalCode ? t("cbc:PostalZone", a.postalCode) : null,
      a.emirate ? t("cbc:CountrySubentity", a.emirate) : null,
      el("cac:Country", null, t("cbc:IdentificationCode", a.country)),
    ),
    p.trn
      ? el(
          "cac:PartyTaxScheme",
          null,
          t("cbc:CompanyID", p.trn),
          el("cac:TaxScheme", null, t("cbc:ID", "VAT")),
        )
      : null,
    el("cac:PartyLegalEntity", null, t("cbc:RegistrationName", p.name)),
  );
}

function taxCategory(tag: string, category: PintAeVatCategory, rateBp: number): string {
  return el(
    tag,
    null,
    t("cbc:ID", category),
    t("cbc:Percent", percent(rateBp)),
    el("cac:TaxScheme", null, t("cbc:ID", "VAT")),
  );
}

function line(inv: PintAeInvoice, l: PintAeLine): string {
  const cur = { currencyID: inv.currency };
  const credit = inv.type === "credit_note";
  const discount = l.unitPriceMinor * l.quantity - l.netMinor;
  return el(
    credit ? "cac:CreditNoteLine" : "cac:InvoiceLine",
    null,
    t("cbc:ID", l.id),
    t(credit ? "cbc:CreditedQuantity" : "cbc:InvoicedQuantity", String(l.quantity), {
      unitCode: "C62",
    }),
    t("cbc:LineExtensionAmount", minorToAmount(l.netMinor), cur),
    discount > 0
      ? el(
          "cac:AllowanceCharge",
          null,
          t("cbc:ChargeIndicator", "false"),
          t("cbc:AllowanceChargeReason", "Discount"),
          t("cbc:Amount", minorToAmount(discount), cur),
        )
      : null,
    el(
      "cac:Item",
      null,
      t("cbc:Name", l.name),
      taxCategory("cac:ClassifiedTaxCategory", l.vatCategory, l.vatRateBp),
    ),
    el("cac:Price", null, t("cbc:PriceAmount", minorToAmount(l.unitPriceMinor), cur)),
  );
}

/** The PINT AE XML of a document that passed `checkPintAe` (compact, no whitespace). */
export function pintAeXml(inv: PintAeInvoice, totals: PintAeTotals = pintAeTotals(inv)): string {
  const credit = inv.type === "credit_note";
  const cur = { currencyID: inv.currency };
  const foreign = inv.currency !== AED;
  const root = credit ? "CreditNote" : "Invoice";
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    el(
      root,
      {
        xmlns: credit ? NS.creditNote : NS.invoice,
        "xmlns:cac": NS.cac,
        "xmlns:cbc": NS.cbc,
      },
      t("cbc:CustomizationID", PINT_AE_CUSTOMIZATION_ID),
      t("cbc:ProfileID", PINT_AE_PROFILE_ID),
      t("cbc:ID", inv.number),
      t("cbc:UUID", inv.uuid),
      t("cbc:IssueDate", inv.issueDate),
      !credit && inv.dueDate ? t("cbc:DueDate", inv.dueDate) : null,
      t(credit ? "cbc:CreditNoteTypeCode" : "cbc:InvoiceTypeCode", credit ? "381" : "380", {
        name: transactionFlagCode(inv.transactionFlags),
      }),
      t("cbc:DocumentCurrencyCode", inv.currency),
      foreign ? t("cbc:TaxCurrencyCode", AED) : null,
      credit && inv.billingReference
        ? el(
            "cac:BillingReference",
            null,
            el(
              "cac:InvoiceDocumentReference",
              null,
              t("cbc:ID", inv.billingReference.number),
              t("cbc:IssueDate", inv.billingReference.issueDate),
            ),
          )
        : null,
      el("cac:AccountingSupplierParty", null, party(inv.seller)),
      el("cac:AccountingCustomerParty", null, party(inv.buyer)),
      el(
        "cac:TaxTotal",
        null,
        t("cbc:TaxAmount", minorToAmount(totals.vatMinor), cur),
        ...totals.subtotals.map((s) =>
          el(
            "cac:TaxSubtotal",
            null,
            t("cbc:TaxableAmount", minorToAmount(s.taxableMinor), cur),
            t("cbc:TaxAmount", minorToAmount(s.vatMinor), cur),
            taxCategory("cac:TaxCategory", s.category, s.rateBp),
          ),
        ),
      ),
      foreign
        ? el(
            "cac:TaxTotal",
            null,
            t("cbc:TaxAmount", minorToAmount(inv.vatInAedMinor ?? 0), { currencyID: AED }),
          )
        : null,
      el(
        "cac:LegalMonetaryTotal",
        null,
        t("cbc:LineExtensionAmount", minorToAmount(totals.lineTotalMinor), cur),
        t("cbc:TaxExclusiveAmount", minorToAmount(totals.taxExclusiveMinor), cur),
        t("cbc:TaxInclusiveAmount", minorToAmount(totals.taxInclusiveMinor), cur),
        totals.prepaidMinor
          ? t("cbc:PrepaidAmount", minorToAmount(totals.prepaidMinor), cur)
          : null,
        t("cbc:PayableAmount", minorToAmount(totals.payableMinor), cur),
      ),
      ...inv.lines.map((l) => line(inv, l)),
    )
  );
}

/** Hex SHA-256 of a document's UTF-8 bytes. */
export const pintAeHash = (xml: string): string =>
  createHash("sha256").update(xml, "utf8").digest("hex");

/** Check, total and write a PINT AE document; refuses with every offline issue found. */
export function buildPintAe(inv: PintAeInvoice): PintAeBuildResult {
  const issues = checkPintAe(inv);
  if (issues.length) return { ok: false, issues };
  const totals = pintAeTotals(inv);
  const xml = pintAeXml(inv, totals);
  return { ok: true, document: { xml, sha256: pintAeHash(xml), totals } };
}
