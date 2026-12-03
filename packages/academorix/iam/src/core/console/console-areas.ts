import type { AcademorixPermission } from "../permissions/permissions";

/*
 * Which console areas a role may open. Every console role except the coach holds
 * `console.workspace` (the whole academy workspace, as before); a coach reaches only the
 * areas one of their own permissions covers — and those permissions are conditioned on
 * their teams, so the data stays inside them.
 *
 * Deliberately NOT in any coach-reachable area: finance, commerce, payroll, billing,
 * academy settings, CRM / enrollment, front desk, safeguarding cases and medical records beyond
 * clearance status. A new route defaults to workspace-only (fail closed for coaches) until an
 * area here names it.
 *
 * "Your settings" are every member's (owner test, 27 Nov 2026; ui.md 5e "Settings, split in two"):
 * `/me`, `/settings` itself and `/settings/you/…` need only `console.access`. `/settings` opens the
 * settings window, which asks the server (`tenant-settings` and the grants) whether there are
 * academy settings to show and otherwise lands on "Your settings".
 */

export interface ConsoleArea {
  id: string;
  /** "Your role can't see {what}." */
  what: string;
  /** Path prefixes (segment-aware: "/teams" matches "/teams" and "/teams/rosters"). */
  paths: readonly string[];
  /** Any one of these, held on at least one grant (conditions allowed), opens the area. */
  anyOf: readonly AcademorixPermission[];
  /** …and every one of these too (a coach's conditional `medical.status.read` is no workspace). */
  allOf?: readonly AcademorixPermission[];
  /** The paths match only themselves, never what lies under them (`/settings` but not `/settings/general`). */
  exact?: boolean;
}

const W = "console.workspace" as const;

export const CONSOLE_AREAS: readonly ConsoleArea[] = [
  { id: "dashboard", what: "the dashboard", paths: ["/"], anyOf: ["console.access"] },
  // Old AI page links: a redirect that opens the assistant panel (no page behind it).
  { id: "assistant", what: "the assistant", paths: ["/ai"], anyOf: ["console.access"] },
  {
    id: "profile",
    what: "your profile",
    paths: ["/me"],
    anyOf: ["console.access"],
  },
  // "Get the apps" (X19): links to the desktop and phone apps, no academy data.
  { id: "apps", what: "the apps page", paths: ["/apps"], anyOf: ["console.access"] },
  { id: "search", what: "search", paths: ["/search"], anyOf: ["console.access"] },
  // Record links (/r/ATH-000123, scanned QR codes): a redirect; the record's own area decides.
  { id: "record-link", what: "this record", paths: ["/r"], anyOf: ["console.access"] },
  // Coach-reachable areas (their teams).
  { id: "schedule", what: "the schedule", paths: ["/schedule"], anyOf: [W, "attendance.view"] },
  // Facility bookings are an academy-wide calendar.
  { id: "bookings", what: "facility bookings", paths: ["/schedule/facility-bookings"], anyOf: [W] },
  {
    id: "facility-hires",
    what: "recurring hires",
    paths: ["/schedule/facility-hires"],
    anyOf: [W],
  },
  {
    id: "attendance",
    what: "attendance",
    paths: ["/attendance"],
    anyOf: [W, "attendance.view"],
  },
  // Analytics are reports (academy-wide rates), not the coach's register.
  {
    id: "attendance-analytics",
    what: "attendance analytics",
    paths: ["/attendance/analytics"],
    anyOf: [W, "reports.view"],
  },
  { id: "teams", what: "teams and rosters", paths: ["/teams"], anyOf: [W, "teams.view"] },
  // Decision (2026-09-29, console pages): a coach opens Rosters (/teams/rosters, via "teams")
  // and Registers (/attendance/registers, via "attendance") for his own teams. He also opens
  // Trials for his own teams — to mark attendance and record the outcome; the server hides
  // guardian contact details from him and keeps inviting / converting with the workspace.
  { id: "trials", what: "trials", paths: ["/teams/trials"], anyOf: [W, "teams.view"] },
  {
    id: "trials-admin",
    what: "trial invitations",
    paths: ["/teams/trials/invite", "/teams/trials/sessions/new"],
    anyOf: [W],
  },
  { id: "rosters-admin", what: "roster changes", paths: ["/teams/rosters/add"], anyOf: [W] },
  // …and Private sessions for his own bookings and availability — payment status is hidden
  // from him and booking / cancelling stay with the front desk.
  {
    id: "private-sessions",
    what: "private sessions",
    paths: ["/schedule/private-sessions"],
    anyOf: [W, "attendance.view"],
  },
  {
    id: "private-sessions-admin",
    what: "booking private sessions",
    paths: ["/schedule/private-sessions/new"],
    anyOf: [W],
  },
  // Regions (structure) and Memberships (billing) are workspace-only, written down here so
  // the decision is explicit rather than a fall-through.
  { id: "regions", what: "regions", paths: ["/academy/regions"], anyOf: ["structure.view"] },
  {
    id: "memberships",
    what: "memberships",
    paths: ["/finance/memberships"],
    anyOf: ["finance.manage"],
  },
  // Athletes: coaches read their teams' athletes; registering, importing and transfers
  // are front-desk work.
  { id: "athletes", what: "athletes", paths: ["/people/athletes"], anyOf: [W, "athletes.view"] },
  {
    id: "athletes-admin",
    what: "athlete registration",
    paths: ["/people/athletes/new", "/people/athletes/import", "/people/athletes/*/transfer"],
    anyOf: [W],
  },
  {
    id: "development",
    what: "development",
    paths: ["/development"],
    anyOf: [W, "development.tests.record", "playercard.assess"],
  },
  {
    id: "pathways",
    what: "pathways and scouting",
    paths: ["/development/pathways"],
    anyOf: [W, "scouting.read"],
  },
  { id: "awards", what: "awards", paths: ["/development/awards"], anyOf: [W, "awards.issue"] },
  { id: "goals", what: "goals", paths: ["/development/goals"], anyOf: [W, "goals.view"] },
  // Row 2.34: curricula are read by every coach in Studio; gradings ride on /development.
  {
    id: "curricula",
    what: "curricula",
    paths: ["/development/curricula"],
    anyOf: [W, "studio.use"],
  },
  { id: "studio", what: "Coach Studio", paths: ["/studio"], anyOf: [W, "studio.use"] },
  {
    id: "messages",
    what: "messages",
    paths: ["/communication/messages"],
    anyOf: [W, "messages.send"],
  },
  // Academy community (spec 055): the server decides who sees what inside it.
  {
    id: "community",
    what: "the academy community",
    paths: ["/communication/community"],
    anyOf: [W, "community.view"],
  },
  // The media library (ACA-893): owners and admins only, never implied by the workspace.
  {
    id: "media",
    what: "the media library",
    paths: ["/communication/media"],
    anyOf: ["media.manage"],
  },
  // Marketing is never implied by the workspace: only `marketing.view` opens it (048 1.4).
  { id: "marketing", what: "marketing", paths: ["/marketing"], anyOf: ["marketing.view"] },
  // Workforce (ACA-937): managers and viewers. A member's own tasks and hours are in the staff app.
  {
    id: "workforce",
    what: "the workforce",
    paths: ["/workforce"],
    anyOf: ["workforce.view", "workforce.manage"],
  },
  // Showcase (spec 059): its makers, never implied by the workspace or by `marketing.view`.
  { id: "showcase", what: "Showcase", paths: ["/marketing/showcase"], anyOf: ["showcase.edit"] },
  // Media day portraits (ACA-867): staff holding `mediaday.manage`, never implied by marketing.view.
  {
    id: "mediaday",
    what: "Media day portraits",
    paths: ["/marketing/media-day"],
    anyOf: ["mediaday.manage"],
  },
  {
    id: "fixtures",
    what: "fixtures",
    paths: ["/competition/fixtures"],
    anyOf: [W, "competitions.results.enter"],
  },

  /*
   * Workspace areas by permission (2026-10-11): holding the workspace no longer opens a page
   * whose reads need a permission the role lacks — front desk sees no Payments settings, a
   * finance officer no medical records. Each names what the page's own reads require.
   */
  {
    id: "structure",
    what: "the academy structure",
    paths: ["/academy"],
    anyOf: ["structure.view"],
  },
  {
    id: "facilities",
    what: "facilities",
    // /venue is the live venue page: its endpoint needs facilities.view like the rest of facilities.
    paths: ["/academy/facilities", "/venue"],
    anyOf: ["facilities.view"],
  },
  // The Vision home (ACA-2830): camera health, the next recorded sessions and "Add a stream". Its overview reads need
  // `cameras.view` (owners, admins, branch managers); whether cameras are switched on is the server's answer.
  { id: "vision", what: "Vision", paths: ["/vision"], anyOf: ["cameras.view"] },
  {
    id: "staff",
    what: "staff",
    paths: ["/people/staff", "/people/coaches"],
    anyOf: ["structure.view", "iam.grants.view"],
  },
  // The staff transfer approvals inbox (row 2.13, ACA-448): deciding a move is `structure.edit`.
  {
    id: "staff-transfers",
    what: "staff transfers",
    paths: ["/people/staff-transfers"],
    anyOf: ["structure.edit"],
  },
  // Household details (addresses, family links): owner, admin, branch manager, front desk only
  // (owner decisions 2026-10-18); finance and medical lose Families.
  { id: "families", what: "families", paths: ["/people/guardians"], anyOf: ["households.view"] },
  {
    id: "global-id",
    what: "Figentra ID",
    paths: ["/people/global-id"],
    anyOf: ["person_links.view"],
  },
  {
    id: "documents",
    what: "documents",
    paths: ["/people/documents"],
    anyOf: ["documents.manage", "documents.templates.manage", "documents.signatures.send"],
  },
  {
    id: "enrollment",
    what: "enrollment",
    paths: ["/enrollment"],
    anyOf: ["leads.manage", "registrations.review", "waitlist.manage"],
  },
  {
    id: "front-desk",
    what: "the front desk",
    paths: ["/front-desk"],
    anyOf: ["reception.use", "reception.checkin"],
  },
  // Attendance › Check-in & credentials is the desk's arrivals board under Attendance.
  {
    id: "check-in",
    what: "check-in",
    paths: ["/attendance/check-in"],
    anyOf: ["reception.use", "reception.checkin"],
  },
  { id: "visitors", what: "visitors", paths: ["/front-desk/visitors"], anyOf: ["visitors.manage"] },
  {
    id: "approvals",
    what: "approvals",
    paths: ["/front-desk/approvals"],
    anyOf: ["approvals.view"],
  },
  {
    id: "medical",
    what: "medical records",
    paths: ["/health/medical"],
    anyOf: ["medical.profile.read", "medical.status.read"],
    allOf: [W],
  },
  {
    id: "incidents",
    what: "incidents and injuries",
    paths: ["/health/incidents"],
    anyOf: ["safety.manage", "medical.clearance.manage"],
  },
  {
    id: "safeguarding",
    what: "safeguarding cases",
    paths: ["/health/safeguarding"],
    // ACA-3192 (board SafetyMapP1 "Search finds the page"): everyone who may raise a concern finds
    // and opens the page. Off the rota it is the one restricted state with Raise a concern; the
    // cases stay the server's (safeguarding.cases.read, the DSL rota), never a count or a row.
    anyOf: [
      "safeguarding.cases.read",
      "safeguarding.cases.manage",
      "safety.manage",
      "safeguarding.concern.raise",
    ],
  },
  {
    id: "credentials",
    what: "staff credentials",
    paths: ["/health/credentials"],
    // ACA-3192 (board SafetyMapP1 "Staff credentials: see"): this rule decides only the console's
    // nav and route gate. The server's credentialBoard does NOT read it: it gates on its own written
    // out CREDENTIAL_READERS (services/care/safety credential-reach.service.ts) and narrows the rows
    // by node. Never re-couple the two (no canOpenConsolePath on the server): a UI-only widening here
    // would then widen who reads staff credentials. A parity test (credential-reach.test.ts) keeps
    // this area's anyOf inside CREDENTIAL_READERS and its allOf inside what the server also requires.
    anyOf: ["safety.manage", "reception.checkin"],
  },
  {
    id: "consents",
    what: "consents",
    paths: ["/health/consents"],
    anyOf: ["safety.manage", "guardians.manage"],
  },
  {
    id: "access-log",
    what: "the access log",
    paths: ["/health/access-log"],
    anyOf: ["audit.view", "safety.manage"],
  },
  { id: "emergency", what: "emergencies", paths: ["/health/emergency"], anyOf: ["safety.manage"] },
  {
    id: "competition",
    what: "competitions",
    paths: ["/competition"],
    anyOf: ["competitions.manage", "competitions.results.enter"],
    allOf: [W],
  },
  // Match video (ADR 0041): the coach's match review (/competition/video/:fixtureId) and the
  // highlight reel approval queue (/competition/video/highlights). Coaches approve reels, so the
  // workspace is not required; the server still answers per fixture (competitions.results.enter
  // on that team, `coachedFixture`) and not_found otherwise.
  {
    id: "video",
    what: "match video",
    paths: ["/competition/video"],
    anyOf: ["competitions.manage", "competitions.results.enter"],
  },
  {
    id: "finance",
    what: "finance",
    paths: ["/finance"],
    anyOf: ["finance.manage", "reports.finance"],
  },
  // The front desk and a branch manager take a payment at the desk (`payments.record_desk`): the
  // invoice list opens for them, one payer at a time (the server lists only with a payer id).
  // Issuing an invoice and the opening-balances import stay with finance.manage.
  {
    id: "finance-invoices",
    what: "invoices",
    paths: ["/finance/invoices"],
    anyOf: ["finance.manage", "reports.finance", "payments.record_desk"],
  },
  {
    id: "finance-invoices-issue",
    what: "issuing invoices",
    paths: ["/finance/invoices/new", "/finance/invoices/import"],
    anyOf: ["finance.manage", "reports.finance"],
  },
  {
    id: "expenses",
    what: "expenses",
    paths: ["/finance/expenses"],
    anyOf: ["expenses.view", "expenses.submit", "expenses.manage"],
    allOf: [W],
  },
  { id: "payroll", what: "payroll", paths: ["/finance/payroll"], anyOf: ["payroll.view"] },
  {
    id: "orders",
    what: "orders",
    paths: ["/commerce/orders"],
    anyOf: ["orders.manage", "finance.manage"],
  },
  {
    id: "refunds",
    what: "refunds",
    paths: ["/commerce/refunds"],
    anyOf: ["refunds.request", "invoices.refund"],
  },
  { id: "returns", what: "returns", paths: ["/commerce/returns"], anyOf: ["returns.manage"] },
  { id: "disputes", what: "disputes", paths: ["/commerce/disputes"], anyOf: ["disputes.manage"] },
  { id: "cases", what: "cases", paths: ["/commerce/cases"], anyOf: ["cases.manage"] },
  {
    id: "wallets",
    what: "wallets",
    paths: ["/commerce/wallets"],
    anyOf: ["wallet.adjust", "finance.manage"],
  },
  {
    id: "discounts",
    what: "discounts",
    paths: ["/commerce/discounts"],
    anyOf: ["discounts.manage"],
  },
  {
    id: "payment-plans",
    what: "payment plans",
    paths: ["/commerce/payment-plans"],
    anyOf: ["payment_plans.manage"],
  },
  {
    id: "schools",
    what: "schools that pay",
    paths: ["/finance/schools"],
    anyOf: ["finance.manage"],
  },
  {
    id: "announcements",
    what: "announcements",
    paths: ["/communication/announcements"],
    anyOf: ["announcements.send"],
  },
  // Auto stories (plan ai-full-scope §17): media admins decide story drafts here; the team's
  // coaches use the app's queue (the server decides each draft either way).
  {
    id: "story-drafts",
    what: "story drafts",
    paths: ["/community/story-drafts"],
    anyOf: ["announcements.send"],
  },
  {
    id: "notification-log",
    what: "the notification log",
    paths: ["/communication/notifications/log"],
    anyOf: ["notifications.deliveries.retry", "notifications.settings.edit"],
  },
  { id: "reports", what: "reports", paths: ["/reports"], anyOf: ["reports.view"] },
  // The onboarding funnel is the owner's / admin's (the server gates it on settings.tenant.edit).
  {
    id: "onboarding-funnel",
    what: "the onboarding funnel",
    paths: ["/reports/onboarding"],
    anyOf: ["settings.tenant.edit"],
  },
  // The full-screen Website editor (sites-builder §3): only who may edit the website opens it (the
  // server checks site.content.edit and the sites.builder flag on every call as well).
  {
    id: "website",
    what: "the Website editor",
    paths: ["/website"],
    anyOf: ["site.content.edit"],
  },

  // Settings. `/settings` itself opens the settings window for every member: it shows "Your
  // settings" to all and "Academy settings" only where the server says so. "Your settings"
  // (`/settings/you/…`) are the person's own pages, the same in every academy.
  {
    id: "settings-index",
    what: "settings",
    paths: ["/settings"],
    exact: true,
    anyOf: ["console.access"],
  },
  {
    id: "settings-you",
    what: "your settings",
    paths: ["/settings/you"],
    anyOf: ["console.access"],
  },
  // The academy's settings sections (General, Appearance, Security, Calendar …) stay the
  // workspace's; every coded page (`GET /settings/:key`) is `settings.tenant.view` server-side.
  { id: "settings", what: "settings", paths: ["/settings"], anyOf: [W] },
  {
    id: "settings-academy",
    what: "academy settings",
    paths: [
      "/settings/organization",
      "/settings/profile",
      "/settings/branding",
      "/settings/domains",
      "/settings/privacy",
      "/settings/member-defaults",
      "/settings/forms",
      "/settings/integrations",
      "/settings/seasons",
      "/settings/payments",
      "/settings/sales-billing",
      "/settings/documents",
      "/settings/locations",
      "/settings/languages",
      "/settings/website",
      "/settings/policies",
    ],
    anyOf: ["settings.tenant.view"],
  },
  {
    id: "settings-billing",
    what: "plan and billing",
    paths: ["/settings/plan", "/settings/billing"],
    anyOf: ["settings.billing.manage"],
  },
  // G5 (ACA-1249): the layout overview is the owners' and admins' (the server checks
  // settings.tenant.edit and the `console.layoutOverview` flag on both reads).
  {
    id: "settings-layout",
    what: "the layout overview",
    paths: ["/settings/layout"],
    anyOf: ["settings.tenant.edit"],
  },
  {
    id: "settings-users",
    what: "users and access",
    paths: ["/settings/users"],
    anyOf: ["iam.grants.view"],
  },
  {
    id: "settings-structure",
    what: "structure settings",
    paths: ["/settings/structure", "/settings/sports"],
    anyOf: ["structure.view"],
  },
  {
    id: "settings-audit",
    what: "the audit log",
    paths: ["/settings/audit"],
    anyOf: ["audit.view"],
  },
  {
    id: "settings-workflows",
    what: "background processes",
    paths: ["/settings/workflows"],
    anyOf: ["workflows.view"],
  },
  {
    id: "settings-invoicing",
    what: "invoicing and tax",
    paths: ["/settings/invoicing"],
    anyOf: ["tax.manage", "finance.manage"],
  },
  {
    id: "settings-notifications",
    what: "notification settings",
    paths: ["/settings/notifications", "/communication/notifications/templates"],
    anyOf: ["notifications.settings.edit"],
  },
  {
    id: "settings-safeguarding",
    what: "safeguarding settings",
    paths: ["/health/pickup"],
    anyOf: ["safety.manage", "safeguarding.cases.manage"],
  },
];

/** Segment-aware prefix match; `*` matches exactly one segment. */
function matchLength(pattern: string, pathname: string): number {
  if (pattern === "/") return pathname === "/" ? 1 : -1;
  const p = pattern.split("/").filter(Boolean);
  const s = pathname.split("/").filter(Boolean);
  if (s.length < p.length) return -1;
  for (let i = 0; i < p.length; i++) if (p[i] !== "*" && p[i] !== s[i]) return -1;
  return p.length + 1;
}

/** An exact path match, which outranks a prefix match of the same path. */
function exactLength(pattern: string, pathname: string): number {
  const p = pattern.split("/").filter(Boolean);
  const s = pathname.split("/").filter(Boolean);
  return p.length === s.length && p.every((seg, i) => seg === s[i]) ? p.length + 2 : -1;
}

/** The most specific area for a path, or null (workspace-only). */
export function consoleAreaFor(pathname: string): ConsoleArea | null {
  const clean = pathname.split(/[?#]/)[0] || "/";
  let best: ConsoleArea | null = null;
  let bestLen = 0;
  for (const area of CONSOLE_AREAS)
    for (const pattern of area.paths) {
      const len = area.exact ? exactLength(pattern, clean) : matchLength(pattern, clean);
      if (len > bestLen) {
        best = area;
        bestLen = len;
      }
    }
  return best;
}

/**
 * Whether a role may open a console path. `holds(permission)` answers "does the role hold
 * it on some grant, conditions allowed" — `consoleRoleCanOpen` below binds it to the iam.
 */
export function canOpenConsolePath(
  holds: (permission: AcademorixPermission) => boolean,
  pathname: string,
): boolean {
  if (!holds("console.access")) return false;
  const area = consoleAreaFor(pathname);
  if (!area) return holds(W);
  return area.anyOf.some(holds) && (area.allOf ?? []).every(holds);
}
