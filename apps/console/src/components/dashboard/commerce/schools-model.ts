import type { SchoolAddress, SchoolPurchaseOrder } from "@academorix/api";

/*
 * Finance › Schools (ACA-783): the form rules the screens need before they ask the server. Pure
 * functions; every amount, share and limit shown comes from the server (the split quote, what a
 * purchase order drew), never worked out here.
 */

export const SCHOOL_CURRENCIES = ["AED", "SAR", "BHD", "OMR", "KWD", "QAR"] as const;

/** The address as the account form holds it: one text value per part. */
export interface AddressFields {
  street: string;
  buildingNumber: string;
  district: string;
  city: string;
  postalCode: string;
  country: string;
  additionalNumber: string;
}

const PARTS = ["street", "buildingNumber", "district", "city", "postalCode", "country"] as const;

export type AddressRead =
  | { kind: "none" }
  | { kind: "complete"; address: SchoolAddress }
  | { kind: "partial" }
  | { kind: "badCountry" };

/** Every part filled (an address), none filled (no address), or something in between (an error). */
export function readAddress(f: AddressFields): AddressRead {
  const filled = PARTS.filter((k) => f[k].trim() !== "");
  if (!filled.length && !f.additionalNumber.trim()) return { kind: "none" };
  if (filled.length !== PARTS.length) return { kind: "partial" };
  const country = f.country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return { kind: "badCountry" };
  const extra = f.additionalNumber.trim();
  return {
    kind: "complete",
    address: {
      street: f.street.trim(),
      buildingNumber: f.buildingNumber.trim(),
      district: f.district.trim(),
      city: f.city.trim(),
      postalCode: f.postalCode.trim(),
      country,
      ...(extra ? { additionalNumber: extra } : {}),
    },
  };
}

/** The form's address parts from a stored address (empty strings for none). */
export function addressFields(a: SchoolAddress | null): AddressFields {
  return {
    street: a?.street ?? "",
    buildingNumber: a?.buildingNumber ?? "",
    district: a?.district ?? "",
    city: a?.city ?? "",
    postalCode: a?.postalCode ?? "",
    country: a?.country ?? "",
    additionalNumber: a?.additionalNumber ?? "",
  };
}

/** One line for the record: "street building, district, city postal code, country". */
export function addressText(a: SchoolAddress): string {
  const extra = a.additionalNumber ? ` (${a.additionalNumber})` : "";
  return `${a.street} ${a.buildingNumber}${extra}, ${a.district}, ${a.city} ${a.postalCode}, ${a.country}`;
}

/** Whether a share row applies on `day` (inclusive dates; an open end never ends). */
export function shareCurrent(row: { validFrom: string; validTo: string | null }, day: string) {
  return row.validFrom <= day && (row.validTo === null || day <= row.validTo);
}

/** The purchase orders an invoice issued on `day` may draw down: open and inside their dates. */
export function usablePurchaseOrders(
  orders: readonly SchoolPurchaseOrder[],
  day: string,
): SchoolPurchaseOrder[] {
  return orders.filter((p) => p.status === "open" && shareCurrent(p, day));
}

/** An invoice line as the form holds it before it is sent. */
export interface LineDraft {
  key: string;
  description: string;
  quantity: number | null;
  unitMinor: number | null;
}

export type LineProblem = "description" | "quantity" | "price";

/** What is wrong with each line (by key), and whether there is at least one line. */
export function lineProblems(lines: readonly LineDraft[]): {
  empty: boolean;
  byKey: Record<string, LineProblem>;
} {
  const byKey: Record<string, LineProblem> = {};
  for (const l of lines) {
    const description = l.description.trim();
    if (!description || description.length > 200) byKey[l.key] = "description";
    else if (
      l.quantity === null ||
      !Number.isSafeInteger(l.quantity) ||
      l.quantity < 1 ||
      l.quantity > 1000
    )
      byKey[l.key] = "quantity";
    else if (l.unitMinor === null || !Number.isSafeInteger(l.unitMinor) || l.unitMinor <= 0)
      byKey[l.key] = "price";
  }
  return { empty: lines.length === 0, byKey };
}

/** The lines as the API takes them (call only once `lineProblems` found none). */
export function linesForApi(
  lines: readonly LineDraft[],
): { description: string; quantity: number; unitMinor: number }[] {
  return lines.map((l) => ({
    description: l.description.trim(),
    quantity: l.quantity ?? 1,
    unitMinor: l.unitMinor ?? 0,
  }));
}
