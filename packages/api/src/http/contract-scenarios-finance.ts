import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for finance (expenses + payroll). Spread into `SCENARIOS`
 * (contract-scenarios.ts); recorded by `smoke:http --record`, replayed by `contract.test.ts`.
 * Reads only; ids from earlier reads. The dev seed adds categories, a vendor, a bill, a monthly
 * rent template, a coach's pay profile and this month's draft run (tenancy/dev-seed-world.ts).
 * Bank details come back masked — the export (the only full-value read) is a write, not here.
 */

export const FINANCE_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-finance",
    persona: "owner",
    async run(api, clock) {
      await api.me();
      const month = new Date(clock.now).toISOString().slice(0, 7);
      const financeSetup = await api.financeSetup();
      const adminExpenses = await api.adminExpenses({});
      const recurringExpenses = await api.recurringExpenses();
      const payProfiles = await api.payProfiles();
      const payrollPreview = await api.payrollPreview({ month });
      const payRuns = await api.payRuns();
      const first = payRuns[0];
      return {
        financeSetup,
        adminExpenses,
        recurringExpenses,
        payProfiles,
        payrollPreview,
        payRuns,
        ...(first ? { payRun: await api.payRun(first.id) } : {}),
      };
    },
  },
];
