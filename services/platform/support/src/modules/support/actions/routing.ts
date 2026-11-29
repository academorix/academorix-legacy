import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { appGate, sourcesFromHoldings, type AppGateAnswer } from "../../../../../../lib/app-gate";
import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";

/*
 * Premium support routing (ACA-949). The entitlement is the `premium_support` add-on of the
 * catalogue (ADD_ONS in @academorix/domain: included on a plan, or running for the academy by a
 * purchase, an order form, a trial or an operator's grant). This read only answers whether the
 * caller's academy holds it, through the same app gate every add-on uses (lib/app-gate.ts), so the
 * support centre can show that the academy's requests go to the premium queue. It sets no price
 * and changes no plan: pricing is the owner's. The academy is the session's, never client input.
 *
 *   GET /support/routing   { premium, via }   any member of the academy (the support centre)
 */

export const PREMIUM_SUPPORT = "premium_support" as const;

export interface SupportRoutingWire {
  /** The academy holds premium support: its requests go to the premium queue. */
  premium: boolean;
  /** How it holds it (`plan`, `purchased`, `trial`, `operator_grant`, `provisioned`); null without. */
  via: string | null;
}

/**
 * Pure: the routing the support centre shows for an app-gate answer. An academy provisioned by
 * sales without a plan record is admitted to every app by the gate, but that says nothing about
 * its support: only a plan that includes it or a running add-on routes it to the premium queue.
 */
export function routingOf(answer: AppGateAnswer): SupportRoutingWire {
  return answer.ok && answer.via !== "provisioned"
    ? { premium: true, via: answer.via }
    : { premium: false, via: null };
}

export const supportRouting = api(
  { expose: true, auth: true, method: "GET", path: "/support/routing" },
  async (): Promise<SupportRoutingWire> =>
    guard(async () => {
      const a = tenantCaller();
      const answer = await appGate(
        PREMIUM_SUPPORT,
        () => tenancy.academyPlan(),
        sourcesFromHoldings(() => tenancy.academyAddOnsInternal({ tenantId: a.tenantID })),
      );
      return routingOf(answer);
    }),
);
