import type { ModuleKey } from "./flags";

// Where the server refuses each module of MODULE_FLAGS while it is off (ACA-2583).
//
// A module the clients hide must be refused by the server too, or a member reaches it with a
// direct call. One row per module key, in flags.ts order; `pnpm academorix check module-gates`
// (packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs) reads this file and the service sources and checks both ways:
// every module has a row, every row names a module, every path of a gated row exists and holds
// exposed endpoints, EVERY exposed endpoint in a `server` row's paths (a new file under a listed
// directory included) calls the gate for that key or is listed in the row's `open`, and every gate
// call in services/ sits in a path its module's row lists. Paths are relative to services/ (a
// directory or one file).
//
//   server         the shared gate (services/platform/service-kit/module-gate.ts): `requireModule("<key>", …)`, or
//                  `requireModuleForAcademy("<key>", …)` on a public endpoint, in the endpoint's
//                  own text (a generated wrapper writes it from `meta.module`). The money gate's
//                  `requireModule("payments" | "expenses", …)` counts too, and so does the
//                  business-type gate's `requireModule("medical" | "medicalRecords" | "frontDesk",
//                  …)` (makeTypeGate: the academy's type plus the modules an operator added to it,
//                  read from tenancy, never config; CTO ruling 2, 28 Nov 2026).
//                    calls  functions that call the gate for the key first (a service's
//                           `paymentsCaller()`): an endpoint that calls one is gated.
//                    open   endpoints of the paths that stay open on purpose: name -> one line
//                           saying why. An endpoint another `server` row gates, whose paths list
//                           the same file, is that module's and needs no entry.
//                    openPaths  files outside `paths` that hold only endpoints of the module kept
//                           open on purpose (each one named in `open`), so that exception is the
//                           check's too: a new endpoint there fails it until it is gated or named.
//   own            a gate of the module's own that predates the shared one: `reads` is the file
//                  that reads the flag (`moduleFlag({ key: "<key>" }`), `calls` the functions an
//                  endpoint in `paths` calls to pass it.
//   none           the module has no endpoint of its own (`reason` says why); its `paths` must
//                  hold no exposed endpoint.
//   on-everywhere  on in every environment by default (`pilot: true`, staging not off) AND
//                  config refuses a tenant and a user override for its flag
//                  (`tenantOverridable: false` in MODULE_FLAGS; no module takes a user override):
//                  nobody can switch it off for one academy, so no client hides it while the
//                  server answers (CTO ruling D2 (b), 28 Nov 2026). There is no third state: the
//                  check refuses an on-everywhere (or none) module whose flag takes an override,
//                  and one that ships off anywhere, so a new module cannot ship with a
//                  client-only gate. services/platform/config/src/modules/flags/__tests__/on-everywhere.test.ts names each
//                  one with its reason and proves config refuses both overrides.

/** Endpoints of a `server` row's paths that stay open on purpose: name -> the one-line reason. */
export type OpenOnPurpose = Readonly<Record<string, string>>;

export type ModuleServerGate =
  | {
      readonly gate: "server";
      readonly paths: readonly string[];
      readonly calls?: readonly string[];
      readonly open?: OpenOnPurpose;
      readonly openPaths?: readonly string[];
    }
  | {
      readonly gate: "own";
      readonly paths: readonly string[];
      readonly reads: string;
      readonly calls: readonly string[];
    }
  | { readonly gate: "none"; readonly paths: readonly string[]; readonly reason: string }
  | { readonly gate: "on-everywhere" };

const everywhere = { gate: "on-everywhere" } as const;

// Open endpoints that sit in files several rows list (each of those rows names them).

/** academorix/development/src/modules/development/actions/api.action.ts: the player card, assessments, gradings and coach notes. */
const developmentCore = {
  playerCard: "The player card: the pilot's athlete profile reads it; no development module's.",
  athleteAssessments: "Assessments feed the player card; no development module's.",
  developmentOverview: "The development home: the pilot's coach dashboard reads it.",
  cardHistoryOf: "The player card's history: the athlete profile reads it.",
  gradings: "Gradings: no development module's (the pilot's belt and level screens).",
  grading: "One grading: no development module's.",
  gradingReadiness: "Grading readiness: no development module's.",
  athleteGradings: "An athlete's gradings: the athlete profile reads them.",
  athleteNotes: "Coach notes on an athlete: no development module's.",
  coachNotes: "A coach's notes: no development module's.",
} as const;

/** pay/finance/src/modules/finance/actions/api.action.ts: what every finance module's screens read. */
const financeShared = {
  financeSettings:
    "Finance settings (expense policy, WPS employer ids): expenses and payroll read them.",
  updateFinanceSettings: "Finance settings: expenses and payroll both edit them.",
  financeSetup:
    "The finance pages' pickers and what the caller may do: every finance screen reads it.",
} as const;

/** pay/commerce/src/modules/commerce/actions/api-admin.action.ts and api-family.ts: invoices, memberships and the catalogue. */
const commerceShared = {
  adminProducts: "The product catalogue: memberships and the front desk sell from it (pilot).",
  upsertProduct: "The product catalogue: memberships and the front desk sell from it (pilot).",
  commerceSettings: "Commerce settings (document prefixes, tax): invoices read them (pilot).",
  updateCommerceSettings: "Commerce settings: invoices read them (pilot).",
  membershipPlans: "Membership plans: the `memberships` module (pilot).",
  upsertPlan: "Membership plans: the `memberships` module (pilot).",
  wallet: "A family's own wallet: it pays invoices.",
  savedPaymentMethods: "A family's saved cards: they pay invoices.",
  addPaymentMethod: "A family's saved cards: they pay invoices.",
  setDefaultPaymentMethod: "A family's saved cards: they pay invoices.",
  setAutopay: "Autopay pays invoices when they fall due.",
  removePaymentMethod: "A family's saved cards: they pay invoices.",
  myInvoices: "A family's invoices: the `invoices` module (pilot).",
  invoice: "One invoice of the family's: the `invoices` module (pilot).",
  paymentQuote: "What an invoice payment will take (wallet, card): paying invoices (pilot).",
  payWithSplit: "Paying an invoice (wallet credit first, then card): invoices (pilot).",
  myMemberships: "A family's memberships: the `memberships` module (pilot).",
  freezeMembership: "A payer freezes a membership: the `memberships` module (pilot).",
} as const;

export const MODULE_SERVER_GATES = {
  // --- academy ----------------------------------------------------------------------
  structure: everywhere,
  regions: everywhere,
  seasons: everywhere,
  sports: everywhere,
  facilities: everywhere,
  // The staff bookings endpoints; the family self-booking is `facilities`, hire series `schedule`.
  bookings: {
    gate: "server",
    paths: ["venue/facilities/src/modules/facilities/actions/endpoints.action.ts"],
    open: {
      facilities: "Spaces: the `facilities` module (the schedule reads them).",
      updateFacility: "Spaces: the `facilities` module.",
      subdivideFacility: "Spaces: the `facilities` module.",
      addFacilityBlock: "Opening hours and blocks: the `facilities` module.",
      removeFacilityBlock: "Opening hours and blocks: the `facilities` module.",
      setFacilitySettings: "Facility settings: the `facilities` module.",
      bookFacility: "The family self-booking: the client's `facilities` module.",
      cancelMyFacilityBooking: "The family self-booking: the client's `facilities` module.",
    },
  },
  // --- people -----------------------------------------------------------------------
  athletes: everywhere,
  families: everywhere,
  staff: everywhere,
  coaches: everywhere,
  // Every exposed person-registry endpoint, after the registry's own enabled check.
  globalIds: { gate: "server", paths: ["id/person-registry"] },
  documents: everywhere,
  // By type: writes that add, edit, replace, verify or reject an identity document (and creating an
  // athlete with one, through documents.ts's requireIdentityModule); every other type is
  // `documents`. Archive, delete and reads stay open (CTO ruling Dev1, 28 Nov: writes only); the
  // reads are the athlete page's (`athletes`), where on-file records read back masked.
  identityDocuments: {
    gate: "server",
    paths: ["academorix/people/src/modules/athletes/actions/documents.action.ts"],
    calls: ["requireIdentityModule"],
    open: {
      archiveDocument: "Archiving an on-file record (read back masked) stays open: `documents`.",
      deleteDocument: "Deleting an on-file record stays open: `documents`.",
    },
  },
  // --- teams ------------------------------------------------------------------------
  teams: everywhere,
  rosters: everywhere,
  trials: {
    gate: "server",
    paths: [
      "academorix/people/src/modules/trials",
      "vision/video-analysis/src/modules/trial_day/actions/trial-day-api.action.ts",
    ],
    calls: ["trialDayCaller"],
  },
  // CRM only: `placements.ts` places an athlete on a team and is not this module; the lead
  // unsubscribe link (crm/lead-unsubscribe.ts) is a privacy right and stays open.
  enrollment: {
    gate: "server",
    paths: [
      "academorix/people/src/modules/crm/actions/leads.action.ts",
      "academorix/people/src/modules/crm/actions/registrations.action.ts",
      "academorix/people/src/modules/crm/actions/search.action.ts",
      "academorix/people/src/modules/crm/actions/waitlist.action.ts",
    ],
  },
  // --- schedule & attendance --------------------------------------------------------
  schedule: everywhere,
  privateSessions: {
    gate: "server",
    paths: ["academorix/scheduling/src/modules/scheduling/actions/private-sessions.action.ts"],
  },
  attendance: everywhere,
  attendanceAnalytics: everywhere,
  // --- development ------------------------------------------------------------------
  // The player card, assessments, the card-suggestion queue (assessments and wearables feed it),
  // gradings and coach notes are none of these four modules and stay open (pilot screens read them).
  goals: {
    gate: "server",
    paths: [
      "academorix/development/src/modules/development/actions/api-goals.action.ts",
      "academorix/development/src/modules/development/actions/api.action.ts",
    ],
    open: {
      ...developmentCore,
      seedGoals: "The open dev seed: local and development only (a 404 elsewhere), no session.",
    },
  },
  performance: {
    gate: "server",
    paths: [
      "academorix/development/src/modules/development/actions/api-tests.action.ts",
      "academorix/development/src/modules/development/actions/api.action.ts",
    ],
    open: {
      ...developmentCore,
      pbSuggestions: "The card-suggestion queue: assessments and wearables feed it.",
      decidePbSuggestion: "The card-suggestion queue: assessments and wearables feed it.",
      wearableSuggestions: "The card-suggestion queue: assessments and wearables feed it.",
    },
  },
  pathways: {
    gate: "server",
    paths: [
      "academorix/development/src/modules/development/actions/api-pathways.action.ts",
      "academorix/development/src/modules/development/actions/api-scouting.action.ts",
      "academorix/development/src/modules/development/actions/api.action.ts",
    ],
    open: developmentCore,
  },
  awards: {
    gate: "server",
    paths: [
      "academorix/development/src/modules/development/actions/api-awards.action.ts",
      "academorix/development/src/modules/development/actions/api.action.ts",
    ],
    open: developmentCore,
  },
  wearables: {
    gate: "server",
    paths: ["academorix/wearables"],
    open: {
      footbarCallback:
        "Footbar's browser callback: the provider redirects to it; it only completes a gated connect.",
      footbarWebhook: "Footbar's webhook: the provider calls it; deliveries queue for the worker.",
    },
  },
  // Curricula included (the console route moved under `studio`).
  studio: {
    gate: "server",
    paths: ["studio/studio", "studio/studio-sync"],
    open: {
      athleteEventMap: "An athlete's event map: the athlete profile reads it.",
      studioLineups: "A team's lineups list: the schedule's matches view reads it.",
    },
  },
  competition: {
    gate: "server",
    paths: ["competitions/competition"],
    calls: ["manageCompetition"],
    open: {
      fixtures: "The fixture list: the schedule, coach dashboard and family card read it.",
      fixture: "One fixture: the schedule, coach dashboard and family card read it.",
      importPastMatches: "The past-matches import: the schedule's migration import.",
      siteResultTeams: "The team website pages: the `teams` module.",
      teamSite: "The team website pages: the `teams` module.",
      saveTeamSite: "The team website pages: the `teams` module.",
    },
  },
  // --- health & safety --------------------------------------------------------------
  // By business type (makeTypeGate, CTO ruling 2): the card, team status, the medical roster and
  // the card prompts are `medical`; profiles, clearances and injury writes `medicalRecords`. Both
  // rows list the whole service, so a new exposed endpoint in a new file there fails the check
  // until it calls one of the two gates (an endpoint the other row gates is that module's).
  medical: { gate: "server", paths: ["care/medical"] },
  medicalRecords: { gate: "server", paths: ["care/medical"] },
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
  // Orders, refunds and returns: the files that hold them (commerce's other files are invoices,
  // memberships, the price book, entitlements, Connect and ZATCA, none of them this module's).
  payments: {
    gate: "server",
    paths: [
      "pay/commerce/src/modules/commerce/actions/api-admin.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-family.action.ts",
      "pay/commerce/src/modules/commerce/actions/desk-card.action.ts",
    ],
    calls: ["paymentsCaller", "deskOrdersCaller"],
    open: commerceShared,
  },
  memberships: everywhere,
  // Expenses, categories, vendors and recurring expenses (the staff file is `staff`, the overview,
  // budget list and ledger export the Reports page's).
  expenses: {
    gate: "server",
    paths: [
      "pay/finance/src/modules/finance/actions/api.action.ts",
      "pay/finance/src/modules/expense_planning/actions/recurring.action.ts",
    ],
    calls: ["expensesCaller"],
    open: financeShared,
  },
  // Pay profiles, the payroll preview and pay runs; the staff file is `staff`.
  payroll: {
    gate: "server",
    paths: ["pay/finance/src/modules/finance/actions/api.action.ts"],
    open: financeShared,
  },
  // The P&L, budget edits, disputes, cases (staff and family), wallets admin, discounts, payment
  // plans, dunning, the ledger summary, finance alerts and returns (after `payments`). Open: the
  // finance overview and the budget list (the console's Reports › Finance › Budgets tab reads
  // them, CTO ruling Dev3), the ledger export (Reports) and the credit forecast (the finance home
  // dashboard), both openPaths files (CTO ruling 4, 28 Nov), and a family's own wallet (it pays
  // invoices, Dev3).
  financeOps: {
    gate: "server",
    paths: [
      "pay/finance/src/modules/finance/actions/api.action.ts",
      "pay/finance/src/modules/expense_planning/actions/budgets.action.ts",
      "pay/commerce/src/modules/commerce/actions/alerts.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-admin.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-family.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-wallets.action.ts",
    ],
    openPaths: [
      "pay/finance/src/modules/reporting/actions/overview.action.ts",
      "pay/finance/src/modules/reporting/actions/journal.action.ts",
      "pay/commerce/src/modules/entitlements/actions/forecast.action.ts",
    ],
    open: {
      ...financeShared,
      ...commerceShared,
      budgets: "The budget list: the Reports page reads it.",
      financeOverview:
        "The P&L figures: the console's Reports › Finance › Budgets tab (reports, on) reads it.",
      exportLedgerJournal:
        "The ledger journal export: the Reports page's export (reports, on); reports.finance or finance.manage and a second factor decide.",
      creditForecast:
        "The credit burn forecast: the finance home dashboard reads it; entitlements.view decides.",
    },
  },
  // --- communication ----------------------------------------------------------------
  announcements: everywhere,
  messages: {
    gate: "own",
    paths: ["academorix/messaging"],
    reads: "academorix/messaging/src/modules/messaging/functions/gate.function.ts",
    calls: ["gatedCaller", "requireMessaging"],
  },
  community: {
    gate: "own",
    paths: ["community/community"],
    reads: "community/community/src/modules/access/services/gate.service.ts",
    calls: ["gatedCaller", "requireCommunity"],
  },
  // The campaign side only: the `site-*` website files are the academy website, not this module.
  // A member's own consent, the unsubscribe and double opt-in links stay open (api-consent.ts and
  // imports.ts gate the staff side); public short links and the website bar read the academy's own
  // answer.
  marketing: {
    gate: "server",
    paths: [
      "academorix/marketing/src/modules/campaigns/actions/api-campaigns.action.ts",
      "academorix/marketing/src/modules/consent/actions/api-consent.action.ts",
      "academorix/marketing/src/modules/campaigns/actions/api-library.action.ts",
      "academorix/marketing/src/modules/campaigns/actions/api-automations.action.ts",
      "academorix/marketing/src/modules/marketing/actions/api-in-app.action.ts",
      "academorix/marketing/src/modules/referrals/actions/api-referrals.action.ts",
      "academorix/marketing/src/modules/consent/actions/imports.action.ts",
      "academorix/marketing/src/modules/short_links/actions/short-links.action.ts",
    ],
    open: {
      myMarketingConsent: "A member's own marketing consent: a privacy right.",
      setMyMarketingConsent: "A member's own marketing consent: a privacy right.",
      unsubscribe: "The unsubscribe link in every marketing email: a privacy right.",
      confirmMarketingConsent: "The double opt-in link: it only records a person's own yes.",
      websiteBar:
        "The public website bar: no bar while the academy has marketing off (moduleOnForAcademy).",
      resolveShortLink: "A public short link: 410 while the academy has marketing off.",
      resolveShortLinkGo: "A public short link: 410 while the academy has marketing off.",
    },
  },
  reports: everywhere,
  // Every exposed front-desk endpoint, by business type (makeTypeGate, CTO ruling 2).
  frontDesk: { gate: "server", paths: ["desk/front-desk"] },
  workforce: {
    gate: "own",
    paths: ["workforce/workforce"],
    reads: "workforce/workforce/src/modules/workforce/functions/authz.function.ts",
    calls: ["assertModuleOn"],
  },
  // Media day's own gate (authz.ts `assertModuleOn`, mediaday_module_off): every endpoint refuses
  // while the module is off for the academy.
  mediaday: {
    gate: "own",
    paths: ["showcase/mediaday"],
    reads: "showcase/mediaday/src/modules/mediaday/functions/authz.function.ts",
    calls: ["assertModuleOn"],
  },
} as const satisfies Record<ModuleKey, ModuleServerGate>;
