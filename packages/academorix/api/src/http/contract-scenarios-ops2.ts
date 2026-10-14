import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for the OPS round-2 methods (routes-ops2.ts, routes-assistant.ts). Spread
 * into `SCENARIOS`; recorded by `smoke:http --record`, replayed by `contract.test.ts`. Reads
 * only (writes are covered by the services' encore tests).
 */

export const OPS2_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-ops2",
    persona: "owner",
    async run(api, clock) {
      await api.me();
      const today = new Date(clock.now).toISOString().slice(0, 10);
      return {
        tenantContext: await api.tenantContext(),
        commerceSettings: await api.commerceSettings(),
        invoicingSettings: await api.invoicingSettings(),
        approvals: await api.approvals(),
        ownerSnapshot: await api.ownerSnapshot(),
        attributeSuggestions: await api.attributeSuggestions(),
        adminAssignees: await api.adminAssignees(),
        adminDunning: await api.adminDunning(),
        financeOverview: await api.financeOverview({
          from: `${today.slice(0, 4)}-01-01`,
          to: today,
        }),
        privateSessions: await api.privateSessions(),
        assistantWaitlist: await api.assistantWaitlist(),
        assistantRequests: await api.assistantRequests(),
      };
    },
  },
];
