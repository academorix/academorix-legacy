import type { AuthData } from "#lib/auth-data";
import { config } from "~encore/clients";

import {
  buildPintAe,
  type PintAeInvoice,
  type PintAeIssue,
  type PintAeTotals,
} from "../functions/pint-ae.function";
import {
  aspFor,
  type AccreditedServiceProvider,
  type AspDocumentStatus,
  type AspMessage,
} from "./asp.service";

/*
 * UAE e-invoicing send (ACA-28): write the PINT AE document and hand it to the ASP, behind the
 * flag `commerce.einvoicing.uae` (off everywhere, production included; a Platform Operator turns it
 * on for one academy once the owner has the UAE TRN registered and an ASP account). The flag is
 * read first and fails closed: while it is off, or the config service can't be read, nothing is
 * written or sent. No endpoint, table or cron yet: the send / status cron, the stored submission
 * and the console status column follow the provider ADR (Linear ACA-28's owner step).
 */

const UAE_EINVOICING_FLAG = "commerce.einvoicing.uae";

/** What one send did. */
export type UaeSendOutcome =
  | { outcome: "off" }
  | { outcome: "invalid"; issues: PintAeIssue[] }
  | { outcome: "no_provider" }
  | {
      outcome: "submitted";
      submissionId: string;
      status: AspDocumentStatus;
      sha256: string;
      totals: PintAeTotals;
    }
  | { outcome: "rejected"; sha256: string; errors: AspMessage[] }
  | { outcome: "unavailable"; sha256: string; httpStatus: number };

/** Options for `sendUaeEInvoice`. */
export interface UaeSendOptions {
  /** The caller whose academy's flag is read (omit inside a request: the session's academy). */
  authData?: AuthData;
  /** The ASP to use; defaults to `aspFor()` (the fake outside production, none in production). */
  provider?: AccreditedServiceProvider | null;
}

/** True when UAE e-invoicing is on for the academy; false when off or unreadable (fails closed). */
export async function uaeEInvoicingOn(authData?: AuthData): Promise<boolean> {
  return config
    .capabilityFlag({ key: UAE_EINVOICING_FLAG }, authData ? { authData } : undefined)
    .then(
      (r) => r.on === true,
      () => false,
    );
}

/** Check, write and submit one PINT AE document to the academy's ASP. */
export async function sendUaeEInvoice(
  invoice: PintAeInvoice,
  opts: UaeSendOptions = {},
): Promise<UaeSendOutcome> {
  if (!(await uaeEInvoicingOn(opts.authData))) return { outcome: "off" };
  const built = buildPintAe(invoice);
  if (!built.ok) return { outcome: "invalid", issues: built.issues };
  const provider = opts.provider === undefined ? aspFor() : opts.provider;
  if (!provider) return { outcome: "no_provider" };
  const { xml, sha256, totals } = built.document;
  const r = await provider.submit({
    documentUuid: invoice.uuid,
    sellerTrn: invoice.seller.trn ?? "",
    sha256,
    xml,
  });
  switch (r.outcome) {
    case "accepted":
      return {
        outcome: "submitted",
        submissionId: r.submissionId,
        status: r.status,
        sha256,
        totals,
      };
    case "rejected":
      return { outcome: "rejected", sha256, errors: r.errors };
    case "unavailable":
      return { outcome: "unavailable", sha256, httpStatus: r.httpStatus };
  }
}
