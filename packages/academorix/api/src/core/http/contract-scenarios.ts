import type { AcademorixClient } from "../client";
import { CARE_SCENARIOS } from "./contract-scenarios-care";
import { INTEGRATION_SCENARIOS } from "./contract-scenarios-integrations";
import { COMPETITION_SCENARIOS } from "./contract-scenarios-competition";
import { DEVELOP_SCENARIOS } from "./contract-scenarios-develop";
import { ENGAGE_SCENARIOS } from "./contract-scenarios-engage";
import { FINANCE_SCENARIOS } from "./contract-scenarios-finance";
import { MONEY_OPS_SCENARIOS } from "./contract-scenarios-money";
import { OPS_SCENARIOS } from "./contract-scenarios-ops";
import { OPS2_SCENARIOS } from "./contract-scenarios-ops2";
import { SEASON_SCENARIOS } from "./contract-scenarios-seasons";
import { TRIALS_SCENARIOS } from "./contract-scenarios-trials";
import { WEARABLES_SCENARIOS } from "./contract-scenarios-wearables";

/*
 * Contract scenarios — the same calls, in the same order, against any `AcademorixClient`.
 *
 *   - `pnpm --filter @academorix/api smoke:http --record` runs them over http against a real
 *     `encore run` (dev seed loaded) and records every wire exchange into `__recorded__/`;
 *   - `contract.test.ts` runs them against the fixture adapter AND against the http adapter
 *     replaying those recordings, and requires the two results to have the same shape
 *     (every field the fixture returns exists over http, with the same kind of value).
 *
 * So a backend change that drops or retypes a field, or a contract change the backend doesn't
 * follow, fails `pnpm test` in this package. Ids are never hard-coded: each scenario takes them
 * from its own earlier reads, so the fixture world and the seeded backend can both answer.
 * Reads only, except `contract-scenarios-money.ts` (a case is opened and worked).
 */

export type Persona = "owner" | "coach" | "family" | "medical" | "desk";

export interface Scenario {
  name: string;
  /** The demo account it signs in as (the dev seed creates the same people). */
  persona: Persona;
  /** Contract method → its result, in call order. */
  run(api: AcademorixClient, clock: { now: number }): Promise<Record<string, unknown>>;
}

export const PERSONA_EMAIL: Record<Persona, string> = {
  owner: "reem@elite.academy",
  coach: "daniel@elite.academy",
  // A guardian who pays (money scenarios): memberships, invoices, wallet, saved cards.
  family: "khalid@elite.academy",
  // Medical staff (restricted `medical` role): profiles, clinical notes, clearances, injuries.
  medical: "noor@elite.academy",
  // Front desk only (spec 054): `me` carries the derived "staff" persona and no membership one.
  desk: "hessa@elite.academy",
};

const DAY = 86_400_000;
const range = (now: number, back: number, ahead: number) => ({
  from: new Date(now - back * DAY).toISOString(),
  to: new Date(now + ahead * DAY).toISOString(),
});

export const SCENARIOS: readonly Scenario[] = [
  {
    // Mobile staff mode (spec 054 D1): a staff-role member's session bootstrap.
    name: "staff-session",
    persona: "desk",
    async run(api) {
      return { me: await api.me(), tenancy: await api.tenancy() };
    },
  },
  {
    name: "owner-session",
    persona: "owner",
    async run(api) {
      const me = await api.me();
      const tenancy = await api.tenancy();
      const settings = await api.scopeSettings("tenant:general");
      return { me, tenancy, scopeSettings: settings };
    },
  },
  {
    name: "owner-athletes",
    persona: "owner",
    async run(api) {
      await api.me();
      const page = await api.adminAthletePage({ limit: 5 });
      const all = await api.adminAthletes({});
      const id = page.items[0]!.athlete.id;
      const detail = await api.adminAthlete(id);
      const timeline = await api.athleteTimeline(id);
      const households = await api.adminHouseholds({ limit: 5 });
      const transfers = await api.adminTransfers();
      const plans = await api.adminPlans();
      return {
        adminAthletePage: page,
        adminAthletes: all,
        adminAthlete: detail,
        athleteTimeline: timeline,
        adminHouseholds: households,
        adminTransfers: transfers,
        adminPlans: plans,
      };
    },
  },
  {
    name: "owner-crm",
    persona: "owner",
    async run(api) {
      await api.me();
      return {
        adminLeads: await api.adminLeads(),
        adminRegistrations: await api.adminRegistrations(),
        adminWaitlist: await api.adminWaitlist(),
        adminOffers: await api.adminOffers(),
        trialSessions: await api.trialSessions(),
      };
    },
  },
  {
    name: "owner-schedule",
    persona: "owner",
    async run(api, clock) {
      await api.me();
      const r = range(clock.now, 7, 14);
      // Session detail and registers are the coach's (`coach-day`); the console reads these.
      return { scheduleBoard: await api.scheduleBoard(r), adminEvents: await api.adminEvents(r) };
    },
  },
  {
    // Finance › Invoices / Memberships / Orders / Refunds / Returns / Discounts / Wallets (BE-1).
    name: "owner-billing",
    persona: "owner",
    async run(api) {
      await api.me();
      const invoices = await api.adminInvoices();
      const memberships = await api.adminMemberships();
      const payer = invoices[0]?.payerUserId ?? memberships.rows[0]?.payer.userId;
      return {
        adminInvoices: invoices,
        adminMemberships: memberships,
        adminOrders: await api.adminOrders(),
        adminProducts: await api.adminProducts(),
        adminRefunds: await api.adminRefunds(),
        adminReturns: await api.adminReturns(),
        adminDiscounts: await api.adminDiscounts(),
        adminLedgerSummary: await api.adminLedgerSummary(),
        adminWallets: await api.adminWallets(),
        adminWalletActivity: await api.adminWalletActivity(),
        adminPayers: await api.adminPayers(),
        connectStatus: await api.connectStatus(),
        ...(payer ? { adminWallet: await api.adminWallet(payer) } : {}),
      };
    },
  },
  {
    // The family app's money: home (membership, payer, balance), invoices, wallet, cards (BE-1).
    name: "family-billing",
    persona: "family",
    async run(api) {
      const me = await api.me();
      const home = await api.family();
      const invoices = await api.invoices();
      // One the caller pays (a co-guardian's invoice is read-only: no payment quote).
      const first = invoices.find((i) => i.payerUserId === me.user.id);
      const orders = await api.myOrders();
      return {
        family: home,
        invoices,
        ...(first
          ? {
              invoice: await api.invoice(first.id),
              paymentQuote: await api.paymentQuote({ invoiceId: first.id }),
            }
          : {}),
        wallet: await api.wallet(),
        savedPaymentMethods: await api.savedPaymentMethods(),
        myOrders: orders,
        ...(orders[0] ? { order: await api.order(orders[0].id) } : {}),
      };
    },
  },
  {
    name: "coach-day",
    persona: "coach",
    async run(api, clock) {
      const me = await api.me();
      const today = await api.coachToday();
      const events = await api.events({ view: "coach", ...range(clock.now, 7, 14) });
      const detail = await api.event(events[0]!.event.id);
      const register = await api.attendance(events[0]!.event.id);
      const athletes = await api.adminAthletes({});
      const athlete = await api.athlete(athletes[0]!.athlete.id);
      return {
        me,
        coachToday: today,
        events,
        event: detail,
        attendance: register,
        adminAthletes: athletes,
        athlete,
      };
    },
  },
  // Operations (BE-2): notifications, safety core, medical status, documents.
  ...OPS_SCENARIOS,
  ...MONEY_OPS_SCENARIOS,
  // Season rules: registration windows, age rules, rollover (writes, re-runnable).
  ...SEASON_SCENARIOS,
  // Competitions, fixtures and load reports.
  ...COMPETITION_SCENARIOS,
  // Teams › Trials: the owner's and a coach's board.
  ...TRIALS_SCENARIOS,
  // Calendar sync + ICS feed, share links.
  ...INTEGRATION_SCENARIOS,
  // Development (tests, pathways, scouting, awards, card extras) and Coach Studio.
  ...DEVELOP_SCENARIOS,
  // Wearables (Footbar): the integration overview, connection status, sessions.
  ...WEARABLES_SCENARIOS,
  // Finance: expenses + payroll reads (setup, expenses, recurring, profiles, preview, runs).
  ...FINANCE_SCENARIOS,
  // Engagement: dashboard analytics, reports, messaging, front desk.
  ...ENGAGE_SCENARIOS,
  // Care: medical card / profile / clinical writes, safeguarding, credentials (routes-care.ts).
  ...CARE_SCENARIOS,
  // OPS round 2: tenant context, settings, approvals, dunning, finance overview, private
  // sessions, assistant (contract-scenarios-ops2.ts).
  ...OPS2_SCENARIOS,
];
