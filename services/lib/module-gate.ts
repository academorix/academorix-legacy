import { getAuthData } from "~encore/auth";

import type { AuthData } from "./auth-data";
import { can } from "./authz";
import { coded } from "./errors";

/*
 * The money module gate (owner decision D2, ACA-2011; ACA-2235): D2 switched the `payments` module
 * (orders, refunds, returns) and the `expenses` module off for the Oryx pilot; both are on again by
 * default since the owner's "all on now" (28 Nov 2026, FIG-88), and an operator can still switch
 * one off per academy. Every gated endpoint refuses with `failed_precondition` / `money_module_off` while the
 * module is off for the caller's academy, whatever a client shows. The answer is the server's own
 * flag state read with the request's AuthData (catalogue default for the environment, then the
 * operator's global and tenant overrides), kept 30 seconds per tenant and user. When config can't
 * be reached the module is treated as off (fail closed).
 *
 * Same shape as `comms/messaging/gate.ts`, shared because commerce and finance both use it. The
 * caller passes the config client's two reads itself (`makeMoneyGate`): Encore attributes a
 * `~encore/clients` call to the service whose code makes it, so a lib module can't hold one.
 * Only exposed endpoints are gated. Internal ones stay ungated on purpose (privacy rights,
 * retention, jobs, the demo world and the front desk's own calls keep working).
 *
 * In use at the pilot and never gated here: invoices (issue, record a payment, void, remind),
 * pay-as-you-go rates and the price book, memberships, the front desk's day pass and till (they
 * call commerce's internal desk endpoints), and the desk's reading of its orders (below).
 */

const TTL_MS = 30_000;

/** The modules this gate answers for. */
export type MoneyModule = "payments" | "expenses";

export const MODULE_OFF_CODE = "money_module_off";

const OFF_MESSAGE: Record<MoneyModule, string> = {
  payments: "Orders and refunds aren't switched on for this academy",
  expenses: "Expenses aren't switched on for this academy",
};

/** The cache key: one answer per tenant, user and flag. Exported for the gate test. */
export const gateKey = (tenantId: string, userId: string, key: string) =>
  `${tenantId}\u0000${userId}\u0000${key}`;

/** One flag read, as the service's own `config` client answers it. */
export type FlagRead = (
  kind: "module" | "capability",
  key: string,
) => Promise<{ on: boolean; source: "store" | "defaults" }>;

function signedIn(tenantId: string): AuthData | null {
  const a = getAuthData() as AuthData | null;
  return a && a.tenantID === tenantId ? a : null;
}

export function makeMoneyGate(read: FlagRead) {
  const cache = new Map<string, { on: boolean; at: number }>();

  async function ask(key: string, kind: "module" | "capability", flag: string): Promise<boolean> {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
    let on = false;
    try {
      // The store only: the catalogue default served while it was unreadable (`source: "defaults"`)
      // never opens a gated module.
      const r = await read(kind, flag);
      on = r.on && r.source === "store";
    } catch {
      on = false;
    }
    cache.set(key, { on, at: Date.now() });
    if (cache.size > 5000) cache.delete(cache.keys().next().value!);
    return on;
  }

  /** Is the module on for the signed-in caller in `tenantId`? */
  async function moduleOn(module: MoneyModule, tenantId: string): Promise<boolean> {
    const a = signedIn(tenantId);
    if (!a) return false;
    return ask(gateKey(tenantId, a.userID, module), "module", module);
  }

  return {
    moduleOn,

    /** Refuses with `money_module_off` while the module is off. Call it first in the handler. */
    async requireModule(module: MoneyModule, tenantId: string): Promise<void> {
      if (!(await moduleOn(module, tenantId)))
        throw coded.failedPrecondition(MODULE_OFF_CODE, OFF_MESSAGE[module]);
    },

    /**
     * The two order reads the staff app's Desk tab needs to take a payment (list a payer's orders,
     * read one): reachable while `payments` is off for a caller who holds `payments.record_desk`
     * and whose academy has `frontDesk.mobilePayments` on (a day pass is an order). Quoting or
     * creating an order, and every other order, refund and return endpoint, need the module.
     */
    async requirePaymentsOrDesk(tenantId: string): Promise<void> {
      if (await moduleOn("payments", tenantId)) return;
      const a = signedIn(tenantId);
      if (
        a &&
        can(a, "payments.record_desk", null) &&
        (await ask(
          gateKey(tenantId, a.userID, "frontDesk.mobilePayments"),
          "capability",
          "frontDesk.mobilePayments",
        ))
      )
        return;
      throw coded.failedPrecondition(MODULE_OFF_CODE, OFF_MESSAGE.payments);
    },

    /** Tests: drop the cached answers (an operator override changes them). */
    reset: () => cache.clear(),
  };
}
