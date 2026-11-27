/*
 * The certificate of erasure, as data (ACA-854; pure, tested). A factual record and nothing more:
 * the academy name, the stage dates, each service's receipt date and the carve-outs that remain,
 * with how long each stays. No person data (no name, email, user or person id), and no warranty or
 * legal-attestation wording: it states what the system recorded.
 */

export interface CertificateReceipt {
  service: string;
  handledAt: string;
  /** Tables the service kept as statutory carve-outs (names only). */
  retained: string[];
}

export interface CertificateInput {
  academyName: string;
  closingAt: string | null;
  erasingAt: string | null;
  erasedAt: string;
  issuedAt: string;
  financialYears: number;
  safeguardingYears: number;
  auditYears: number;
  receipts: readonly CertificateReceipt[];
}

export interface CertificateLine {
  label: string;
  value: string;
}

export interface CertificateModel {
  title: string;
  academyName: string;
  stages: CertificateLine[];
  receipts: CertificateLine[];
  carveOuts: CertificateLine[];
  footer: string[];
  /** The day the certificate itself is deleted (erased + retention.audit.years). */
  keptUntil: string;
}

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "not recorded");

/** The day the certificate is deleted: `auditYears` after the erasure. */
export function certificateKeptUntil(erasedAt: string | Date, auditYears: number): Date {
  const d = new Date(erasedAt);
  d.setUTCFullYear(d.getUTCFullYear() + auditYears);
  return d;
}

export function certificateModel(input: CertificateInput): CertificateModel {
  const keptUntil = certificateKeptUntil(input.erasedAt, input.auditYears).toISOString();
  const receipts = [...input.receipts].sort((a, b) => a.service.localeCompare(b.service));
  const carveOuts: CertificateLine[] = receipts
    .filter((r) => r.retained.length > 0)
    .map((r) => ({ label: r.service, value: [...r.retained].sort().join(", ") }));
  return {
    title: "Certificate of erasure",
    academyName: input.academyName,
    stages: [
      { label: "Closing started", value: day(input.closingAt) },
      { label: "Erasure started", value: day(input.erasingAt) },
      { label: "Erasure completed", value: day(input.erasedAt) },
    ],
    receipts: receipts.map((r) => ({ label: r.service, value: day(r.handledAt) })),
    carveOuts,
    footer: [
      `Financial records are kept for ${input.financialYears} years after the end of the VAT period they belong to, then deleted.`,
      `Safeguarding records are kept sealed until the child turns 25 or ${input.safeguardingYears} years after the case closed, whichever is later, then deleted.`,
      `The audit log is kept for ${input.auditYears} years, then deleted.`,
      `Issued ${day(input.issuedAt)}. This certificate is kept until ${day(keptUntil)}, then deleted.`,
    ],
    keptUntil,
  };
}
