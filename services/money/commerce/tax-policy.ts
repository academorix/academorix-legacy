import { APIError, ErrCode } from "encore.dev/api";
import { settings } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import type { Actor } from "./op";
import { pdfTextFrom, type PdfText } from "./pdf-text";
import { refundCancelPolicyFrom, type RefundCancelPolicy } from "./refund-cancel-rules";
import { salesPolicyFrom, type SalesPolicy } from "./tax-policy-rules";

/*
 * Reads the Registry policies at the issuing branch: tax entry / rounding and cash rounding,
 * plus refund window, cancellation and payment methods. Documents already issued are never
 * recomputed; only new ones follow a change.
 */

async function atBranch<T>(
  actor: Actor,
  scopeId: string,
  from: (entries: { key: string; value: unknown }[]) => T,
): Promise<T> {
  const authData =
    actor.auth ?? authAs({ tenantID: actor.tenantID, name: actor.system ?? "System" });
  const read = async (scope: string) =>
    (await settings.effectiveInternal({ scope }, { authData })).entries;
  try {
    return from(await read(`node:${scopeId}`));
  } catch (e) {
    // An archived branch falls back to the academy's value.
    if (e instanceof APIError && e.code === ErrCode.NotFound) return from(await read("tenant"));
    throw e;
  }
}

export const salesPolicyAt = (actor: Actor, scopeId: string): Promise<SalesPolicy> =>
  atBranch(actor, scopeId, salesPolicyFrom);

export const pdfTextAt = (actor: Actor, scopeId: string, lang: "en" | "ar"): Promise<PdfText> =>
  atBranch(actor, scopeId, (e) => pdfTextFrom(e, lang));

export const refundCancelPolicyAt = (actor: Actor, scopeId: string): Promise<RefundCancelPolicy> =>
  atBranch(actor, scopeId, refundCancelPolicyFrom);
