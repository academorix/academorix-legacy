import { randomUUID } from "node:crypto";

import type {
  AccreditedServiceProvider,
  AspDocumentStatus,
  AspMessage,
  AspStatusResult,
  AspSubmission,
  AspSubmitResult,
} from "../services/asp.service";
import { isUaeTrn, PINT_AE_CUSTOMIZATION_ID, pintAeHash } from "./pint-ae.function";

/*
 * Offline stand-in for a UAE Accredited Service Provider (ACA-28; never a real provider, no
 * network, no secret). It checks what any ASP checks first (the bytes match the hash, the
 * document is PINT AE, the seller TRN is well formed and is the one on the document), files an
 * accepted document under a fake submission id (a repeat of the same document UUID answers the
 * same id), and walks it received → delivered → reported, one step per status read. Tests can make
 * the next submissions answer an outage (`failNext`).
 */

interface Filed {
  uuid: string;
  status: AspDocumentStatus;
}

const byUuid = new Map<string, string>();
const filed = new Map<string, Filed>();
let failures: { status: number; left: number } | null = null;

const NEXT: Partial<Record<AspDocumentStatus, AspDocumentStatus>> = {
  received: "delivered",
  delivered: "reported",
};

function problems(doc: AspSubmission): AspMessage[] {
  const out: AspMessage[] = [];
  if (pintAeHash(doc.xml) !== doc.sha256)
    out.push({ code: "hash_mismatch", message: "document bytes don't match the hash" });
  if (!doc.xml.includes(`<cbc:CustomizationID>${PINT_AE_CUSTOMIZATION_ID}</cbc:CustomizationID>`))
    out.push({ code: "not_pint_ae", message: "not a PINT AE document" });
  if (!isUaeTrn(doc.sellerTrn))
    out.push({ code: "seller_trn_invalid", message: "seller TRN is not 15 digits" });
  else if (!doc.xml.includes(`<cbc:CompanyID>${doc.sellerTrn}</cbc:CompanyID>`))
    out.push({ code: "seller_trn_mismatch", message: "seller TRN is not on the document" });
  if (!doc.xml.includes(`<cbc:UUID>${doc.documentUuid}</cbc:UUID>`))
    out.push({ code: "uuid_mismatch", message: "document UUID is not on the document" });
  return out;
}

/** The fake ASP, with test hooks. */
export const fakeAsp: AccreditedServiceProvider & {
  /** Tests: answer the next `count` submissions as unavailable with `httpStatus` (e.g. 503). */
  failNext(count: number, httpStatus: number): void;
  /** Tests: forget every filed document and pending failure. */
  reset(): void;
} = {
  name: "fake",
  failNext(count, httpStatus) {
    failures = { status: httpStatus, left: count };
  },
  reset() {
    byUuid.clear();
    filed.clear();
    failures = null;
  },
  async submit(doc): Promise<AspSubmitResult> {
    if (failures && failures.left > 0) {
      failures.left -= 1;
      return { outcome: "unavailable", httpStatus: failures.status };
    }
    const errors = problems(doc);
    if (errors.length) return { outcome: "rejected", errors };
    const known = byUuid.get(doc.documentUuid);
    if (known)
      return { outcome: "accepted", submissionId: known, status: filed.get(known)!.status };
    const submissionId = `fake-asp-${randomUUID()}`;
    byUuid.set(doc.documentUuid, submissionId);
    filed.set(submissionId, { uuid: doc.documentUuid, status: "received" });
    return { outcome: "accepted", submissionId, status: "received" };
  },
  async status(submissionId): Promise<AspStatusResult> {
    const f = filed.get(submissionId);
    if (!f) return { submissionId, status: "unknown", errors: [] };
    f.status = NEXT[f.status] ?? f.status;
    return { submissionId, status: f.status, errors: [] };
  },
};
