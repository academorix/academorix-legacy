/*
 * In-product help — the coded registry. Content lives in the i18n catalogs
 * (packages/figentra/i18n/assets/lang/{en,ar,ru}.json); this file only says which keys a page has and
 * where its Related links go, so the drawer can render them in order.
 *
 *   help.page.<pageId>.title
 *   help.page.<pageId>.overview.<n>            paragraphs, n = 1…overview
 *   help.page.<pageId>.howTo.<stepId>          numbered steps, in `howTo` order
 *   help.page.<pageId>.faq.<faqId>.q | .a      accordion items, in `faq` order
 *   help.related.<relatedId>.label | .desc     shared Related links
 *   help.field.<flowId>.<field>                FieldHelp popovers (1–3 sentences)
 *
 * Pure data (no React, no imports with side effects): scripts/__tests__/help-content.test.mjs checks
 * every key below exists in all three catalogs.
 */

/** A nav item id (nav.ts) with a help page — see PAGES below. */
export type PageHelpId = string;

export type PageHelpTab = "overview" | "howTo" | "faq" | "related";

export const PAGE_HELP_TABS: readonly PageHelpTab[] = ["overview", "howTo", "faq", "related"];

/** Where "Learn more" (or a page's help button) opens the drawer. */
export interface PageHelpTarget {
  page: PageHelpId;
  tab?: PageHelpTab;
  /** A How-to step id or FAQ id inside `tab` — scrolled to (and expanded, for FAQ). */
  item?: string;
}

export type RelatedId = string;

/**
 * Every top-level page that has a help drawer: nav id → [route, related page ids]. The
 * route also resolves the drawer for the page you are on (`helpIdForPath`) and is the
 * target of the Related links. Content: `help.page.<id>.*` (title, 2 overview paragraphs,
 * 3 steps s1–s3, 2 questions f1–f2) and `help.related.<id>.label|desc`.
 */
const PAGES: Readonly<Record<string, readonly [string, readonly string[]]>> = {
  overview: ["/", ["reports", "registrations", "invoices"]],
  structure: ["/academy/organizations", ["regions", "seasons", "teams", "structureSettings"]],
  regions: ["/academy/regions", ["structure", "structureSettings", "seasons"]],
  seasons: ["/academy/seasons", ["structure", "teams", "registrations", "sportsSettings"]],
  sports: ["/settings/sports", ["teams", "seasons", "structure"]],
  facilities: ["/academy/facilities", ["bookings", "calendar", "structure"]],
  athletes: ["/people/athletes", ["families", "registrations", "teams"]],
  families: ["/people/guardians", ["athletes", "invoices", "consents"]],
  staff: ["/people/staff", ["coaches", "background-checks", "payroll"]],
  coaches: ["/people/coaches", ["staff", "teams", "background-checks"]],
  "staff-transfers": ["/people/staff-transfers", ["staff", "coaches", "teams"]],
  "global-ids": ["/people/global-id", ["athletes", "families", "consents"]],
  documents: ["/people/documents", ["athletes", "consents", "registrations"]],
  teams: ["/teams", ["rosters", "trials", "seasons"]],
  rosters: ["/teams/rosters", ["teams", "athletes", "registrations"]],
  trials: ["/teams/trials", ["teams", "athletes", "offers"]],
  registrations: ["/enrollment/registrations", ["waitlist", "offers", "invoices"]],
  waitlist: ["/enrollment/waitlist", ["registrations", "offers", "teams"]],
  offers: ["/enrollment/offers", ["waitlist", "registrations", "leads"]],
  leads: ["/enrollment/leads", ["registrations", "trials", "marketing-campaigns"]],
  calendar: ["/schedule/calendar", ["matches", "bookings", "registers"]],
  training: ["/schedule/training", ["calendar", "matches", "registers"]],
  matches: ["/schedule/matches", ["calendar", "fixtures", "teams"]],
  "private-sessions": ["/schedule/private-sessions", ["calendar", "coaches", "invoices"]],
  bookings: ["/schedule/facility-bookings", ["facilities", "calendar", "visitors"]],
  registers: ["/attendance/registers", ["calendar", "attendance-analytics", "athletes"]],
  "check-in": ["/attendance/check-in", ["registers", "reception", "safety-settings"]],
  "attendance-analytics": ["/attendance/analytics", ["registers", "reports", "teams"]],
  studio: ["/studio", ["drills", "teams", "calendar"]],
  "development-overview": ["/development/overview", ["progress", "assessments", "goals"]],
  performance: ["/development/performance", ["goals", "pathways", "athletes"]],
  "team-load": ["/development/team-load", ["footbar-suggestions", "performance", "medical"]],
  "footbar-suggestions": ["/development/suggestions", ["team-load", "performance", "goals"]],
  pathways: ["/development/pathways", ["goals", "performance", "awards"]],
  goals: ["/development/goals", ["performance", "pathways", "athletes"]],
  progress: ["/development/progress", ["assessments", "goals", "performance"]],
  assessments: ["/development/assessments", ["progress", "performance", "pathways"]],
  drills: ["/studio/drills", ["studio", "goals", "calendar"]],
  awards: ["/development/awards", ["pathways", "goals", "documents"]],
  medical: ["/health/medical", ["injuries", "consents", "access-log"]],
  injuries: ["/health/incidents", ["medical", "incidents", "emergency"]],
  incidents: ["/health/safeguarding", ["safety-settings", "background-checks", "access-log"]],
  "background-checks": ["/health/credentials", ["staff", "coaches", "incidents"]],
  consents: ["/health/consents", ["athletes", "access-log", "documents"]],
  "access-log": ["/health/access-log", ["consents", "medical", "incidents"]],
  emergency: ["/health/emergency", ["injuries", "families", "announcements"]],
  "safety-settings": ["/health/pickup", ["incidents", "background-checks", "emergency"]],
  competitions: ["/competition/competitions", ["fixtures", "standings", "matches"]],
  fixtures: ["/competition/fixtures", ["competitions", "standings", "matches"]],
  standings: ["/competition/standings", ["competitions", "fixtures", "teams"]],
  "competition-history": ["/competition/history", ["competitions", "standings", "fixtures"]],
  invoices: ["/finance/invoices", ["orders", "payment-plans", "commerce-refunds"]],
  payments: ["/finance/payments", ["invoices", "commerce-refunds", "payment-plans"]],
  payouts: ["/finance/payouts", ["payments", "invoices", "commerce-refunds"]],
  memberships: ["/finance/memberships", ["plans", "invoices", "athletes"]],
  plans: ["/finance/memberships/plans", ["memberships", "discounts", "invoices"]],
  expenses: ["/finance/expenses", ["payroll", "finance-overview", "reports"]],
  payroll: ["/finance/payroll", ["staff", "expenses", "finance-overview"]],
  "finance-overview": ["/finance/overview", ["invoices", "expenses", "reports"]],
  orders: ["/commerce/orders", ["commerce-refunds", "returns", "wallets"]],
  shop: ["/commerce/orders/shop", ["orders", "returns", "commerce-refunds"]],
  "commerce-refunds": ["/commerce/refunds", ["orders", "disputes", "invoices"]],
  returns: ["/commerce/returns", ["orders", "commerce-refunds", "cases"]],
  disputes: ["/commerce/disputes", ["commerce-refunds", "cases", "orders"]],
  cases: ["/commerce/cases", ["disputes", "returns", "commerce-refunds"]],
  wallets: ["/commerce/wallets", ["orders", "invoices", "discounts"]],
  discounts: ["/commerce/discounts", ["plans", "orders", "invoices"]],
  "payment-plans": ["/commerce/payment-plans", ["invoices", "orders", "wallets"]],
  schools: ["/finance/schools", ["invoices", "payment-plans", "memberships"]],
  reception: ["/front-desk", ["visitors", "approvals", "bookings"]],
  visitors: ["/front-desk/visitors", ["reception", "approvals", "access-log"]],
  approvals: ["/front-desk/approvals", ["reception", "visitors", "registrations"]],
  announcements: ["/communication/announcements", ["messages", "templates", "delivery-log"]],
  messages: ["/communication/messages", ["announcements", "incidents", "templates"]],
  community: ["/communication/community", ["messages", "announcements", "incidents"]],
  "media-library": ["/communication/media", ["community", "goals", "staff"]],
  // Showcase (spec 059): the studio and its render queue.
  showcase: ["/marketing/showcase", ["showcase-renders", "media-library", "community"]],
  "showcase-renders": ["/marketing/showcase/renders", ["showcase", "media-library", "community"]],
  templates: [
    "/settings/notifications",
    ["notification-templates", "delivery-log", "announcements"],
  ],
  "notification-templates": [
    "/communication/notifications/templates",
    ["templates", "delivery-log", "marketing-templates"],
  ],
  "delivery-log": [
    "/communication/notifications/log",
    ["templates", "announcements", "marketing-campaigns"],
  ],
  "marketing-campaigns": [
    "/marketing/campaigns",
    ["marketing-audiences", "marketing-templates", "marketing-reports"],
  ],
  "marketing-audiences": ["/marketing/audiences", ["marketing-campaigns", "consents", "leads"]],
  "marketing-templates": [
    "/marketing/templates",
    ["marketing-campaigns", "templates", "marketing-settings"],
  ],
  "marketing-reports": [
    "/marketing/reports",
    ["marketing-campaigns", "marketing-audiences", "reports"],
  ],
  "marketing-settings": ["/marketing/settings", ["marketing-campaigns", "consents", "templates"]],
  "marketing-referrals": [
    "/marketing/referrals",
    ["marketing-campaigns", "marketing-audiences", "marketing-settings"],
  ],
  "marketing-automations": [
    "/marketing/automations",
    ["marketing-audiences", "marketing-templates", "marketing-campaigns"],
  ],
  "marketing-overview": [
    "/marketing",
    ["marketing-campaigns", "marketing-audiences", "marketing-reports"],
  ],
  "marketing-consent": [
    "/marketing/consent",
    ["marketing-audiences", "consents", "marketing-settings"],
  ],
  "studio-season": ["/studio/season", ["studio", "teams", "calendar"]],
  "marketing-short-links": [
    "/marketing/short-links",
    ["marketing-campaigns", "marketing-reports", "marketing-settings"],
  ],
  "marketing-in-app": [
    "/marketing/in-app",
    ["marketing-campaigns", "marketing-audiences", "marketing-settings"],
  ],
  reports: ["/reports", ["finance-overview", "attendance-analytics", "marketing-reports"]],
  "onboarding-funnel": ["/reports/onboarding", ["reports", "staff", "settings"]],
  // Row 2.34 pages (help-content.test: every live top-level page has a help page).
  "facility-hires": ["/schedule/facility-hires", ["facilities", "bookings", "calendar"]],
  curricula: ["/studio/curricula", ["drills", "development-overview", "teams"]],
  gradings: ["/development/gradings", ["progress", "awards", "teams"]],
  ladders: ["/competition/ladders", ["competitions", "fixtures", "standings"]],
  // #828 session-funding pages (help-content.test: every live top-level page has a help page).
  pricing: ["/finance/pricing", ["booking-policies", "memberships", "entitlements"]],
  "booking-policies": ["/finance/booking-policies", ["pricing", "entitlements", "exceptions"]],
  entitlements: ["/finance/entitlements", ["exceptions", "memberships", "pricing"]],
  exceptions: ["/finance/exceptions", ["entitlements", "booking-policies", "invoices"]],
  settings: ["/settings", ["structure", "sports", "plans"]],
  // Venue in 3D (help-content.test: every live top-level page has a help page).
  venue: ["/venue", ["calendar", "facilities", "bookings"]],
  "venue-bench": ["/academy/facilities/venue-bench", ["facilities", "venue", "bookings"]],
  // Workforce (ACA-1364, help-content.test: every live top-level page has a help page).
  "workforce-overview": ["/workforce", ["workforce-rota", "payroll", "staff"]],
  "workforce-rota": [
    "/workforce/rota",
    ["workforce-overview", "workforce-open-shifts", "workforce-shift-templates", "staff"],
  ],
  // Duty rota planning (ACA-2485): open shifts and shift templates.
  "workforce-open-shifts": [
    "/workforce/open-shifts",
    ["workforce-rota", "workforce-shift-templates", "staff"],
  ],
  "workforce-shift-templates": [
    "/workforce/shift-templates",
    ["workforce-rota", "workforce-open-shifts", "facilities"],
  ],
  "workforce-tasks": [
    "/workforce/tasks",
    ["workforce-checklists", "workforce-templates", "workforce-rota"],
  ],
  "workforce-checklists": [
    "/workforce/checklists",
    ["workforce-templates", "workforce-tasks", "facilities"],
  ],
  "workforce-templates": [
    "/workforce/templates",
    ["workforce-tasks", "workforce-checklists", "workforce-rota"],
  ],
  vision: ["/vision", ["venue", "consents", "fixtures"]],
};

/** Console routes the Related tab links to (page routes plus two settings pages). */
export const RELATED_ROUTES: Readonly<Record<RelatedId, string>> = {
  ...Object.fromEntries(Object.entries(PAGES).map(([id, [path]]) => [id, path])),
  structureSettings: "/settings/structure",
  sportsSettings: "/settings/sports",
};

/** The page whose help drawer belongs to `pathname` (an exact top-level route), if any. */
export function helpIdForPath(pathname: string): PageHelpId | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return Object.keys(PAGES).find((id) => PAGES[id]![0] === path);
}

export interface PageHelpSpec {
  /** Number of overview paragraphs. */
  overview: number;
  howTo: readonly string[];
  faq: readonly string[];
  related: readonly RelatedId[];
}

const CUSTOM_HELP: Readonly<Record<string, PageHelpSpec>> = {
  seasons: {
    overview: 3,
    howTo: ["create", "windows", "rules", "review", "activate"],
    faq: ["oneActive", "cutoff", "noWindows", "capacity", "undo"],
    related: ["structure", "teams", "registrations", "sportsSettings"],
  },
  regions: {
    overview: 3,
    howTo: ["turnOn", "create", "moveIn", "moveOut", "archive"],
    faq: ["whatMoves", "billing", "access", "archiveBlocked", "turnOff"],
    related: ["structure", "structureSettings", "seasons"],
  },
  structure: {
    overview: 3,
    howTo: ["add", "region", "sports", "open", "map"],
    faq: ["orgVsBranch", "regionsTwo", "editRegion", "rename", "map"],
    related: ["regions", "seasons", "teams", "structureSettings"],
  },
};

export const PAGE_HELP: Readonly<Record<PageHelpId, PageHelpSpec>> = Object.fromEntries(
  Object.entries(PAGES).map(([id, [, related]]) => [
    id,
    CUSTOM_HELP[id] ?? { overview: 2, howTo: ["s1", "s2", "s3"], faq: ["f1", "f2"], related },
  ]),
);

/** A FieldHelp reference on a field (or a flow step): `help.field.<flow>.<field>`. */
export interface FieldHelpRef {
  flow: string;
  field: string;
  /** "Learn more" opens the page drawer here. */
  learnMore?: PageHelpTarget;
}

/** Declares a field's help — `help: fieldHelp("newSeason", "ageCutoff", { page: "seasons", … })`. */
export function fieldHelp(flow: string, field: string, learnMore?: PageHelpTarget): FieldHelpRef {
  return learnMore ? { flow, field, learnMore } : { flow, field };
}

// --- keys --------------------------------------------------------------------------------

export const pageTitleKey = (id: PageHelpId) => `help.page.${id}.title`;
export const overviewKey = (id: PageHelpId, n: number) => `help.page.${id}.overview.${n}`;
export const howToKey = (id: PageHelpId, step: string) => `help.page.${id}.howTo.${step}`;
export const faqKey = (id: PageHelpId, faq: string, part: "q" | "a") =>
  `help.page.${id}.faq.${faq}.${part}`;
export const relatedKey = (id: RelatedId, part: "label" | "desc") => `help.related.${id}.${part}`;
export const fieldHelpKey = (ref: Pick<FieldHelpRef, "flow" | "field">) =>
  `help.field.${ref.flow}.${ref.field}`;

/** Field help the console declares (kept here so the content test covers it). */
export const FIELD_HELP_KEYS: readonly Pick<FieldHelpRef, "flow" | "field">[] = [
  { flow: "newSeason", field: "organization" },
  { flow: "newSeason", field: "name" },
  { flow: "newSeason", field: "startsOn" },
  { flow: "newSeason", field: "endsOn" },
  { flow: "newSeason", field: "ageCutoff" },
  { flow: "newSeason", field: "windows" },
  { flow: "newSeason", field: "ageRules" },
  { flow: "guardianLink", field: "relationship" },
  { flow: "guardianLink", field: "isPrimary" },
  { flow: "guardianLink", field: "canPickUp" },
  { flow: "guardianLink", field: "custodyNote" },
  { flow: "guardianLink", field: "channels" },
  { flow: "guardianLink", field: "consentPhoto" },
  { flow: "guardianLink", field: "consentMedical" },
  { flow: "guardianLink", field: "consentTransport" },
  { flow: "documentRecord", field: "type" },
  { flow: "documentRecord", field: "label" },
  { flow: "documentRecord", field: "number" },
  { flow: "documentRecord", field: "issuedOn" },
  { flow: "documentRecord", field: "expiresOn" },
  { flow: "newRegion", field: "name" },
  { flow: "newRegion", field: "parentId" },
  { flow: "registerAthlete", field: "dateOfBirth" },
  { flow: "registerAthlete", field: "medicalNotes" },
  { flow: "registerAthlete", field: "branch" },
  { flow: "registerAthlete", field: "team" },
  { flow: "registerAthlete", field: "membershipPlan" },
  { flow: "registerAthlete", field: "payer" },
  { flow: "newSession", field: "kind" },
  { flow: "newSession", field: "resources" },
  { flow: "newSession", field: "coaches" },
  { flow: "newSession", field: "repeat" },
  { flow: "newSession", field: "skipBreaks" },
  { flow: "newSession", field: "rsvpRequired" },
  { flow: "newSession", field: "opensDaysBefore" },
  { flow: "newSession", field: "closesHoursBefore" },
  { flow: "newTeam", field: "level" },
  { flow: "newTeam", field: "season" },
  { flow: "newTeam", field: "headCoach" },
  { flow: "inviteStaff", field: "role" },
  { flow: "inviteStaff", field: "teams" },
  { flow: "newGoal", field: "commitment" },
  { flow: "newGoal", field: "target" },
  { flow: "newGoal", field: "metric" },
  { flow: "newGoal", field: "dueDate" },
  { flow: "refund", field: "amount" },
  { flow: "refund", field: "destination" },
  { flow: "refund", field: "reason" },
  { flow: "newExpense", field: "total" },
  { flow: "newExpense", field: "vatRate" },
  { flow: "recurringExpense", field: "cadence" },
  { flow: "recurringExpense", field: "endsOn" },
  { flow: "expenseCategory", field: "vatReclaimable" },
  { flow: "payProfile", field: "salary" },
  { flow: "payProfile", field: "perSession" },
  { flow: "payProfile", field: "assistantPct" },
  { flow: "payProfile", field: "commissionPct" },
  { flow: "payProfile", field: "iban" },
  { flow: "payProfile", field: "routingCode" },
  { flow: "payProfile", field: "wpsPersonId" },
  { flow: "discount", field: "code" },
  { flow: "discount", field: "appliesTo" },
  { flow: "discount", field: "validUntil" },
  { flow: "discount", field: "maxRedemptions" },
  { flow: "discount", field: "perPayerLimit" },
  { flow: "discount", field: "minSubtotal" },
  { flow: "membershipSettings", field: "refundApprovalThreshold" },
  { flow: "membershipSettings", field: "secondChildPct" },
  { flow: "membershipSettings", field: "freezeMax" },
  { flow: "membershipSettings", field: "freezeYear" },
  { flow: "membershipSettings", field: "retryDays" },
  { flow: "membershipSettings", field: "graceDays" },
  { flow: "membershipSettings", field: "prorateFirstPeriod" },
  { flow: "membershipSettings", field: "makeUpCreditExpiryDays" },
  { flow: "lead", field: "source" },
  { flow: "lead", field: "marketingConsent" },
  { flow: "lead", field: "followUpOn" },
  { flow: "safetySettings", field: "underAge" },
  { flow: "safetySettings", field: "athletesPerStaff" },
  { flow: "safetySettings", field: "minStaff" },
  { flow: "safetySettings", field: "requireCode" },
  { flow: "safetySettings", field: "codeLifetime" },
  { flow: "safetySettings", field: "alertUser" },
  { flow: "visitor", field: "nearMinors" },
  { flow: "visitor", field: "escort" },
  { flow: "trialSession", field: "capacity" },
  { flow: "trial", field: "source" },
  { flow: "awardType", field: "oncePerPeriod" },
  { flow: "awardType", field: "levels" },
  { flow: "announcement", field: "audience" },
  { flow: "announcement", field: "scope" },
  { flow: "announcement", field: "sendAt" },
  { flow: "newInvoice", field: "dueOn" },
  { flow: "takePayment", field: "reference" },
  { flow: "paymentPlan", field: "count" },
  { flow: "paymentPlan", field: "firstDueOn" },
  { flow: "paymentPlan", field: "autopay" },
  { flow: "emergency", field: "cancelSessions" },
  { flow: "credential", field: "referenceLast4" },
  { flow: "credential", field: "expiresOn" },
  { flow: "privateSession", field: "charge" },
  { flow: "documentType", field: "months" },
  { flow: "documentType", field: "required" },
  { flow: "newOrder", field: "promoCode" },
  { flow: "newOrder", field: "siblingDiscount" },
];

/** Every catalog key the help registry reads. */
export function allHelpKeys(): string[] {
  const keys = new Set<string>();
  for (const [id, spec] of Object.entries(PAGE_HELP) as [PageHelpId, PageHelpSpec][]) {
    keys.add(pageTitleKey(id));
    for (let n = 1; n <= spec.overview; n++) keys.add(overviewKey(id, n));
    for (const s of spec.howTo) keys.add(howToKey(id, s));
    for (const f of spec.faq) {
      keys.add(faqKey(id, f, "q"));
      keys.add(faqKey(id, f, "a"));
    }
    for (const r of spec.related) {
      keys.add(relatedKey(r, "label"));
      keys.add(relatedKey(r, "desc"));
    }
  }
  for (const f of FIELD_HELP_KEYS) keys.add(fieldHelpKey(f));
  return [...keys];
}
