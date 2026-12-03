import type { ModuleKey } from "./flags";

// Where the server refuses each module of MODULE_FLAGS while it is off (ACA-2583, ACA-2630).
//
// A module the clients hide must be refused by the server too, or a member reaches it with a
// direct call. One row per module key, in flags.ts order; `pnpm academorix check module-gates`
// (packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs) reads this file and the service sources and checks both ways:
// every module has a row, every row names a module, every path of a gated row exists and holds
// exposed endpoints, EVERY exposed endpoint in a `server` or `own` row's paths (a new file under a
// listed directory included) calls the module's gate or is listed in the row's `open`, and every
// gate call in services/ sits in a path its module's row lists. Paths are relative to services/
// (a directory or one file).
//
// Every module is one of three kinds (CTO ruling D2 (a), 28 Nov 2026, ACA-2630; the interim
// `on-everywhere` kind of ruling D2 (b) is retired):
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
//                    core   one line: why the module must never close. The server gate never
//                           refuses a core module and does not ask config for it (CTO ruling
//                           30 Nov, 22d round 3, services/platform/service-kit/flag-answer.ts). Only for a module
//                           on everywhere by default that no academy or member can switch off
//                           (`tenantOverridable: false`; config refuses those overrides). Any
//                           other module answers config's store, and while config can't be read
//                           its last-known value, then its catalogue default (or a refusal: see
//                           `whenUnknown` and the kill switch below), never an implicit OFF.
//   own            a gate of the module's own that predates the shared one: `reads` is the file
//                  that reads the flag (`moduleFlag({ key: "<key>" }`), `calls` the functions an
//                  endpoint in `paths` calls to pass it (defined in `reads`, or starting with one
//                  that is). Checked per endpoint like a `server` row, with the same `open`.
//
//   whenUnknown    (`server` and `own` rows) what the shared gate answers for an academy whose
//                  state is unknown: config can't answer from its store AND the gate holds no
//                  last-known answer for the academy (CTO ruling 30 Nov, 22d round 4 fix,
//                  services/platform/service-kit/flag-answer.ts). "default" (the default when the row says
//                  nothing): the module's catalogue default for the environment. "closed": the
//                  gate refuses. Set "closed" on the child-contact surfaces (messages and
//                  community, inbound channel replies into threads included). Whatever a row
//                  says, a global kill switch stored OFF, or one the gate can't know, refuses
//                  every module but a core one.
//   none           the module has no endpoint of its own: `reason` says why, `servedBy` names the
//                  gated modules whose endpoints its screens read, and its `paths` (none, or the
//                  files that hold its code) hold no exposed endpoint. Config must refuse a tenant
//                  and a user override for its flag.

/** Endpoints of a row's paths that stay open on purpose: name -> the one-line reason. */
export type OpenOnPurpose = Readonly<Record<string, string>>;

/**
 * What the shared gate answers for an academy whose state is unknown (config can't answer from its
 * store and nothing is remembered for the academy): its catalogue default, or a refusal.
 */
export type WhenUnknown = "default" | "closed";

export type ModuleServerGate =
  | {
      readonly gate: "server";
      readonly paths: readonly string[];
      readonly calls?: readonly string[];
      readonly open?: OpenOnPurpose;
      readonly openPaths?: readonly string[];
      readonly core?: string;
      readonly whenUnknown?: WhenUnknown;
    }
  | {
      readonly gate: "own";
      readonly paths: readonly string[];
      readonly reads: string;
      readonly calls: readonly string[];
      readonly open?: OpenOnPurpose;
      readonly whenUnknown?: WhenUnknown;
    }
  | {
      readonly gate: "none";
      readonly paths: readonly string[];
      readonly reason: string;
      readonly servedBy: readonly ModuleKey[];
    };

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

/** pay/commerce/src/modules/commerce/actions/api-admin.action.ts: the catalogue, which no one module owns. */
const commerceShared = {
  adminProducts: "The product catalogue: memberships and the front desk sell from it (pilot).",
  upsertProduct: "The product catalogue: memberships and the front desk sell from it (pilot).",
} as const;

/** platform/tenancy: what every screen reads before any module. */
const tenancyShared = {
  context: "The session's academy, scope tree and plan: every screen reads it before any module.",
  tenantContext: "The academy's context for the header and switcher: read before any module.",
} as const;

/** academorix/people/src/modules/family_invites/actions/invites.action.ts: the invitee's side, before they belong to the academy. */
const inviteeSide = {
  previewFamilyInvite:
    "The invite link's preview (nobody signed in yet): how a guardian joins the academy.",
  previewFamilyInviteByPath:
    "The invite preview's legacy path form for older app builds (ACA-2952 R1): how a guardian joins.",
  myFamilyInvites:
    "The signed-in account's open invites across academies (none chosen yet): how a guardian joins.",
  acceptFamilyInvite:
    "Accepting an invite is how a guardian joins the academy (no academy chosen).",
  declineFamilyInvite: "Declining an invite: the invitee's own answer (no academy chosen).",
} as const;

/** care/safety/coach.ts: read by every safety screen of a session. */
const coachSafetyShared = {
  safetyAthleteName:
    "A child's name for a safety screen (pickup, incident, concern, emergency): no one module's.",
} as const;

/** care/safety/family.ts: a family's own safety home and its privacy rights. */
const familySafetyShared = {
  familySafety:
    "The family's safety home: each module's part (tracker and codes, incidents to sign, alerts) is filled only while that module is on (gate.moduleOn).",
  consentCenter:
    "A guardian's consent answers: a privacy right, readable whatever is switched off.",
  setConsent: "A guardian's yes or no: a privacy right, recordable whatever is switched off.",
  accessLog:
    "A family's right to see who viewed their child's data, whatever is switched off (accessLog).",
} as const;

/** care/safety/family-consent.ts: the guardian's consent to the academy's processing. */
const familyConsentRights = {
  familyConsentStatus: "A guardian's own consent to processing: a privacy right, always readable.",
  giveFamilyConsent: "A guardian giving consent to processing: never refused by a module switch.",
  withdrawFamilyConsent:
    "Withdrawing consent is a privacy right: never refused by a module switch.",
} as const;

/** platform/notifications/api.ts: a member's own inbox, where every module's alerts land. */
const memberInbox = {
  notifications: "A member's own inbox: every module's alerts land there.",
  notificationCounts: "A member's own unread counts: every module's alerts land there.",
  markNotifications: "A member marks their own inbox read.",
  actOnNotification: "A member acts on their own notification (each action checks its module).",
  notificationPreferences: "A member's own notification preferences: a privacy choice.",
  updateNotificationPreferences: "A member's own notification preferences: a privacy choice.",
  registerPushDevice: "A member's own device registration for every module's alerts.",
  unregisterPushDevice: "A member removes their own device: a privacy choice.",
  unregisterPushDeviceByPath:
    "A member removes their own device from an app build before the body form (ACA-2952 G5): a privacy choice.",
} as const;

/** Why each core module is never closed by the server gate. */
const CORE = {
  structure: "The academy tree: every grant, scope and screen hangs on it.",
  regions: "Regions group branches in the academy tree: structure, not a feature.",
  seasons: "Seasons frame every team, roster and fee: core data.",
  sports: "Sports and their terminology word every screen: core.",
  facilities: "Spaces and opening hours the schedule reads.",
  athletes: "The athlete record every module reads.",
  families: "Guardians: consent, pickup and billing read them.",
  staff: "The staff file: grants, duty and pay hang on it.",
  documents: "Registration and consent paperwork families sign.",
  teams: "Teams: every roster, session and grant uses them.",
  rosters: "Who is on which team: attendance, schedule and billing read it.",
  schedule: "The calendar every role works from.",
  attendance: "Registers: emergency roll calls and safeguarding read them.",
  attendanceAnalytics: "Read-only figures over the registers.",
  incidents: "Incidents and injuries: a duty-of-care record staff must always be able to file.",
  pickup: "Safe pickup: the release check at the gate must always answer.",
  safeguarding: "Safeguarding cases (DSL rota only): a concern must always land in a queue.",
  raiseConcern: "Raising a concern must always work (kept on with `safeguarding`).",
  credentials: "Staff credentials and check-in wristbands: the gate and the board read them.",
  consents: "Consent reports: what the academy may do with each child's data.",
  accessLog: "Who viewed a child's data: a family's right, the staff side of it.",
  emergency: "Emergency alerts and roll call must always answer.",
  invoices: "Issue, record a payment, void and remind: the academy bills from day one.",
  memberships: "The academy sells and renews memberships from day one.",
  announcements: "The academy's own notices and their delivery log.",
  reports: "Read-only reports over modules that gate themselves.",
} as const satisfies Partial<Record<ModuleKey, string>>;

export const MODULE_SERVER_GATES = {
  // --- academy ----------------------------------------------------------------------
  // The academy's organizations, branches, scope levels and custom attributes; tenancy's context
  // reads stay open (every screen reads them first).
  structure: {
    gate: "server",
    paths: [
      "academorix/structure",
      "platform/tenancy/src/modules/tenancy/actions/console.action.ts",
      "platform/tenancy/src/modules/tenancy/actions/api.action.ts",
      "platform/tenancy/src/modules/tenancy/actions/tenant-context.action.ts",
    ],
    open: tenancyShared,
    core: CORE.structure,
  },
  regions: {
    gate: "server",
    paths: ["platform/tenancy/src/modules/tenancy/actions/console.action.ts"],
    core: CORE.regions,
  },
  // Seasons, the rollover, registration windows and age rules.
  seasons: {
    gate: "server",
    paths: [
      "platform/tenancy/src/modules/tenancy/actions/console.action.ts",
      "platform/tenancy/src/modules/tenancy/actions/seasons-rules.action.ts",
    ],
    core: CORE.seasons,
  },
  sports: {
    gate: "server",
    paths: ["platform/tenancy/src/modules/tenancy/actions/console.action.ts"],
    core: CORE.sports,
  },
  // Spaces, opening hours, venues and their map, hire (terms, extras, quotes, series) and the
  // family self-booking; the staff bookings in endpoints.ts are `bookings`. The map's basemap tile
  // proxies stay open (imagery, no academy data).
  facilities: {
    gate: "server",
    paths: ["venue/facilities"],
    open: {
      venueImageryStyle: "The basemap style the venue map loads: imagery, no academy data.",
      venueImageryTile: "Basemap tiles behind the venue map: imagery, no academy data.",
      venueImagerySprite: "Basemap sprites behind the venue map: imagery, no academy data.",
      venueImageryGlyphs: "Basemap glyphs behind the venue map: imagery, no academy data.",
    },
    core: CORE.facilities,
  },
  // The staff bookings endpoints; spaces and the family self-booking are `facilities`.
  bookings: {
    gate: "server",
    paths: ["venue/facilities/src/modules/facilities/actions/endpoints.action.ts"],
  },
  // --- people -----------------------------------------------------------------------
  // The athlete record, quick add, guests, avatars, enrolment fields and the people search. The
  // subject access export (data-export.ts) is a privacy right and is no module's.
  athletes: {
    gate: "server",
    paths: [
      "academorix/people/src/modules/athletes/actions/athletes.action.ts",
      "academorix/people/src/modules/athletes/actions/athlete-avatar.action.ts",
      "academorix/people/src/modules/athletes/actions/quick-add.action.ts",
      "academorix/people/src/modules/athletes/actions/guests.action.ts",
      "academorix/people/src/modules/enrollment/actions/custom-fields.action.ts",
      "academorix/people/src/modules/athletes/actions/search.action.ts",
    ],
    core: CORE.athletes,
  },
  // Guardian links, invites, households and the family view; the invitee's side and a guardian's
  // consent answers stay open.
  families: {
    gate: "server",
    paths: [
      "academorix/people/src/modules/guardians/actions/guardians.action.ts",
      "academorix/people/src/modules/guardians/actions/guardians-import.action.ts",
      "academorix/people/src/modules/family_invites/actions/invites.action.ts",
      "academorix/people/src/modules/guardians/actions/family.action.ts",
      "academorix/people/src/modules/guardians/actions/households.action.ts",
      "academorix/people/src/modules/family_invites/actions/held-invites.action.ts",
    ],
    calls: ["setLinkStatus"],
    open: {
      ...inviteeSide,
      setConsents:
        "A guardian's consent answers on the athlete: a privacy right, recordable whatever is off.",
    },
    core: CORE.families,
  },
  // The staff directory, assignments and transfers, staff photos and the staff file (pay is
  // `payroll`).
  staff: {
    gate: "server",
    paths: [
      "platform/tenancy/src/modules/tenancy/actions/console.action.ts",
      "platform/tenancy/src/modules/staff/actions/staff-assignments.action.ts",
      "platform/tenancy/src/modules/staff/actions/staff-photos.action.ts",
      "platform/tenancy/src/modules/staff/actions/staff-photo-reuse.action.ts",
      "pay/finance/src/modules/staff_file/actions/staff-file.action.ts",
    ],
    core: CORE.staff,
  },
  coaches: {
    gate: "none",
    paths: [],
    reason: "The coaching view of the staff file: its screens read the staff and teams endpoints.",
    servedBy: ["staff", "teams"],
  },
  // Every exposed person-registry endpoint, after the registry's own enabled check.
  globalIds: { gate: "server", paths: ["id/person-registry"] },
  // Registration and consent paperwork: the review queue, templates, signatures and a person's
  // documents (an identity document is `identityDocuments` as well).
  documents: {
    gate: "server",
    paths: ["care/documents", "academorix/people/src/modules/athletes/actions/documents.action.ts"],
    core: CORE.documents,
  },
  // By type: writes that add, edit, replace, verify or reject an identity document (and creating an
  // athlete with one, through documents.ts's requireIdentityModule); every other type is
  // `documents` only. Archive and delete are `documents` (CTO ruling Dev1, 28 Nov: identity writes
  // only); the reads are the athlete page's (`athletes`), where on-file records read back masked.
  identityDocuments: {
    gate: "server",
    paths: ["academorix/people/src/modules/athletes/actions/documents.action.ts"],
    calls: ["requireIdentityModule"],
  },
  // --- teams ------------------------------------------------------------------------
  // Teams, a coach's teams, bulk edits, the import and the season switch. The team website pages
  // are competition's open `teams` reads.
  teams: {
    gate: "server",
    paths: [
      "platform/tenancy/src/modules/tenancy/actions/console.action.ts",
      "platform/tenancy/src/modules/teams/actions/teams-bulk.action.ts",
      "platform/tenancy/src/modules/teams/actions/teams-import.action.ts",
      "platform/tenancy/src/modules/teams/actions/teams-season.action.ts",
    ],
    core: CORE.teams,
  },
  // Who is on which team, placements and transfers.
  rosters: {
    gate: "server",
    paths: [
      "academorix/people/src/modules/enrollment/actions/rosters.action.ts",
      "academorix/people/src/modules/enrollment/actions/placements.action.ts",
    ],
    core: CORE.rosters,
  },
  // The board, slots, invitations, attendance, decisions, conversion and trial-day video; the
  // request guardian's own trial video consent (ACA-2584) stays open while trials is off.
  trials: {
    gate: "server",
    paths: [
      "academorix/people/src/modules/trials",
      "vision/video-analysis/src/modules/trial_day/actions/trial-day-api.action.ts",
    ],
    calls: ["trialDayCaller"],
    open: {
      // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
      myTrialVideoConsents:
        "A guardian's own trial video consents: a privacy right, readable whatever is off.",
      // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
      setMyTrialVideoConsent:
        "A guardian confirms or withdraws trial video consent: never refused by a module switch.",
      // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
      trialVideoPaperFormFileUrl:
        "The guardian's own signed paper form: they can always see what they consented to.",
    },
  },
  // CRM only: `placements.ts` places an athlete on a team and is `rosters`; the lead unsubscribe
  // link (crm/lead-unsubscribe.ts) is a privacy right and stays open.
  enrollment: {
    gate: "server",
    paths: [
      "academorix/people/src/modules/crm/actions/leads.action.ts",
      "academorix/people/src/modules/crm/actions/registrations.action.ts",
      "academorix/people/src/modules/crm/actions/search.action.ts",
      "academorix/people/src/modules/crm/actions/waitlist.action.ts",
      "academorix/people/src/modules/crm/actions/registration-kit.ts",
    ],
  },
  // --- schedule & attendance --------------------------------------------------------
  // Sessions, events, RSVPs, resources, session bookings and waitlists, calendar feeds and the
  // history import; private sessions are `privateSessions`. A calendar app fetches a feed by its
  // secret link (nobody signed in): the feed's own academy answers the gate.
  schedule: {
    gate: "server",
    paths: ["academorix/scheduling"],
    // The two feed rows ask the gate through `admitSchedule` once the token resolves the feed
    // (renderFeedIcs): a refusal or a revoked link answers 410, never the sessions (ACA-3064).
    open: {
      calendarFeedIcsByQuery:
        "A calendar app's feed by its secret link (nobody signed in): token checked, 410 when revoked or schedule is off.",
      calendarFeedIcs:
        "The legacy path form of the calendar feed (dated window): token checked, 410 when revoked or schedule is off.",
    },
    core: CORE.schedule,
  },
  privateSessions: {
    gate: "server",
    paths: ["academorix/scheduling/src/modules/scheduling/actions/private-sessions.action.ts"],
  },
  attendance: {
    gate: "server",
    paths: [
      "academorix/attendance/src/modules/attendance/actions/api.action.ts",
      "academorix/attendance/src/modules/attendance/actions/history-import.action.ts",
    ],
    core: CORE.attendance,
  },
  attendanceAnalytics: {
    gate: "server",
    paths: [
      "academorix/reports/src/modules/digests/actions/endpoints.action.ts",
      "academorix/reports/src/modules/analytics/actions/analytics.action.ts",
    ],
    core: CORE.attendanceAnalytics,
  },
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
      footbarWebhookByQuery:
        "Footbar's webhook in its query-token form: token checked; an academy with wearables off imports nothing (planFanout).",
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
      publicScoreboardLink:
        "The public live scoreboard (no session): it reads the academy's module itself and answers an unavailable link while it is off.",
    },
  },
  // --- health & safety --------------------------------------------------------------
  // By business type (makeTypeGate, CTO ruling 2): the card, team status, the medical roster and
  // the card prompts are `medical`; profiles, clearances and injury writes `medicalRecords`. Both
  // rows list the whole service, so a new exposed endpoint in a new file there fails the check
  // until it calls one of the two gates (an endpoint the other row gates is that module's).
  medical: { gate: "server", paths: ["care/medical"] },
  medicalRecords: { gate: "server", paths: ["care/medical"] },
  // Reporting, the family's sign-off, return to play and the console's incident views.
  incidents: {
    gate: "server",
    paths: [
      "care/safety/src/modules/session_safety/actions/coach.action.ts",
      "care/safety/src/modules/safety_admin/actions/console.action.ts",
      "care/safety/src/modules/family_safety/actions/family.action.ts",
    ],
    open: { ...coachSafetyShared, ...familySafetyShared },
    core: CORE.incidents,
  },
  // The session's release stage, pickup people and codes, the tracker and the safety settings
  // (pickup, autonomy, ratio rules).
  pickup: {
    gate: "server",
    paths: [
      "care/safety/src/modules/session_safety/actions/coach.action.ts",
      "care/safety/src/modules/safety_admin/actions/console.action.ts",
      "care/safety/src/modules/family_safety/actions/family.action.ts",
    ],
    open: { ...coachSafetyShared, ...familySafetyShared },
    core: CORE.pickup,
  },
  // The DSL's case queue; raising a concern is `raiseConcern`. Cases stay DSL-rota only (RLS).
  safeguarding: {
    gate: "server",
    paths: ["care/safety/src/modules/safety_admin/actions/console.action.ts"],
    core: CORE.safeguarding,
  },
  raiseConcern: {
    gate: "server",
    paths: ["care/safety/src/modules/session_safety/actions/coach.action.ts"],
    open: coachSafetyShared,
    core: CORE.raiseConcern,
  },
  // The credential board, and the check-in credentials and gates (wristbands, QR) behind it.
  credentials: {
    gate: "server",
    paths: [
      "care/safety/src/modules/safety_admin/actions/console.action.ts",
      "academorix/attendance/src/modules/attendance/actions/credentials.action.ts",
      // ACA-1372: a staff member's standing (under 18, volunteer), next to their credentials.
      "care/safety/src/modules/safety/actions/staff-standing.ts",
    ],
    calls: ["transition"],
    core: CORE.credentials,
  },
  // The staff consent reports; a guardian's own consent answers stay open (a privacy right).
  consents: {
    gate: "server",
    paths: [
      "care/safety/src/modules/safety_admin/actions/console.action.ts",
      "care/safety/src/modules/family_safety/actions/family-consent.action.ts",
    ],
    open: familyConsentRights,
    core: CORE.consents,
  },
  // The staff access log; the family's own access log stays open (a right).
  accessLog: {
    gate: "server",
    paths: ["care/safety/src/modules/safety_admin/actions/console.action.ts"],
    core: CORE.accessLog,
  },
  // Broadcasts, roll call and a family's acknowledgement.
  emergency: {
    gate: "server",
    paths: [
      "care/safety/src/modules/session_safety/actions/coach.action.ts",
      "care/safety/src/modules/safety_admin/actions/console.action.ts",
      "care/safety/src/modules/family_safety/actions/family.action.ts",
    ],
    open: { ...coachSafetyShared, ...familySafetyShared },
    core: CORE.emergency,
  },
  // --- money ------------------------------------------------------------------------
  // Invoices and credit notes (staff and family), recording and reversing a payment, pay links, a
  // family's wallet and saved cards (they pay invoices), commerce settings, e-invoicing (ZATCA),
  // VAT status, the tax export, opening balances and the credit forecast on the finance home.
  invoices: {
    gate: "server",
    paths: [
      "pay/commerce/src/modules/billing/actions/api-billing.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-family.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-admin.action.ts",
      "pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
      "pay/commerce/src/modules/payment/actions/payment-reversal.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-opening-balances.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-zatca.action.ts",
      "pay/commerce/src/modules/commerce/actions/vat-status.action.ts",
      "pay/commerce/src/modules/tax/actions/tax-export.action.ts",
      "pay/commerce/src/modules/entitlements/actions/forecast.action.ts",
    ],
    open: {
      ...commerceShared,
      payLinkViewByPath:
        "Legacy pay-link row (dated window): never reads the token; answers only 'moved', never an invoice.",
      payLinkIntentByPath:
        "Legacy pay-link row (dated window): never reads the token; answers only 'moved', never a payment intent.",
    },
    core: CORE.invoices,
  },
  // Orders, refunds and returns: the files that hold them (commerce's other files are invoices,
  // memberships, the price book, entitlements, Connect and ZATCA, none of them this module's).
  // The Shop's stock ledger and stocktakes too (ACA-776, CTO ruling 30 Nov 2026): the console
  // shows the Shop under /commerce/orders (this key), so stock is off wherever the Shop is off.
  payments: {
    gate: "server",
    paths: [
      "pay/commerce/src/modules/commerce/actions/api-admin.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-family.action.ts",
      "pay/commerce/src/modules/commerce/actions/desk-card.action.ts",
      "pay/commerce/src/modules/shop/actions/stock.ts",
      "pay/commerce/src/modules/shop/actions/stocktake.ts",
      "pay/commerce/src/modules/commerce/actions/terminal.ts",
      // Use and money by space and the off-peak price suggestions (ACA-1495): facilities' `moneyGate`.
      "venue/facilities/src/modules/venues/functions/space-money.ts",
      // Events and parties packages (ACA-1498): the catalogue, the approval and the pay link (facilities' `moneyGate`).
      // A package quote through createHireQuote / replaceHireQuote checks the same gate in code (requirePackageQuoteGates).
      "venue/facilities/src/modules/venues/functions/hire-packages.ts",
    ],
    // requirePackageGates / requirePackageQuoteGates: facilities' events and parties packages (ACA-1498).
    calls: [
      "paymentsCaller",
      "deskOrdersCaller",
      "requirePackageGates",
      "requirePackageQuoteGates",
    ],
    open: commerceShared,
  },
  // Plans, memberships (staff and payer), entitlements and their exceptions, extras, packs, trials,
  // the price book and booking policies.
  memberships: {
    gate: "server",
    paths: [
      "pay/commerce/src/modules/billing/actions/api-billing.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-family.action.ts",
      "pay/commerce/src/modules/commerce/actions/api-admin.action.ts",
      "pay/commerce/src/modules/commerce/actions/membership-start.action.ts",
      "pay/commerce/src/modules/commerce/actions/recommendations.action.ts",
      "pay/commerce/src/modules/entitlements/actions/adjust.action.ts",
      "pay/commerce/src/modules/entitlements/actions/admin.action.ts",
      "pay/commerce/src/modules/entitlements/actions/exceptions.action.ts",
      "pay/commerce/src/modules/entitlements/actions/extras.action.ts",
      "pay/commerce/src/modules/entitlements/actions/family.action.ts",
      "pay/commerce/src/modules/entitlements/actions/freeze.action.ts",
      "pay/commerce/src/modules/entitlements/actions/offers.action.ts",
      "pay/commerce/src/modules/entitlements/actions/packs.action.ts",
      "pay/commerce/src/modules/entitlements/actions/reports.action.ts",
      "pay/commerce/src/modules/entitlements/actions/trial.action.ts",
      "pay/commerce/src/modules/pricing",
    ],
    open: commerceShared,
    core: CORE.memberships,
  },
  // Expenses, categories, vendors, recurring expenses and mileage claims (the staff file is `staff`,
  // the overview, budget list and ledger export `reports`).
  expenses: {
    gate: "server",
    paths: [
      "pay/finance/src/modules/finance/actions/api.action.ts",
      "pay/finance/src/modules/expense_planning/actions/recurring.action.ts",
      "pay/finance/src/modules/finance/functions/mileage.ts",
    ],
    calls: ["expensesCaller"],
    open: financeShared,
  },
  // Pay profiles, the payroll preview and pay runs; the staff file is `staff`.
  // The payroll service's internal endpoints (workforce/payroll `payroll.action.ts`, called by the
  // finance endpoints above) gate through `requirePayrollModule`, so they are named by `calls`, not
  // by a path (the file exposes no endpoint of its own).
  payroll: {
    gate: "server",
    paths: ["pay/finance/src/modules/finance/actions/api.action.ts"],
    calls: ["requirePayrollModule"],
    open: financeShared,
  },
  // The P&L, budget edits, disputes, cases (staff and family), wallets admin, discounts, payment
  // plans, dunning, the ledger summary, finance alerts and returns (after `payments`). The finance
  // overview, the budget list and the ledger export are `reports` (the console's Reports page
  // reads them, CTO ruling Dev3); the credit forecast and a family's own wallet are `invoices`.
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
    open: { ...financeShared, ...commerceShared },
  },
  // --- communication ----------------------------------------------------------------
  // Announcements, the audience, the delivery log and the notification settings (defaults, copy,
  // email branding, SMS providers, the channel test); a member's own inbox stays open.
  announcements: {
    gate: "server",
    paths: [
      "platform/notifications/src/modules/notifications/actions/api.action.ts",
      "platform/notifications/src/modules/notifications/actions/engagement.action.ts",
      "platform/notifications/src/modules/notifications/actions/copy-api.action.ts",
      "platform/notifications/src/modules/notifications/actions/email-branding.action.ts",
      "platform/notifications/src/modules/notifications/actions/channel-test.action.ts",
      "platform/notifications/src/modules/notifications/actions/sms-api.action.ts",
    ],
    open: memberInbox,
    core: CORE.announcements,
  },
  // Child-contact surfaces: with nothing known for an academy in a config outage, both refuse
  // (inbound WhatsApp replies into threads too), whatever the catalogue default.
  messages: {
    gate: "own",
    paths: ["academorix/messaging"],
    reads: "academorix/messaging/src/modules/messaging/functions/gate.function.ts",
    calls: ["gatedCaller", "requireMessaging", "threadFlag"],
    whenUnknown: "closed",
  },
  community: {
    gate: "own",
    paths: ["community/community"],
    reads: "community/community/src/modules/access/services/gate.service.ts",
    calls: ["gatedCaller", "requireCommunity"],
    whenUnknown: "closed",
    open: {
      communityReadiness:
        "Whether the academy is ready to switch community on (moderation contact, safeguarding lead).",
    },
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
      unsubscribeLink:
        "The unsubscribe page (fragment form): a privacy right, it works whatever is switched off.",
      confirmMarketingConsent: "The double opt-in link: it only records a person's own yes.",
      confirmMarketingConsentPage:
        "The double opt-in page (fragment form): it only records a person's own yes, module on or off.",
      websiteBar:
        "The public website bar: no bar while the academy has marketing off (moduleOnForAcademy).",
      resolveShortLink: "A public short link: 410 while the academy has marketing off.",
      resolveShortLinkGo: "A public short link: 410 while the academy has marketing off.",
    },
  },
  // The report catalogue, runs and exports, saved reports and schedules, the owner snapshot,
  // analytics, engagement and term reviews, and the finance figures the Reports page reads (the
  // P&L overview, the budget list, the ledger export).
  reports: {
    gate: "server",
    paths: [
      "academorix/reports",
      "pay/finance/src/modules/reporting/actions/overview.action.ts",
      "pay/finance/src/modules/reporting/actions/journal.action.ts",
      "pay/finance/src/modules/expense_planning/actions/budgets.action.ts",
    ],
    core: CORE.reports,
    open: {
      savedReportSummary:
        "The layout overview's shared-report count: behind the console.layoutOverview capability flag (closed unless the flag store says on) and settings.tenant.edit; the core reports module is on everywhere, so it has no module gate call.",
    },
  },
  // Every exposed front-desk endpoint, by business type (makeTypeGate, CTO ruling 2).
  frontDesk: { gate: "server", paths: ["desk/front-desk"] },
  workforce: {
    gate: "own",
    paths: ["workforce/workforce"],
    reads: "workforce/workforce/src/modules/workforce/functions/authz.function.ts",
    calls: ["assertModuleOn", "decideLeave"],
  },
  // Media day's own gate (authz.ts `assertModuleOn`, mediaday_module_off): every endpoint refuses
  // while the module is off for the academy.
  mediaday: {
    gate: "own",
    paths: ["showcase/mediaday"],
    reads: "showcase/mediaday/src/modules/mediaday/functions/authz.function.ts",
    calls: ["assertModuleOn"],
  },
  // Showcase own gate (authz.ts assertModuleOn, showcase_module_off): every endpoint refuses while
  // the module is off for the academy (spec 059, ACA-2483).
  showcase: {
    gate: "own",
    paths: ["comms/showcase"],
    reads: "comms/showcase/src/modules/showcase/functions/authz.ts",
    calls: ["assertModuleOn"],
  },
} as const satisfies Record<ModuleKey, ModuleServerGate>;
