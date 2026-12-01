import type { Issuer } from "../services/issuer.service";

/*
 * The supplier and payer as at the moment an invoice was issued (money audit D-B2). Stored on
 * `invoices.snapshot`; the PDF and the emails render from it, never from the live entity. No phone
 * or email, no child name: the payer's display name only (it is on the document today).
 */

export interface InvoiceSnapshot {
  version: 1;
  supplier: {
    entityId: string | null;
    legalName: string;
    address: string;
    country: string;
    /** Null when the supplier is not VAT-registered (no number, no VAT row on the document). */
    vatNumber: string | null;
    taxNumberLabel: string;
    crNumber: string | null;
    branch: string | null;
    regimeName: string;
    vatStatus: "registered" | "not_registered" | "invalid";
  } | null;
  payer: { name: string; address: string | null; taxNumber: string | null };
}

export function buildSnapshot(
  issuer: Issuer,
  payerName: string,
  branch: string | null,
  /** A business buyer (a school, ACA-783): its address line and tax number on the document. */
  buyer: { address: string | null; taxNumber: string | null } | null = null,
): InvoiceSnapshot {
  return {
    version: 1,
    supplier: issuer.entity && {
      entityId: issuer.entity.id,
      legalName: issuer.entity.legalName,
      address: issuer.entity.address,
      country: issuer.entity.country,
      vatNumber: issuer.entity.vatNumber?.trim() || null,
      taxNumberLabel: issuer.regime.taxNumberLabel,
      crNumber: issuer.entity.crNumber,
      branch,
      regimeName: issuer.regime.name,
      vatStatus: issuer.vatStatus,
    },
    payer: {
      name: payerName,
      address: buyer?.address ?? null,
      taxNumber: buyer?.taxNumber ?? null,
    },
  };
}
