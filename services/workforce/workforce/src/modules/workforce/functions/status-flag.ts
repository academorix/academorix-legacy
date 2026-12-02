import { config } from "~encore/clients";

import { coded } from "../../../../../../platform/service-kit/errors";
import type { Caller } from "./authz.function";

/*
 * The `workforce.staffStatus` capability (ACA-1837), apart from the module gate. It sits in its own
 * file because it keeps a short answer cache and fails closed on its own, which the workforce module
 * gate (authz.function.ts, answered by makeModuleGate) must not: own-module-gates.test.ts holds that
 * file to "no cache, no timer, no fallback of its own".
 */

const STATUS_FLAG = "workforce.staffStatus";
/** How long a staff status flag answer is kept (the module gate keeps its own 30 seconds). */
const STATUS_TTL_MS = 30_000;
const statusFlagCache = new Map<string, { on: boolean; at: number }>();

/** Clears the kept answers (tests; `_resetModuleCache` in authz.function.ts calls it). */
export function _resetStatusFlagCache(): void {
  statusFlagCache.clear();
}

/**
 * The `workforce.staffStatus` capability for the caller's own academy and user: off everywhere
 * until an operator turns it on for an academy, so every staff status endpoint refuses with `workforce_status_off`
 * (failed_precondition) while it is off. Read with the request's AuthData, kept 30 seconds; a
 * failed read is "off" (fails closed). Call it right after `assertModuleOn`: both must be on.
 */
export async function assertStatusOn(a: Caller): Promise<void> {
  const key = `${a.tenantID}\u0000${a.userID}`;
  const hit = statusFlagCache.get(key);
  let on: boolean;
  if (hit && Date.now() - hit.at < STATUS_TTL_MS) on = hit.on;
  else {
    try {
      on = (await config.capabilityFlag({ key: STATUS_FLAG }, { authData: a })).on;
    } catch {
      on = false;
    }
    statusFlagCache.set(key, { on, at: Date.now() });
    if (statusFlagCache.size > 5000) {
      const oldest = statusFlagCache.keys().next();
      if (!oldest.done) statusFlagCache.delete(oldest.value);
    }
  }
  if (!on)
    throw coded.failedPrecondition(
      "workforce_status_off",
      "Staff status isn't switched on for this academy",
    );
}
