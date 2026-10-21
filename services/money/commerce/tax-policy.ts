import { APIError, ErrCode } from "encore.dev/api";
import { settings } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import type { Actor } from "./op";
import { salesPolicyFrom, type SalesPolicy } from "./tax-policy-rules";

/*
 * Reads the tax entry / rounding and cash rounding settings at the issuing branch. Documents
 * already issued are never recomputed; only new ones follow a change.
 */

export async function salesPolicyAt(actor: Actor, scopeId: string): Promise<SalesPolicy> {
  const authData =
    actor.auth ?? authAs({ tenantID: actor.tenantID, name: actor.system ?? "System" });
  const read = async (scope: string) =>
    (await settings.effectiveInternal({ scope }, { authData })).entries;
  try {
    return salesPolicyFrom(await read(`node:${scopeId}`));
  } catch (e) {
    // An archived branch falls back to the academy's value.
    if (e instanceof APIError && e.code === ErrCode.NotFound)
      return salesPolicyFrom(await read("tenant"));
    throw e;
  }
}
