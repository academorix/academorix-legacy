import { APIError, ErrCode } from "encore.dev/api";
import { settings } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import type { Actor } from "../../commerce/services/op.service";
import { pdfTextFrom, type PdfText } from "../../commerce/functions/pdf-text.function";
import {
  refundCancelPolicyFrom,
  type RefundCancelPolicy,
} from "../../commerce/functions/refund-cancel-rules.function";
import { salesPolicyFrom, type SalesPolicy } from "../functions/tax-policy-rules.function";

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

/** The academy-level policy (no branch): what the Member Config tells every client. */
export async function salesPolicyAtTenant(actor: Actor): Promise<SalesPolicy> {
  const authData =
    actor.auth ?? authAs({ tenantID: actor.tenantID, name: actor.system ?? "System" });
  return salesPolicyFrom(
    (await settings.effectiveInternal({ scope: "tenant" }, { authData })).entries,
  );
}

/** The academy-level payment-method switches (settings `payments.methods`): the Member Config. */
export async function refundCancelPolicyAtTenant(actor: Actor): Promise<RefundCancelPolicy> {
  const authData =
    actor.auth ?? authAs({ tenantID: actor.tenantID, name: actor.system ?? "System" });
  return refundCancelPolicyFrom(
    (await settings.effectiveInternal({ scope: "tenant" }, { authData })).entries,
  );
}

export const pdfTextAt = (actor: Actor, scopeId: string, lang: "en" | "ar"): Promise<PdfText> =>
  atBranch(actor, scopeId, (e) => pdfTextFrom(e, lang));

export const refundCancelPolicyAt = (actor: Actor, scopeId: string): Promise<RefundCancelPolicy> =>
  atBranch(actor, scopeId, refundCancelPolicyFrom);

/**
 * The academy's sales policy with the price entry named by the call, when it names one (a guest hire invoice sends
 * `gross`: the prices are VAT-included, whatever the academy's usual entry). Rounding stays the academy's setting.
 */
export const withEntry = (policy: SalesPolicy, entry?: "gross" | "net"): SalesPolicy =>
  entry ? { ...policy, entry } : policy;
