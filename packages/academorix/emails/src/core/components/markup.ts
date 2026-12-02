/**
 * Gmail / Outlook email markup (schema.org JSON-LD, BL 11.12; Gmail highlights, ACA-2874). Every
 * builder here is pure and returns a plain object for the `<script type="application/ld+json">` the
 * frame writes into the HTML head, so none of it ever reaches the plain-text part. Gmail shows the
 * highlight only for a sender registered with Google (SPF, DKIM, DMARC aligned) — an owner step;
 * until then the markup is ignored, which is harmless.
 *
 * Rules every builder keeps:
 *  - No person and no child data. The input types have no field for a name, an email, a phone, a
 *    date of birth or a person's address, so none can reach the markup; the only "who" is the
 *    academy or venue, an organisation. A caller never puts a person's name in a free-text field
 *    (event name, item name) either.
 *  - Money is integer minor units plus an ISO currency, written as a decimal string by the
 *    currency's own exponent through integers (`minorUnitsText`, never a float). The visible text
 *    of the email keeps `formatMoney`.
 *  - Every value is locale-independent (ids, ISO dates, enum words, amounts), so the English and
 *    Arabic renders of one email carry the same markup apart from the EmailMessage description.
 *  - A ViewAction is added only where the button opens the exact page; there is no ConfirmAction
 *    (it needs an HTTP action endpoint, a later issue).
 *  - Best-effort: a builder returns null when its input cannot make valid markup (a missing id, a
 *    fractional amount, a date that is not ISO). The email is sent without the markup then.
 */
import { minorUnitsText } from "@academorix/domain";

export interface EmailAction {
  /** ViewAction opens `url`; ConfirmAction needs an HttpActionHandler endpoint, so not used yet. */
  type: "ViewAction";
  /** Button label, same words as the email's CTA. */
  name: string;
  url: string;
}

export function emailMarkup(description: string, action: EmailAction) {
  return {
    "@context": "http://schema.org",
    "@type": "EmailMessage",
    description,
    potentialAction: { "@type": action.type, name: action.name, url: action.url },
  };
}

/** What `Layout` takes: one JSON-LD object, or several when an email carries more than one. */
export type EmailMarkup = object | readonly object[];

/** The non-null blocks of an email's markup, in order (an email that has none passes nothing). */
export const markupList = (...blocks: readonly (object | null | undefined)[]): readonly object[] =>
  blocks.filter((b): b is object => b !== null && b !== undefined);

const isBlockList = (m: EmailMarkup): m is readonly object[] => Array.isArray(m);

/** The JSON-LD objects of a `markup` value, in order; nothing for null, undefined or an empty list. */
export function markupBlocks(markup: EmailMarkup | null | undefined): readonly object[] {
  if (markup === null || markup === undefined) return [];
  return isBlockList(markup) ? markup : [markup];
}

/** JSON for a `<script>` body: `<` escaped so a name can never close the tag. */
export const jsonLd = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");

const CONTEXT = "http://schema.org";

// ── Small, pure guards ───────────────────────────────────────────────────────────────────────────

const text = (v: string | null | undefined): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s : null;
};

/** An absolute https URL, normalised; anything else is dropped. */
const httpsUrl = (v: string | null | undefined): string | null => {
  const s = text(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/** `2026-10-01` (the first ten characters of an ISO date or date-time), else null. */
const isoDay = (v: string | null | undefined): string | null => {
  const s = text(v);
  return s && /^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(s) ? s.slice(0, 10) : null;
};

/** An ISO 8601 date-time with a time and (for a precise instant) an offset or Z, else null. */
const isoDateTime = (v: string | null | undefined): string | null => {
  const s = text(v);
  return s && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/.test(s)
    ? s
    : null;
};

const isCurrency = (v: string): boolean => /^[A-Z]{3}$/.test(v);

/** Integer minor units → the schema.org price string ("450.00", "12.500" in KWD), or null. */
function price(amountMinor: number, currency: string): string | null {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0 || !isCurrency(currency)) return null;
  return minorUnitsText(amountMinor, currency);
}

function priceSpecification(amountMinor: number, currency: string) {
  const p = price(amountMinor, currency);
  return p === null ? null : { "@type": "PriceSpecification", price: p, priceCurrency: currency };
}

// ── Organisations and places ─────────────────────────────────────────────────────────────────────

/** A postal address of an organisation or a venue (never a person's). Empty parts are dropped. */
export interface PostalAddressInput {
  streetAddress?: string | null;
  addressLocality?: string | null;
  addressRegion?: string | null;
  postalCode?: string | null;
  /** ISO 3166-1 alpha-2 ("AE"). */
  addressCountry?: string | null;
}

/** An organisation: the academy, a venue operator, a carrier. Never a person. */
export interface MarkupOrganization {
  name: string;
  /** The organisation's public website (https only). */
  url?: string | null;
  /** The organisation's public address: free text, or the structured parts. */
  address?: string | PostalAddressInput | null;
}

/** The non-empty parts of an address; free text is one street line. Null when nothing is left. */
function postalParts(
  a: string | PostalAddressInput | null | undefined,
): Record<string, string> | null {
  if (a === null || a === undefined) return null;
  const parts =
    typeof a === "string"
      ? { streetAddress: text(a) }
      : {
          streetAddress: text(a.streetAddress),
          addressLocality: text(a.addressLocality),
          addressRegion: text(a.addressRegion),
          postalCode: text(a.postalCode),
          addressCountry: text(a.addressCountry),
        };
  const filled = Object.entries(parts).filter(
    (e): e is [string, string] => typeof e[1] === "string",
  );
  return filled.length ? Object.fromEntries(filled) : null;
}

function postalAddress(a: string | PostalAddressInput | null | undefined) {
  const parts = postalParts(a);
  return parts ? { "@type": "PostalAddress", ...parts } : null;
}

function organization(o: MarkupOrganization) {
  const name = text(o.name);
  if (!name) return null;
  const url = httpsUrl(o.url);
  const address = postalAddress(o.address);
  return {
    "@type": "Organization",
    name,
    ...(url ? { url } : {}),
    ...(address ? { address } : {}),
  };
}

/**
 * The academy as a schema.org organisation (name, public website and public address from the
 * footer contact it chose to show). Structural, so any `Academy` of the frame fits.
 */
export function providerOf(academy: {
  name: string;
  contact?: { website?: string | null; address?: string | null } | null;
}): MarkupOrganization {
  return {
    name: academy.name,
    url: academy.contact?.website ?? null,
    address: academy.contact?.address ?? null,
  };
}

// ── Invoice (payment emails) ─────────────────────────────────────────────────────────────────────

/**
 * What a payment email hands the markup: the money as integer minor units plus an ISO currency
 * (the visible text stays the pre-formatted string) and the invoice's due date.
 */
export interface InvoiceFacts {
  /** Integer minor units: what is due (a reminder, a failed charge) or what was paid (a receipt). */
  amountMinor: number;
  /** ISO 4217 ("AED"). */
  currency: string;
  /** The invoice's due date, ISO (`2026-10-01`); a date-time is cut to its day. Null when unknown. */
  dueOn?: string | null;
  /** A receipt for a part payment: minor units still owed afterwards. Above 0, the invoice is still due. */
  balanceMinor?: number | null;
}

export type InvoicePaymentStatus = "PaymentDue" | "PaymentComplete";

export interface InvoiceMarkupInput {
  /** The academy. */
  provider: MarkupOrganization;
  /** The invoice's public number ("INV-2026-0142"), never an internal id. */
  invoiceNumber: string;
  status: InvoicePaymentStatus;
  amountMinor: number;
  currency: string;
  /** ISO due date. */
  dueOn?: string | null;
  /** The page the email's own button opens for this invoice (https). */
  url?: string | null;
}

/** schema.org `Invoice` for Gmail's billing highlight; null when the input cannot make one. */
export function invoiceMarkup(i: InvoiceMarkupInput) {
  const provider = organization(i.provider);
  const number = text(i.invoiceNumber);
  const total = priceSpecification(i.amountMinor, i.currency);
  if (!provider || !number || !total) return null;
  const due = isoDay(i.dueOn);
  const url = httpsUrl(i.url);
  return {
    "@context": CONTEXT,
    "@type": "Invoice",
    confirmationNumber: number,
    paymentStatus: i.status,
    provider,
    totalPaymentDue: total,
    ...(due ? { paymentDueDate: due } : {}),
    ...(url ? { url } : {}),
  };
}

/**
 * The Invoice of a payment email from its facts. A reminder or a failed charge is `PaymentDue`
 * for the amount due; a receipt is `PaymentComplete`, unless a balance is left (a part payment),
 * which stays `PaymentDue` for the balance.
 */
export function invoiceMarkupFor(
  academy: Parameters<typeof providerOf>[0],
  invoiceNumber: string,
  facts: InvoiceFacts | null | undefined,
  mode: "due" | "receipt",
  url?: string | null,
) {
  if (!facts) return null;
  const owing =
    typeof facts.balanceMinor === "number" && facts.balanceMinor > 0 ? facts.balanceMinor : null;
  const due = mode === "due" || owing !== null;
  return invoiceMarkup({
    provider: providerOf(academy),
    invoiceNumber,
    status: due ? "PaymentDue" : "PaymentComplete",
    amountMinor: owing ?? facts.amountMinor,
    currency: facts.currency,
    dueOn: facts.dueOn,
    url,
  });
}

// ── EventReservation (booking confirmation) ──────────────────────────────────────────────────────

export type ReservationStatus = "Confirmed" | "Cancelled" | "Hold" | "Pending";

export interface EventReservationInput {
  /** The booking's public reference, never an internal id. */
  reservationNumber: string;
  status: ReservationStatus;
  /** The public event or session name; never a person's name. */
  eventName: string;
  /** ISO 8601 date-time with an offset. */
  startsAt: string;
  endsAt?: string | null;
  /** The venue: an organisation or place, with its public address. */
  venue: { name: string; address?: string | PostalAddressInput | null };
  /** The page the email's own button opens for this booking (https). */
  url?: string | null;
}

/**
 * schema.org `EventReservation`. It carries no `underName`: Google's example names the person the
 * booking is for, and a person's name never goes into markup (ACA-2874).
 */
export function eventReservationMarkup(i: EventReservationInput) {
  const number = text(i.reservationNumber);
  const name = text(i.eventName);
  const venueName = text(i.venue.name);
  const startDate = isoDateTime(i.startsAt);
  if (!number || !name || !venueName || !startDate) return null;
  const endDate = isoDateTime(i.endsAt);
  const address = postalAddress(i.venue.address);
  const url = httpsUrl(i.url);
  return {
    "@context": CONTEXT,
    "@type": "EventReservation",
    reservationNumber: number,
    reservationStatus: `http://schema.org/${i.status}`,
    reservationFor: {
      "@type": "Event",
      name,
      startDate,
      ...(endDate ? { endDate } : {}),
      location: {
        "@type": "Place",
        name: venueName,
        ...(address ? { address } : {}),
      },
    },
    ...(url ? { url } : {}),
  };
}

// ── Order and ParcelDelivery (shop) ──────────────────────────────────────────────────────────────

export type OrderStatus =
  | "OrderProcessing"
  | "OrderPaymentDue"
  | "OrderPickupAvailable"
  | "OrderInTransit"
  | "OrderDelivered"
  | "OrderProblem"
  | "OrderCancelled"
  | "OrderReturned";

export interface OrderItemInput {
  /** The product's catalogue name; never a person's name. */
  name: string;
  /** A whole number of at least 1. */
  quantity: number;
  /** The line's unit price in integer minor units. */
  unitAmountMinor: number;
}

export interface OrderMarkupInput {
  /** The shop's academy. */
  merchant: MarkupOrganization;
  /** The order's public number, never an internal id. */
  orderNumber: string;
  status: OrderStatus;
  /** The order total in integer minor units. */
  totalMinor: number;
  currency: string;
  items: readonly OrderItemInput[];
  /** ISO date or date-time the order was placed. */
  orderedOn?: string | null;
  /** The page the email's own button opens for this order (https). */
  url?: string | null;
}

/** schema.org `Order` for Gmail's order highlight; null when the input cannot make one. */
export function orderMarkup(i: OrderMarkupInput) {
  const merchant = organization(i.merchant);
  const number = text(i.orderNumber);
  const total = price(i.totalMinor, i.currency);
  if (!merchant || !number || total === null || !i.items.length) return null;
  const offers = i.items.map((item) => {
    const name = text(item.name);
    const unit = price(item.unitAmountMinor, i.currency);
    return name && unit !== null && Number.isInteger(item.quantity) && item.quantity >= 1
      ? {
          "@type": "Offer",
          itemOffered: { "@type": "Product", name },
          price: unit,
          priceCurrency: i.currency,
          eligibleQuantity: { "@type": "QuantitativeValue", value: item.quantity },
        }
      : null;
  });
  const acceptedOffer = offers.filter((o) => o !== null);
  if (acceptedOffer.length !== offers.length) return null;
  const orderDate = isoDateTime(i.orderedOn) ?? isoDay(i.orderedOn);
  const url = httpsUrl(i.url);
  return {
    "@context": CONTEXT,
    "@type": "Order",
    merchant,
    orderNumber: number,
    orderStatus: `http://schema.org/${i.status}`,
    priceCurrency: i.currency,
    price: total,
    acceptedOffer,
    ...(orderDate ? { orderDate } : {}),
    ...(url ? { url } : {}),
  };
}

export interface ParcelDeliveryInput {
  /** The shop's academy. */
  merchant: MarkupOrganization;
  /** The order's public number the parcel belongs to. */
  orderNumber: string;
  /** The carrier, an organisation. */
  carrier?: string | null;
  /** The carrier's tracking reference. */
  trackingNumber?: string | null;
  /** The carrier's tracking page (https). */
  trackingUrl?: string | null;
  /** ISO 8601 date-time with an offset. */
  expectedArrivalUntil?: string | null;
  /** Catalogue names of what is in the parcel; never a person's name. */
  items?: readonly string[];
  /**
   * Where it is delivered, only when that is an organisation (the academy or venue where it is
   * collected): a person's address never goes into markup, so a home delivery carries none.
   */
  collectionPoint?: { name: string; address?: string | PostalAddressInput | null } | null;
}

/** schema.org `ParcelDelivery` for Gmail's shipping highlight; null without an order and a tracking reference. */
export function parcelDeliveryMarkup(i: ParcelDeliveryInput) {
  const merchant = organization(i.merchant);
  const orderNumber = text(i.orderNumber);
  const trackingNumber = text(i.trackingNumber);
  const trackingUrl = httpsUrl(i.trackingUrl);
  if (!merchant || !orderNumber || (!trackingNumber && !trackingUrl)) return null;
  const carrier = i.carrier ? organization({ name: i.carrier }) : null;
  const expected = isoDateTime(i.expectedArrivalUntil);
  const shipped = (i.items ?? [])
    .map((n) => text(n))
    .filter((n): n is string => n !== null)
    .map((name) => ({ "@type": "Product", name }));
  const pointName = text(i.collectionPoint?.name);
  const pointAddress = postalParts(i.collectionPoint?.address);
  return {
    "@context": CONTEXT,
    "@type": "ParcelDelivery",
    partOfOrder: { "@type": "Order", orderNumber, merchant },
    ...(carrier ? { carrier } : {}),
    ...(trackingNumber ? { trackingNumber } : {}),
    ...(trackingUrl ? { trackingUrl } : {}),
    ...(expected ? { expectedArrivalUntil: expected } : {}),
    ...(shipped.length ? { itemShipped: shipped } : {}),
    ...(pointName
      ? {
          deliveryAddress: {
            "@type": "PostalAddress",
            name: pointName,
            ...pointAddress,
          },
        }
      : {}),
  };
}
