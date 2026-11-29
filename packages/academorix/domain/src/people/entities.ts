import type { Id } from "../core/ids";

/*
 * The commercial account above tenants, and the legal entities that invoice
 * (borrowed from Shopify's Organization model).
 *
 *   Account         the customer of Academorix: owns one or more academies (tenants) and
 *                   the business entities they bill through.
 *   BusinessEntity  a legal person that issues invoices (a company or an individual), with
 *                   its tax registration. Scopes (organizations / branches) are assigned an
 *                   entity; a scope without one inherits its parent's.
 *
 * Ids are prefixed like every public id: `Id<"account">` (`acc_…`) and `Id<"entity">`
 * (`ent_…`), registered in `ids.ts`.
 */

export type AccountId = Id<"account">;
export type BusinessEntityId = Id<"entity">;

export interface Account {
  id: AccountId;
  name: string;
  /** Academies (tenants) under this account. */
  tenantIds: readonly Id<"tenant">[];
}

export type BusinessEntityType = "company" | "individual";
export type BusinessEntityStatus = "active" | "archived";
export type BusinessEntityVerification = "unverified" | "pending" | "verified" | "rejected";

/** A file held by platform/files (purpose `entity_document`, owned by the entity). */
export interface BusinessEntityDocument {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
}

export interface BusinessEntity {
  id: BusinessEntityId;
  accountId: AccountId;
  legalName: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  type: BusinessEntityType;
  /** VAT registration number (TRN in the UAE, VAT number in KSA). */
  vatNumber: string | null;
  /** unconfirmed (default) | not_registered | registered: only `registered` charges VAT. */
  vatStatus?: "unconfirmed" | "not_registered" | "registered";
  /** `registered`: VAT applies to invoices issued on or after this day (YYYY-MM-DD); null = always. */
  vatEffectiveFrom?: string | null;
  /** Commercial registration / trade licence number (companies). */
  crNumber: string | null;
  address: string;
  bankName?: string | null;
  bankAccountName?: string | null;
  /** Masked server-side; the full IBAN is write-only. */
  ibanMasked?: string | null;
  /** Uploaded legal documents (trade licence, VAT certificate …): metadata, never bytes or a URL. */
  documents?: readonly BusinessEntityDocument[];
  verificationStatus?: BusinessEntityVerification;
  status: BusinessEntityStatus;
  /** Scopes (organizations / branches) that invoice through this entity. */
  assignedScopeIds: readonly Id<"scope">[];
}

/** Countries where invoicing requires a VAT number on the entity. */
const VAT_REQUIRED = new Set(["AE", "SA", "BH", "OM"]);

/** Tax details an invoice would need but the entity lacks, or [] when complete. */
export function missingTaxDetails(
  e: Pick<BusinessEntity, "country" | "type" | "vatNumber" | "crNumber">,
): string[] {
  const missing: string[] = [];
  if (VAT_REQUIRED.has(e.country) && !e.vatNumber?.trim()) missing.push("VAT number");
  if (e.type === "company" && !e.crNumber?.trim()) missing.push("Commercial registration");
  return missing;
}

/**
 * What still stops an entity being sent for verification (KYB): its missing tax details plus
 * "IBAN" when no bank account is on file. Mirrors `PUT /account/entities/:id/verification`,
 * which answers `failed_precondition` with the same list; the console only uses it to explain
 * why the action is unavailable.
 */
export function verificationBlockers(
  e: Pick<
    BusinessEntity,
    "country" | "type" | "vatNumber" | "crNumber" | "ibanMasked" | "documents"
  >,
): string[] {
  const missing = missingTaxDetails(e);
  if (!e.ibanMasked) missing.push("IBAN");
  if (!e.documents?.length) missing.push("Legal document");
  return missing;
}

/** Whether "Request verification" applies: not yet submitted (or rejected) and nothing missing. */
export function canRequestVerification(
  e: Pick<
    BusinessEntity,
    | "country"
    | "type"
    | "vatNumber"
    | "crNumber"
    | "ibanMasked"
    | "documents"
    | "verificationStatus"
    | "status"
  >,
): boolean {
  const st = e.verificationStatus ?? "unverified";
  return (
    e.status === "active" &&
    (st === "unverified" || st === "rejected") &&
    verificationBlockers(e).length === 0
  );
}

/** Show only the last 4 characters of a tax / registration number. */
export function maskTaxNumber(n: string | null | undefined): string {
  if (!n) return "—";
  const s = n.replace(/\s+/g, "");
  return s.length <= 4 ? s : `${"•".repeat(Math.min(8, s.length - 4))}${s.slice(-4)}`;
}

/**
 * The entity a scope invoices through: its own assignment, else the nearest ancestor's
 * (`ancestors` ordered nearest first). `inherited` names where it came from.
 */
export function invoicingEntityFor(
  scopeId: Id<"scope">,
  ancestors: readonly Id<"scope">[],
  entities: readonly BusinessEntity[],
): { entity: BusinessEntity; inheritedFrom: Id<"scope"> | null } | null {
  const active = entities.filter((e) => e.status === "active");
  for (const [i, s] of [scopeId, ...ancestors].entries()) {
    const e = active.find((x) => x.assignedScopeIds.includes(s));
    if (e) return { entity: e, inheritedFrom: i === 0 ? null : s };
  }
  return null;
}
