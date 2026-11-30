import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { shouldHoldInvites } from "../functions/held-policy.function";

/*
 * V6: family invites are held while the academy is not live (setup mode). Pure rule + the one
 * tenancy read. Kept out of `invites.ts` so that file stays identical to the history-import
 * branch's copy apart from one marked line.
 */

/** True while the academy is not live. Fails closed (held) when tenancy can't be read. */
export async function holdWhileNotLive(tenantId: string): Promise<boolean> {
  try {
    const t = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0];
    return shouldHoldInvites(t);
  } catch (e) {
    warn("go-live state unreadable; family invites held", {
      error: e instanceof Error ? e.message : String(e),
    });
    return true;
  }
}
