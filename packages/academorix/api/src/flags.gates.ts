import type { ModuleKey } from "./flags";

// Where the server refuses each module of MODULE_FLAGS while it is off (ACA-2583).
//
// A module the clients hide must be refused by the server too, or a member reaches it with a
// direct call. One row per module key, in flags.ts order; `pnpm modules:gates:check`
// (tools/scripts/module-gates.mjs) reads this file and the service sources and checks both ways:
// every module has a row, every row names a module, every path of a gated row exists, holds
// exposed endpoints and calls the gate for that key, and every gate call in services/ sits in a
// path its module's row lists. Paths are relative to services/ (a directory or one file).
//
//   server         the shared gate (services/lib/module-gate.ts): `requireModule("<key>", …)`, or
//                  `requireModuleForAcademy("<key>", …)` on a public endpoint. The money gate's
//                  `requireModule("payments" | "expenses", …)` counts too.
//   own            a gate of the module's own that predates the shared one: `reads` is the file
//                  that reads the flag (`moduleFlag({ key: "<key>" }`), `calls` the functions an
//                  endpoint in `paths` calls to pass it.
//   none           the module has no endpoint of its own (`reason` says why); its `paths` must
//                  hold no exposed endpoint.
//   on-everywhere  on in every environment by default (`pilot: true`, staging not off): an
//                  operator switching it off for one academy hides its screens only. The check
//                  refuses this for a module that ships off anywhere, so a new module (or one
//                  turned off for the pilot) cannot ship with a client-only gate.

export type ModuleServerGate =
  | { readonly gate: "server"; readonly paths: readonly string[] }
  | {
      readonly gate: "own";
      readonly paths: readonly string[];
      readonly reads: string;
      readonly calls: readonly string[];
    }
  | { readonly gate: "none"; readonly paths: readonly string[]; readonly reason: string }
  | { readonly gate: "on-everywhere" };

const everywhere = { gate: "on-everywhere" } as const;

export const MODULE_SERVER_GATES = {
  // --- academy ----------------------------------------------------------------------
  structure: everywhere,
  regions: everywhere,
  seasons: everywhere,
  sports: everywhere,
  facilities: everywhere,
  // The staff bookings endpoints; the family self-booking is `facilities`, hire series `schedule`.
  bookings: { gate: "server", paths: ["academy/facilities/endpoints.ts"] },
  // --- people -----------------------------------------------------------------------
  athletes: everywhere,
  families: everywhere,
  staff: everywhere,
  coaches: everywhere,
  // Every exposed person-registry endpoint, after the registry's own enabled check.
  globalIds: { gate: "server", paths: ["platform/person-registry"] },
  documents: everywhere,
  // By type: writes that add, edit, replace, verify or reject an identity document (and creating an
  // athlete with one, through documents.ts's requireIdentityModule); every other type is
  // `documents`. Archive, delete and reads stay open (on-file records read back masked).
  identityDocuments: { gate: "server", paths: ["academy/people/documents.ts"] },
  // --- teams ------------------------------------------------------------------------
  teams: everywhere,
  rosters: everywhere,
  trials: {
    gate: "server",
    paths: ["academy/people/trials", "coaching/video-analysis/trial-day-api.ts"],
  },
  // CRM only: `placements.ts` places an athlete on a team and is not this module; the lead
  // unsubscribe link (crm/lead-unsubscribe.ts) is a privacy right and stays open.
  enrollment: {
    gate: "server",
    paths: [
      "academy/people/crm/leads.ts",
      "academy/people/crm/registrations.ts",
      "academy/people/crm/search.ts",
      "academy/people/crm/waitlist.ts",
    ],
  },
  // --- schedule & attendance --------------------------------------------------------
  schedule: everywhere,
  privateSessions: { gate: "server", paths: ["academy/scheduling/private-sessions.ts"] },
  attendance: everywhere,
  attendanceAnalytics: everywhere,
  // --- development ------------------------------------------------------------------
  // The player card, assessments, the card-suggestion queue (assessments and wearables feed it),
  // gradings and coach notes are none of these four modules and stay open (pilot screens read them).
  goals: {
    gate: "server",
    paths: ["coaching/development/api-goals.ts", "coaching/development/api.ts"],
  },
  performance: {
    gate: "server",
    paths: ["coaching/development/api-tests.ts", "coaching/development/api.ts"],
  },
  pathways: {
    gate: "server",
    paths: [
      "coaching/development/api-pathways.ts",
      "coaching/development/api-scouting.ts",
      "coaching/development/api.ts",
    ],
  },
  awards: {
    gate: "server",
    paths: ["coaching/development/api-awards.ts", "coaching/development/api.ts"],
  },
  // Footbar's own callback and webhook stay open (the provider calls them).
  wearables: { gate: "server", paths: ["coaching/wearables"] },
  // Curricula included (the console route moved under `studio`); a team's lineups list (the
  // schedule's matches view) and an athlete's event map (the athlete profile) stay open.
  studio: { gate: "server", paths: ["coaching/studio", "coaching/studio-sync"] },
  // The fixture list and one fixture (schedule, coach dashboard, family card), the team website
  // pages (`teams`) and the past-matches import (the schedule's migration import) stay open.
  competition: { gate: "server", paths: ["academy/competition"] },
  // --- health & safety --------------------------------------------------------------
  medical: everywhere,
  medicalRecords: everywhere,
  incidents: everywhere,
  pickup: everywhere,
  safeguarding: everywhere,
  raiseConcern: everywhere,
  credentials: everywhere,
  consents: everywhere,
  accessLog: everywhere,
  emergency: everywhere,
  // --- money ------------------------------------------------------------------------
  invoices: everywhere,
  payments: { gate: "server", paths: ["money/commerce"] },
  memberships: everywhere,
  expenses: { gate: "server", paths: ["money/finance"] },
  // Pay profiles, the payroll preview and pay runs; the staff file is `staff`.
  payroll: { gate: "server", paths: ["money/finance/api.ts"] },
  // The P&L, budget edits, disputes, cases (staff and family), wallets admin, discounts, payment
  // plans, dunning, the ledger summary, finance alerts and returns (after `payments`). Open: the
  // finance overview, the budget list and the ledger export (Reports reads them), the credit
  // forecast (the finance home dashboard) and a family's own wallet (it pays invoices).
  financeOps: {
    gate: "server",
    paths: [
      "money/finance/api.ts",
      "money/finance/budgets.ts",
      "money/commerce/alerts.ts",
      "money/commerce/api-admin.ts",
      "money/commerce/api-family.ts",
      "money/commerce/api-wallets.ts",
    ],
  },
  // --- communication ----------------------------------------------------------------
  announcements: everywhere,
  messages: {
    gate: "own",
    paths: ["comms/messaging"],
    reads: "comms/messaging/gate.ts",
    calls: ["gatedCaller", "requireMessaging"],
  },
  community: {
    gate: "own",
    paths: ["comms/community"],
    reads: "comms/community/gate.ts",
    calls: ["gatedCaller", "requireCommunity"],
  },
  // The campaign side only: the `site-*` website files are the academy website, not this module.
  // A member's own consent, the unsubscribe and double opt-in links stay open (api-consent.ts and
  // imports.ts gate the staff side); public short links and the website bar read the academy's own
  // answer.
  marketing: {
    gate: "server",
    paths: [
      "comms/marketing/api-campaigns.ts",
      "comms/marketing/api-consent.ts",
      "comms/marketing/api-library.ts",
      "comms/marketing/api-automations.ts",
      "comms/marketing/api-in-app.ts",
      "comms/marketing/api-referrals.ts",
      "comms/marketing/imports.ts",
      "comms/marketing/short-links.ts",
    ],
  },
  reports: everywhere,
  frontDesk: everywhere,
  workforce: {
    gate: "own",
    paths: ["academy/workforce"],
    reads: "academy/workforce/authz.ts",
    calls: ["assertModuleOn"],
  },
} as const satisfies Record<ModuleKey, ModuleServerGate>;
