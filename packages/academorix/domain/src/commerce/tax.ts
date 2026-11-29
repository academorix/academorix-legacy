import type { Id, Iso, IsoDate } from "../core/ids";
import type { Money } from "../billing/billing";
import { invoicingEntityFor, missingTaxDetails, type BusinessEntity } from "../people/entities";
import { bpsOf, mulDivRound, providerStepMinor, roundToStepMinor } from "./amounts";
import type { CreditNoteId, RefundId } from "./ids";

/*
 * VAT per region, resolved from the scope's invoicing entity (entities.ts): the
 * entity's country picks the regime, so a Riyadh branch invoices under Saudi VAT
 * through the KSA company even inside a UAE-headquartered academy.
 *
 * Rounding rule: VAT is computed PER LINE, half-up to the minor unit, then summed
 * (ZATCA's and the FTA's accepted method). Totals are therefore exactly the sum of
 * their lines — never a separately-rounded invoice-level figure.
 */

export interface TaxRegime {
  country: string;
  name: string;
  /** Standard rate in basis points. */
  rateBps: number;
  /** What the tax number is called on the invoice. */
  taxNumberLabel: string;
  /** Electronic invoicing scheme the entity must comply with, if any. */
  eInvoicing: "zatca" | "uae_einvoicing" | null;
}

export const TAX_REGIMES: Readonly<Record<string, TaxRegime>> = {
  AE: {
    country: "AE",
    name: "UAE VAT",
    rateBps: 500,
    taxNumberLabel: "TRN",
    eInvoicing: "uae_einvoicing",
  },
  SA: {
    country: "SA",
    name: "KSA VAT",
    rateBps: 1500,
    taxNumberLabel: "VAT number",
    eInvoicing: "zatca",
  },
  BH: {
    country: "BH",
    name: "Bahrain VAT",
    rateBps: 1000,
    taxNumberLabel: "VAT account number",
    eInvoicing: null,
  },
  OM: { country: "OM", name: "Oman VAT", rateBps: 500, taxNumberLabel: "VATIN", eInvoicing: null },
};

const NO_TAX: TaxRegime = {
  country: "",
  name: "No VAT",
  rateBps: 0,
  taxNumberLabel: "Tax number",
  eInvoicing: null,
};

export function taxRegimeFor(country: string): TaxRegime {
  return TAX_REGIMES[country] ?? { ...NO_TAX, country };
}

/** VAT on a net amount, half-up. */
export const vatOnNet = (netMinor: number, rateBps: number): number => bpsOf(netMinor, rateBps);

/** Split a VAT-inclusive amount into net + VAT (net rounded half-up, VAT is the rest). */
export function splitGross(grossMinor: number, rateBps: number): { net: number; tax: number } {
  const net = mulDivRound(grossMinor, 10_000, 10_000 + rateBps);
  return { net, tax: grossMinor - net };
}

export interface TaxLineInput {
  quantity: number;
  unitMinor: number;
  discountMinor: number;
}

export interface TaxLineResult {
  grossMinor: number;
  discountMinor: number;
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export interface TaxTotals {
  lines: TaxLineResult[];
  subtotal: number;
  discount: number;
  net: number;
  tax: number;
  total: number;
}

/**
 * Settings `tax.priceEntry` / `tax.rounding`. `gross`: the prices typed in already include VAT,
 * so `unitMinor` and `discountMinor` are VAT-inclusive and `subtotal - discount = total` (not net).
 * `document`: VAT is rounded once on the document, the last line absorbs the difference so the
 * lines still sum to the totals.
 */
export interface TaxPolicy {
  entry: "net" | "gross";
  rounding: "line" | "document";
}
export const DEFAULT_TAX_POLICY: TaxPolicy = { entry: "net", rounding: "line" };

/** Line-level VAT by default; every total is the exact sum of its lines. */
export function computeTax(
  lines: readonly TaxLineInput[],
  rateBps: number,
  policy: TaxPolicy = DEFAULT_TAX_POLICY,
  /**
   * The invoice currency. KWD / BHD / OMR (…) take card amounts ending in 0: unit price, discount,
   * net and VAT are each rounded half-up to the provider step here, at price entry / invoice
   * total, so every figure shown or charged already ends in 0. Omitted or 2-decimal: unchanged.
   */
  currency?: string,
): TaxTotals {
  const gross = policy.entry === "gross";
  const step = providerStepMinor(currency);
  const out = lines.map((l) => {
    if (!Number.isInteger(l.quantity) || l.quantity < 1)
      throw new Error("Quantity must be a whole number ≥ 1");
    const g = l.quantity * roundToStepMinor(l.unitMinor, step);
    const discount = Math.min(roundToStepMinor(l.discountMinor, step), g);
    const due = g - discount;
    const split = gross ? splitGross(due, rateBps) : { net: due, tax: vatOnNet(due, rateBps) };
    // Net is already on the step in net entry; in gross entry the net is rounded and VAT is the rest.
    const net = step > 1 && gross ? roundToStepMinor(split.net, step) : split.net;
    const tax = step > 1 ? (gross ? due - net : roundToStepMinor(split.tax, step)) : split.tax;
    return {
      grossMinor: g,
      discountMinor: discount,
      netMinor: net,
      taxMinor: tax,
      totalMinor: net + tax,
    };
  });
  if (policy.rounding === "document" && out.length > 0) {
    const sumNet = out.reduce((s, l) => s + l.netMinor, 0);
    const sumTax = out.reduce((s, l) => s + l.taxMinor, 0);
    // Inclusive entry: the gross is fixed, so the document VAT comes from the gross total.
    const target = roundToStepMinor(
      gross ? splitGross(sumNet + sumTax, rateBps).tax : vatOnNet(sumNet, rateBps),
      step,
    );
    const diff = target - sumTax;
    const last = out[out.length - 1]!;
    last.taxMinor += diff;
    if (gross) last.netMinor -= diff;
    else last.totalMinor += diff;
  }
  const sum = (k: keyof TaxLineResult) => out.reduce((s, l) => s + l[k], 0);
  return {
    lines: out,
    subtotal: sum("grossMinor"),
    discount: sum("discountMinor"),
    net: sum("netMinor"),
    tax: sum("taxMinor"),
    total: sum("totalMinor"),
  };
}

/** The amount a customer is shown for a catalogue price: VAT-inclusive or exclusive. */
export function displayPriceMinor(
  priceMinor: number,
  rateBps: number,
  entry: TaxPolicy["entry"],
  display: "inclusive" | "exclusive",
): number {
  if (entry === "gross")
    return display === "inclusive" ? priceMinor : splitGross(priceMinor, rateBps).net;
  return display === "inclusive" ? priceMinor + vatOnNet(priceMinor, rateBps) : priceMinor;
}

/** The Member Config's price display (`payments.prices`): settings plus the academy's VAT rate. */
export interface PriceDisplayPolicy {
  display: "inclusive" | "exclusive";
  entry: TaxPolicy["entry"];
  rateBps: number;
}

/**
 * A catalogue price as a family is shown it, and whether that amount includes VAT (`null`: no
 * VAT applies or the policy is unknown, so the stored price is shown unchanged).
 */
export function shownPrice(
  price: Money,
  policy: PriceDisplayPolicy | null | undefined,
): { price: Money; vat: "incl" | "excl" | null } {
  if (!policy || policy.rateBps <= 0) return { price, vat: null };
  return {
    price: {
      amountMinor: displayPriceMinor(
        price.amountMinor,
        policy.rateBps,
        policy.entry,
        policy.display,
      ),
      currency: price.currency,
    },
    vat: policy.display === "inclusive" ? "incl" : "excl",
  };
}

/**
 * Cash at the desk is settled in multiples of `stepMinor` (0 / 1 = exact, 25 = AED 0.25), half-up.
 * `adjustmentMinor` is what the drawer takes beyond (positive) or short of (negative) the amount due.
 */
export function roundCash(
  dueMinor: number,
  stepMinor: number,
): { tenderedMinor: number; adjustmentMinor: number } {
  if (!Number.isInteger(stepMinor) || stepMinor <= 1)
    return { tenderedMinor: dueMinor, adjustmentMinor: 0 };
  const tenderedMinor = Math.floor((2 * dueMinor + stepMinor) / (2 * stepMinor)) * stepMinor;
  return { tenderedMinor, adjustmentMinor: tenderedMinor - dueMinor };
}

/** Who issues the invoice for a scope, under which regime, and what's missing to comply. */
export interface InvoiceIssuer {
  entity: BusinessEntity;
  inheritedFrom: Id<"scope"> | null;
  regime: TaxRegime;
  /** Tax details the entity still lacks (from `missingTaxDetails`); [] = complete. */
  missing: string[];
}

export function resolveInvoiceIssuer(
  scopeId: Id<"scope">,
  ancestors: readonly Id<"scope">[],
  entities: readonly BusinessEntity[],
): InvoiceIssuer | null {
  const hit = invoicingEntityFor(scopeId, ancestors, entities);
  if (!hit) return null;
  return {
    entity: hit.entity,
    inheritedFrom: hit.inheritedFrom,
    regime: taxRegimeFor(hit.entity.country),
    missing: missingTaxDetails(hit.entity),
  };
}

// --- credit notes ---------------------------------------------------------------------------

/** A tax credit note for a refund: it reverses revenue and output VAT on the original invoice. */
export interface CreditNote {
  id: CreditNoteId;
  number: string;
  invoiceId: Id<"invoice">;
  invoiceNumber: string;
  refundId: RefundId;
  issuedOn: IsoDate;
  reason: string;
  net: Money;
  tax: Money;
  total: Money;
  issuerEntityId: string | null;
}

/**
 * Split a gross refund into the net + VAT the credit note reverses, at the original
 * invoice's effective rate (its own tax / net, so a 0-rated or mixed invoice reverses
 * proportionally). The last refund reverses exactly what's left, so the VAT on an
 * invoice fully refunded in several parts nets to zero.
 */
export function creditNoteSplit(input: {
  refundGross: number;
  invoiceNet: number;
  invoiceTax: number;
  alreadyCreditedNet: number;
  alreadyCreditedTax: number;
}): { net: number; tax: number } {
  const invoiceGross = input.invoiceNet + input.invoiceTax;
  const remainingGross = invoiceGross - input.alreadyCreditedNet - input.alreadyCreditedTax;
  if (input.refundGross > remainingGross)
    throw new Error("Credit exceeds what's left on the invoice");
  if (input.refundGross === remainingGross)
    return {
      net: input.invoiceNet - input.alreadyCreditedNet,
      tax: input.invoiceTax - input.alreadyCreditedTax,
    };
  const tax =
    invoiceGross === 0 ? 0 : mulDivRound(input.refundGross, input.invoiceTax, invoiceGross);
  return { net: input.refundGross - tax, tax };
}

// --- KSA ZATCA (FATOORA) --------------------------------------------------------------------

/**
 * The fields a ZATCA Phase 2 (integration) invoice needs — modelled so the Encore
 * service can build the UBL 2.1 XML, hash, sign and clear/report it. Nothing here
 * talks to the network; the cryptographic stamp is produced later by the service.
 */
export type ZatcaInvoiceKind = "standard" | "simplified";
/** UNTDID 1001: 388 tax invoice, 381 credit note, 383 debit note. */
export type ZatcaTypeCode = 388 | 381 | 383;

export interface ZatcaAddress {
  street: string;
  buildingNumber: string;
  district: string;
  city: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  additionalNumber?: string;
}

export interface ZatcaParty {
  name: string;
  vatNumber: string | null;
  /** Other seller id — CRN for companies. */
  crNumber: string | null;
  address: ZatcaAddress | null;
}

export interface ZatcaLine {
  id: number;
  name: string;
  quantity: number;
  unitPrice: string;
  netAmount: string;
  vatRate: string;
  vatAmount: string;
  /** S standard, Z zero-rated, E exempt, O out of scope. */
  vatCategory: "S" | "Z" | "E" | "O";
}

export interface ZatcaInvoiceData {
  /** Invoice UUID (KSA-1). */
  uuid: string;
  number: string;
  kind: ZatcaInvoiceKind;
  typeCode: ZatcaTypeCode;
  /** `0100000` standard / `0200000` simplified (KSA-2). */
  transactionCode: "0100000" | "0200000";
  issueDate: IsoDate;
  issueTime: string;
  /** Invoice counter value (KSA-16) — strictly increasing per device. */
  icv: number;
  /** Previous invoice hash (KSA-13), base64; the first invoice uses the hash of "0". */
  previousInvoiceHash: string;
  currency: string;
  seller: ZatcaParty;
  buyer: ZatcaParty | null;
  /** For credit/debit notes: the original invoice number and the reason (KSA-10). */
  billingReference: { invoiceNumber: string; reason: string } | null;
  lines: readonly ZatcaLine[];
  totals: { net: string; vat: string; total: string };
  /** Phase 1 QR payload (tags 1–5), base64 TLV. */
  qr: string;
}

/** ZATCA amount format: decimal string with the currency's exponent ("1150.00"). */
export function zatcaAmount(minor: number, exponent = 2): string {
  const neg = minor < 0;
  const s = Math.abs(minor)
    .toString()
    .padStart(exponent + 1, "0");
  const out = exponent === 0 ? s : `${s.slice(0, -exponent)}.${s.slice(-exponent)}`;
  return neg ? `-${out}` : out;
}

/** KSA VAT numbers are 15 digits, starting and ending with 3. */
export const isKsaVatNumber = (v: string | null | undefined): boolean =>
  !!v && /^3\d{13}3$/.test(v);

/** What an entity still needs before it can issue ZATCA invoices; [] = ready. */
export function zatcaReadiness(seller: ZatcaParty): string[] {
  const missing: string[] = [];
  if (!seller.name.trim()) missing.push("Seller legal name");
  if (!isKsaVatNumber(seller.vatNumber))
    missing.push("VAT number (15 digits, starts and ends with 3)");
  if (!seller.crNumber?.trim()) missing.push("Commercial registration (CRN)");
  const a = seller.address;
  if (!a) missing.push("National address");
  else {
    if (!a.street.trim()) missing.push("Street");
    if (!/^\d{4}$/.test(a.buildingNumber)) missing.push("Building number (4 digits)");
    if (!a.district.trim()) missing.push("District");
    if (!a.city.trim()) missing.push("City");
    if (!/^\d{5}$/.test(a.postalCode)) missing.push("Postal code (5 digits)");
  }
  return missing;
}

/** Tag numbers for the ZATCA QR TLV. Phase 2 adds 6–9 (hash, signature, public key, stamp). */
export const ZATCA_QR_TAGS = {
  sellerName: 1,
  vatNumber: 2,
  timestamp: 3,
  total: 4,
  vatTotal: 5,
  invoiceHash: 6,
  signature: 7,
  publicKey: 8,
  certificateSignature: 9,
} as const;

export interface ZatcaQrInput {
  sellerName: string;
  vatNumber: string;
  /** ISO 8601 timestamp of issue. */
  timestamp: Iso;
  /** VAT-inclusive total, ZATCA decimal format. */
  total: string;
  vatTotal: string;
  /** Phase 2 cryptographic stamp, when the service has produced it. */
  invoiceHash?: Uint8Array | string;
  signature?: Uint8Array | string;
  publicKey?: Uint8Array;
  certificateSignature?: Uint8Array;
}

function utf8(s: string): Uint8Array {
  // Manual encoder: TextEncoder isn't guaranteed on every JS runtime we target.
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return Uint8Array.from(out);
}

function utf8Decode(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i]!;
    let cp: number;
    if (b < 0x80) {
      cp = b;
      i += 1;
    } else if (b < 0xe0) {
      cp = ((b & 31) << 6) | (bytes[i + 1]! & 63);
      i += 2;
    } else if (b < 0xf0) {
      cp = ((b & 15) << 12) | ((bytes[i + 1]! & 63) << 6) | (bytes[i + 2]! & 63);
      i += 3;
    } else {
      cp =
        ((b & 7) << 18) |
        ((bytes[i + 1]! & 63) << 12) |
        ((bytes[i + 2]! & 63) << 6) |
        (bytes[i + 3]! & 63);
      i += 4;
    }
    s += String.fromCodePoint(cp);
  }
  return s;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i]!, bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    out += b === undefined ? "=" : B64[(n >> 6) & 63]!;
    out += c === undefined ? "=" : B64[n & 63]!;
  }
  return out;
}

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, "");
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new Error("Invalid base64");
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

function tlv(tag: number, value: Uint8Array): number[] {
  if (value.length > 255) throw new Error(`ZATCA QR tag ${tag} is longer than 255 bytes`);
  return [tag, value.length, ...value];
}

/** Base64 TLV payload for the invoice QR code (ZATCA e-invoicing, tags 1–5, plus 6–9 in Phase 2). */
export function buildZatcaQr(input: ZatcaQrInput): string {
  const T = ZATCA_QR_TAGS;
  const bytes = (v: Uint8Array | string) => (typeof v === "string" ? utf8(v) : v);
  const parts: number[] = [
    ...tlv(T.sellerName, utf8(input.sellerName)),
    ...tlv(T.vatNumber, utf8(input.vatNumber)),
    ...tlv(T.timestamp, utf8(input.timestamp)),
    ...tlv(T.total, utf8(input.total)),
    ...tlv(T.vatTotal, utf8(input.vatTotal)),
  ];
  if (input.invoiceHash) parts.push(...tlv(T.invoiceHash, bytes(input.invoiceHash)));
  if (input.signature) parts.push(...tlv(T.signature, bytes(input.signature)));
  if (input.publicKey) parts.push(...tlv(T.publicKey, input.publicKey));
  if (input.certificateSignature)
    parts.push(...tlv(T.certificateSignature, input.certificateSignature));
  return toBase64(Uint8Array.from(parts));
}

/**
 * Decode a QR payload back to tag → text — for previews and tests. Tags 1–7 are text (6 and 7
 * are base64 strings already); the binary Phase 2 tags 8 (public key) and 9 (certificate
 * signature) come back base64-encoded.
 */
export function parseZatcaQr(b64: string): Map<number, string> {
  const bytes = fromBase64(b64);
  const out = new Map<number, string>();
  for (let i = 0; i < bytes.length;) {
    const tag = bytes[i]!;
    const len = bytes[i + 1]!;
    const value = bytes.slice(i + 2, i + 2 + len);
    out.set(tag, tag >= ZATCA_QR_TAGS.publicKey ? toBase64(value) : utf8Decode(value));
    i += 2 + len;
  }
  return out;
}

/** SHA-256("0") base64 — the previous-invoice hash for a device's first invoice. */
export const ZATCA_FIRST_PIH =
  "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==";

export interface ZatcaBuildInput {
  uuid: string;
  number: string;
  kind: ZatcaInvoiceKind;
  typeCode: ZatcaTypeCode;
  issuedAt: Iso;
  icv: number;
  previousInvoiceHash?: string;
  currency: string;
  seller: ZatcaParty;
  buyer: ZatcaParty | null;
  billingReference?: { invoiceNumber: string; reason: string } | null;
  rateBps: number;
  /** `netMinor` / `taxMinor` as stored on the invoice win over a recomputation (gross entry, document rounding). */
  lines: readonly {
    name: string;
    quantity: number;
    unitMinor: number;
    discountMinor: number;
    netMinor?: number;
    taxMinor?: number;
  }[];
}

/** Assemble the ZATCA data model (line-level VAT, QR tags 1–5) from an invoice. */
export function buildZatcaInvoice(input: ZatcaBuildInput): ZatcaInvoiceData {
  if (input.typeCode !== 388 && !input.billingReference)
    throw new Error("Credit and debit notes must reference the original invoice");
  const calc = computeTax(
    input.lines.map((l) => ({
      quantity: l.quantity,
      unitMinor: l.unitMinor,
      discountMinor: l.discountMinor,
    })),
    input.rateBps,
  );
  const amounts = input.lines.map((l, i) => ({
    net: l.netMinor ?? calc.lines[i]!.netMinor,
    tax: l.taxMinor ?? calc.lines[i]!.taxMinor,
  }));
  const sumOf = (k: "net" | "tax") => amounts.reduce((s, x) => s + x[k], 0);
  const tax = { net: sumOf("net"), tax: sumOf("tax"), total: sumOf("net") + sumOf("tax") };
  const rate = zatcaAmount(input.rateBps, 2);
  const lines: ZatcaLine[] = input.lines.map((l, i) => {
    const due = l.quantity * l.unitMinor - l.discountMinor;
    // The net unit price: the entered one for net entry, scaled by net / due for inclusive entry.
    const unit = due > 0 ? Math.round((l.unitMinor * amounts[i]!.net) / due) : l.unitMinor;
    return {
      id: i + 1,
      name: l.name,
      quantity: l.quantity,
      unitPrice: zatcaAmount(unit),
      netAmount: zatcaAmount(amounts[i]!.net),
      vatRate: rate,
      vatAmount: zatcaAmount(amounts[i]!.tax),
      vatCategory: input.rateBps > 0 ? "S" : "Z",
    };
  });
  const totals = {
    net: zatcaAmount(tax.net),
    vat: zatcaAmount(tax.tax),
    total: zatcaAmount(tax.total),
  };
  const at = new Date(input.issuedAt);
  const timestamp = at.toISOString().replace(/\.\d{3}Z$/, "Z");
  return {
    uuid: input.uuid,
    number: input.number,
    kind: input.kind,
    typeCode: input.typeCode,
    transactionCode: input.kind === "standard" ? "0100000" : "0200000",
    issueDate: timestamp.slice(0, 10),
    issueTime: timestamp.slice(11, 19),
    icv: input.icv,
    previousInvoiceHash: input.previousInvoiceHash ?? ZATCA_FIRST_PIH,
    currency: input.currency,
    seller: input.seller,
    buyer: input.buyer,
    billingReference: input.billingReference ?? null,
    lines,
    totals,
    qr: buildZatcaQr({
      sellerName: input.seller.name,
      vatNumber: input.seller.vatNumber ?? "",
      timestamp,
      total: totals.total,
      vatTotal: totals.vat,
    }),
  };
}

// --- family prices with VAT included (billing day 1, item 9) ---------------------------------------

/**
 * Settings `commerce.prices.vatIncluded`: per business entity, whether families see prices with VAT
 * included. An entity not listed follows its country — UAE and Saudi entities include VAT (a ZATCA
 * issuer's documents keep their own rules; this is what families are SHOWN), others show it on top.
 */
export function vatIncludedFor(
  setting: unknown,
  entityId: string | null,
  country: string | null,
): boolean {
  const map = setting && typeof setting === "object" ? (setting as Record<string, unknown>) : {};
  const own = entityId ? map[entityId] : undefined;
  if (typeof own === "boolean") return own;
  return country === "AE" || country === "SA";
}

/** A price as a family sees it: the headline (VAT included or not) and the VAT part, minor units. */
export interface FamilyPrice {
  vatIncluded: boolean;
  rateBps: number;
  /** What the family is shown as the price: `totalMinor` when VAT is included, else `netMinor`. */
  amountMinor: number;
  netMinor: number;
  vatMinor: number;
  /** What the family pays (net + VAT). */
  totalMinor: number;
  currency: string;
}

/**
 * One catalogue price (`amountMinor` as entered: net, or VAT-inclusive with `entry = gross`) as the
 * family sees it, with the same VAT maths as the invoice (`computeTax`), integer minor units.
 */
export function familyPrice(input: {
  amountMinor: number;
  currency: string;
  rateBps: number;
  entry: "net" | "gross";
  vatIncluded: boolean;
}): FamilyPrice {
  const t = computeTax(
    [{ quantity: 1, unitMinor: input.amountMinor, discountMinor: 0 }],
    input.rateBps,
    { entry: input.entry, rounding: "line" },
    input.currency,
  );
  return {
    vatIncluded: input.vatIncluded,
    rateBps: input.rateBps,
    amountMinor: input.vatIncluded ? t.total : t.net,
    netMinor: t.net,
    vatMinor: t.tax,
    totalMinor: t.total,
    currency: input.currency,
  };
}

/**
 * The price of one held pay-as-you-go session as the invoice will carry it (CN-23, N6-5). The invoice raises one event line at the
 * locked price and prices it with `computeTax(lines, rate, policy, currency)`; this is that same call on the same single line, so the
 * figure staff read in the exceptions queue is the figure the invoice then totals: price entered net or gross (`tax.priceEntry`),
 * the document or line rounding (`tax.rounding`) and the provider step of a 3-decimal currency (KWD, BHD, OMR). The caller reads the
 * branch's rate and policy.
 */
export function heldTotalWithVat(
  priceMinor: number,
  rateBps: number,
  policy: TaxPolicy,
  currency: string,
): number {
  return computeTax(
    [{ quantity: 1, unitMinor: priceMinor, discountMinor: 0 }],
    rateBps,
    policy,
    currency,
  ).total;
}
