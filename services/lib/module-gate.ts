import { getAuthData } from "~encore/auth";

import type { AuthData } from "./auth-data";
import { can } from "./authz";
import { coded } from "./errors";
import { authAs } from "./synthetic-auth";

/*
 * The money pilot gate (owner decision D2, ACA-2011; ACA-2235): for the Oryx pilot the `payments`
 * module (orders, refunds, returns) and the `expenses` module are off, and the server refuses
 * them. Every gated endpoint refuses with `failed_precondition` / `money_module_off` while the
 * module is off for the caller's academy, whatever a client shows. The answer is the server's own
 * flag state read with the request's AuthData (catalogue default for the environment, then the
 * operator's global and tenant overrides), kept 30 seconds per tenant and user. When config can't
 * be reached the module is treated as off (fail closed).
 *
 * Same shape as `comms/messaging/gate.ts`, shared because commerce and finance both use it. The
 * caller passes the config client's two reads itself (`makeMoneyGate`): Encore attributes a
 * `~encore/clients` call to the service whose code makes it, so a lib module can't hold one.
 * Only exposed endpoints are gated. Internal ones stay ungated on purpose (privacy rights,
 * retention, jobs, the demo world and the front desk's own calls keep working), with one exception:
 * the guest invoice creates (V21, ACA-1712, CTO 26 Nov) are internal but ARE an order and an online
 * card payment for an outside hirer, so they refuse while `payments` is off. The signed-in
 * variant asks with the caller's AuthData (`requireModule`); the public hire page has no session,
 * so it asks for the academy's own answer (`requireModuleForAcademy`), read with a fresh synthetic
 * member who holds no override, the way messaging answers for its subscriptions.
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

/**
 * One flag read, as the service's own `config` client answers it: with the request's AuthData, or
 * with the `authData` given (the academy's own answer, for work with no session behind it).
 */
export type FlagRead = (
  kind: "module" | "capability",
  key: string,
  authData?: AuthData,
) => Promise<{ on: boolean; source: "store" | "defaults" }>;

/** The cache key's member part for the academy's own answer: never a user id (`usr_…`). */
const ACADEMY = "academy";

function signedIn(tenantId: string): AuthData | null {
  const a = getAuthData() as AuthData | null;
  return a && a.tenantID === tenantId ? a : null;
}

export function makeMoneyGate(read: FlagRead) {
  const cache = new Map<string, { on: boolean; at: number }>();

  async function ask(
    key: string,
    kind: "module" | "capability",
    flag: string,
    authData?: AuthData,
  ): Promise<boolean> {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
    let on = false;
    try {
      // The store only: the catalogue default served while it was unreadable (`source: "defaults"`)
      // never opens a gated module.
      const r = await read(kind, flag, authData);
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

  /**
   * Is the module on for the academy itself, with no member's override? For work with no session
   * behind it (the public hire page): asked as a fresh synthetic member of `tenantId`, which holds
   * no override, and kept apart from every member's answer.
   */
  async function moduleOnForAcademy(module: MoneyModule, tenantId: string): Promise<boolean> {
    return ask(
      gateKey(tenantId, ACADEMY, module),
      "module",
      module,
      authAs({ tenantID: tenantId, name: "Money gate" }),
    );
  }

  return {
    moduleOn,
    moduleOnForAcademy,

    /** Refuses with `money_module_off` while the module is off. Call it first in the handler. */
    async requireModule(module: MoneyModule, tenantId: string): Promise<void> {
      if (!(await moduleOn(module, tenantId)))
        throw coded.failedPrecondition(MODULE_OFF_CODE, OFF_MESSAGE[module]);
    },

    /**
     * The same refusal from the academy's own answer, for an internal call with no session (the
     * public hire page's guest invoice). `tenantId` is the server's own resolution, never client input.
     */
    async requireModuleForAcademy(module: MoneyModule, tenantId: string): Promise<void> {
      if (!(await moduleOnForAcademy(module, tenantId)))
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
