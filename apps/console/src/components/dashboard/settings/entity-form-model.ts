import type { BusinessEntityType } from "@academorix/domain";

/*
 * The business entity drawers' form values → API payloads (Settings → Invoicing → entities).
 * Pure, so the write-only IBAN rule is testable without rendering the drawer.
 */

export interface EntityValues {
  [k: string]: unknown;
  legalName: string;
  country: string;
  type: string;
  vatNumber: string;
  crNumber: string;
  address: string;
  /** Create only: with a VAT number, the day VAT applies from (YYYY-MM-DD; default today). */
  vatEffectiveFrom?: string;
}

/**
 * The edit drawer adds the bank account (the IBAN is write-only: blank keeps the saved one) and
 * the legal documents — the uploads the drop zone holds, saved ones included.
 */
export interface EntityEditValues extends EntityValues {
  bankName: string;
  bankAccountName: string;
  iban: string;
  documents: readonly { id: string }[];
}

const withoutVatNumber = <T extends { vatNumber: unknown }>({ vatNumber: _vat, ...rest }: T) =>
  rest;

/** The legal fields, trimmed; a sole trader carries no commercial registration. */
export const toVars = (v: EntityValues) => ({
  legalName: v.legalName.trim(),
  country: v.country,
  type: v.type as BusinessEntityType,
  vatNumber: v.vatNumber.trim() || null,
  crNumber: v.type === "company" ? v.crNumber.trim() || null : null,
  address: v.address.trim(),
});

/**
 * The edit drawer's patch: the legal fields, the bank names (blank clears), the IBAN only
 * when one was typed — the saved IBAN is never read back, so blank means "keep it" — and the
 * whole document list (the server attaches the new uploads and keeps the order). Never the VAT
 * number: it belongs to the VAT answer (`PUT …/vat-status`), and the drawer's starting value may be
 * older than that answer — sending it would register or unregister the entity silently.
 */
export const toEditPatch = (v: EntityEditValues) => ({
  ...withoutVatNumber(toVars(v)),
  bankName: v.bankName.trim() || null,
  bankAccountName: v.bankAccountName.trim() || null,
  ...(v.iban.trim() ? { iban: v.iban.trim() } : {}),
  documentIds: v.documents.map((d) => d.id),
});
