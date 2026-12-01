import { appMeta } from "encore.dev";

import { fakeAsp } from "../functions/fake-asp.function";

/*
 * The Accredited Service Provider (ASP) port for UAE e-invoicing (ACA-28, flag
 * `commerce.einvoicing.uae`, off everywhere).
 *
 * In the UAE a seller does not send an e-invoice to the Federal Tax Authority itself: it hands the
 * PINT AE document to its ASP, which validates it, delivers it to the buyer's ASP over Peppol and
 * reports the tax data. Which ASP Academorix connects through is a business and contract decision
 * the owner has not made yet, so the only adapter is the offline fake (fake-asp.ts): local, test
 * and every non-production cloud environment get it, production gets none (`aspFor` answers null
 * and the send answers `no_provider`). A real adapter implements `AccreditedServiceProvider`, keeps
 * its credentials in `secret()` read through `readAppSecret()`, and never logs a document body.
 */

/** The adapters that exist. Only the fake until the owner picks an ASP. */
export type AspName = "fake";

/** The ASP's own status words for a submitted document, mapped onto ours. */
export type AspDocumentStatus =
  | "received"
  | "validated"
  | "delivered"
  | "reported"
  | "rejected"
  | "unknown";

/** One message from the ASP's validation (never document content). */
export interface AspMessage {
  code: string;
  message: string;
}

/** What is handed to an ASP: the document, its hash and the ids it is filed under. */
export interface AspSubmission {
  /** The document's UUID (PINT AE `cbc:UUID`); a repeat submission of it is idempotent. */
  documentUuid: string;
  /** The seller's TRN (the ASP account the document is filed under). */
  sellerTrn: string;
  /** Hex SHA-256 of `xml`; the ASP refuses a document whose bytes don't match. */
  sha256: string;
  /** The PINT AE XML. */
  xml: string;
}

/** The ASP's answer to a submission. */
export type AspSubmitResult =
  | { outcome: "accepted"; submissionId: string; status: AspDocumentStatus }
  | { outcome: "rejected"; errors: AspMessage[] }
  | { outcome: "unavailable"; httpStatus: number };

/** The ASP's answer to a status read. */
export interface AspStatusResult {
  submissionId: string;
  status: AspDocumentStatus;
  errors: AspMessage[];
}

/** An Accredited Service Provider adapter. */
export interface AccreditedServiceProvider {
  readonly name: AspName;
  /** Hand one PINT AE document to the ASP. */
  submit(doc: AspSubmission): Promise<AspSubmitResult>;
  /** Read where a submitted document is (delivered to the buyer, reported to the FTA, ...). */
  status(submissionId: string): Promise<AspStatusResult>;
}

/**
 * The ASP for this environment: the offline fake everywhere but production, none in production
 * until the owner chooses a provider and its adapter is built.
 */
export function aspFor(): AccreditedServiceProvider | null {
  return appMeta().environment.type === "production" ? null : fakeAsp;
}
