import type { PictogramName } from "@academorix/brand/pictograms";

/*
 * The academy console's information architecture — every module of the domain
 * blueprint (Part IV, §10–§16) has a place and a route here. Pure data: safe to
 * import from server components (metadata, the planned-module catch-all route).
 *
 * `status` says how much of the item works today:
 *   live     — real data from `@academorix/api` (writes may still be gated)
 *   partial  — a read-only view derived from existing read models
 *   planned  — the module page scaffold (columns, records, states), no data yet
 *   soon     — a marketed "Coming soon" preview: description + an illustrative mock,
 *              nothing live. (Academorix AI has no pages: it is the ✨ assistant panel.)
 */

export type ModuleId = "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | "M7" | "M8" | "M9" | "M10" | "M11";
export type NavStatus = "live" | "partial" | "planned" | "soon";

export interface ModuleInfo {
  id: ModuleId;
  /** Short label as shown on chips: "M4", "M11+". */
  label: string;
  name: string;
  /** Blueprint build wave (§17). */
  wave: string;
}

/** The module table in TASKS.md (Phase 2). */
export const MODULES: Readonly<Record<ModuleId, ModuleInfo>> = {
  M1: { id: "M1", label: "M1", name: "Structure & Seasons", wave: "Wave 1" },
  M2: { id: "M2", label: "M2", name: "Athletes", wave: "Wave 1" },
  M3: { id: "M3", label: "M3", name: "Teams & Coaching", wave: "Wave 1–2" },
  M4: { id: "M4", label: "M4", name: "Enrollment & Waitlist", wave: "Wave 1" },
  M5: { id: "M5", label: "M5", name: "Scheduling & Attendance", wave: "Wave 1–2" },
  M6: { id: "M6", label: "M6", name: "Billing & Payments", wave: "Wave 1" },
  M7: { id: "M7", label: "M7", name: "Memberships", wave: "Wave 1" },
  M8: { id: "M8", label: "M8", name: "Staff & HR", wave: "Wave 1" },
  M9: { id: "M9", label: "M9", name: "Reception & Approvals", wave: "Wave 1" },
  M10: { id: "M10", label: "M10", name: "Communication", wave: "Wave 2" },
  M11: { id: "M11", label: "M11+", name: "Wave 2–4 modules", wave: "Wave 2–4" },
};

export interface NavItem {
  /** Stable id; also the key into the planned-module catalogue. */
  id: string;
  label: string;
  href: string;
  pictogram: PictogramName;
  module: ModuleId;
  status: NavStatus;
  /** Extra words the ⌘K palette and the sidebar search match on. */
  keywords?: readonly string[];
  /** Create action shown in ⌘K palette (spec 051). */
  create?: { href: string; label: string };
}

export interface NavGroup {
  id: string;
  label: string;
  pictogram: PictogramName;
  /** A chip after the group label ("Coming soon"). */
  badge?: string;
  items: readonly NavItem[];
}

/** A top-level entry is either a single link or a collapsible group. */
export type NavEntry = ({ kind: "link" } & NavItem) | ({ kind: "group" } & NavGroup);

/** Console routes live at the app root (the console is its own SPA). */
const D = "";

export const NAV: readonly NavEntry[] = [
  {
    kind: "link",
    id: "overview",
    label: "Overview",
    href: "/",
    pictogram: "report",
    module: "M11",
    status: "live",
    keywords: ["home", "dashboard", "kpi"],
  },
  {
    kind: "group",
    id: "academy",
    label: "Academy",
    pictogram: "venue",
    items: [
      {
        id: "structure",
        label: "Organizations & branches",
        href: `${D}/structure`,
        pictogram: "venue",
        module: "M1",
        status: "partial",
        keywords: ["org", "branch", "venue", "location"],
      },
      {
        id: "regions",
        label: "Regions",
        href: `${D}/regions`,
        pictogram: "venue",
        module: "M1",
        status: "live",
        keywords: ["currency", "tax", "vat", "timezone"],
      },
      {
        id: "seasons",
        label: "Seasons",
        href: `${D}/seasons`,
        pictogram: "schedule",
        module: "M1",
        status: "partial",
        keywords: ["registration window", "age cut-off", "rollover"],
      },
      {
        id: "sports",
        label: "Sports & terminology",
        href: `${D}/settings/sports`,
        pictogram: "sport-other",
        module: "M1",
        status: "partial",
        keywords: ["sport registry", "terms", "overlay"],
      },
      {
        id: "facilities",
        label: "Facilities & resources",
        href: `${D}/facilities`,
        pictogram: "venue",
        module: "M11",
        status: "live",
        keywords: [
          "pitch",
          "court",
          "pool",
          "lane",
          "room",
          "hall",
          "utilisation",
          "maintenance",
          "map",
        ],
      },
    ],
  },
  {
    kind: "group",
    id: "people",
    label: "People",
    pictogram: "athlete",
    items: [
      {
        id: "athletes",
        label: "Athletes",
        href: `${D}/athletes`,
        pictogram: "athlete",
        module: "M2",
        status: "live",
        keywords: ["players", "children", "kids"],
      },
      {
        id: "families",
        label: "Families & guardians",
        href: `${D}/families`,
        pictogram: "guardian",
        module: "M2",
        status: "live",
        keywords: ["parents", "payer"],
      },
      {
        id: "staff",
        label: "Staff",
        href: `${D}/staff`,
        pictogram: "coach",
        module: "M8",
        status: "live",
        keywords: ["hr", "employees", "reception"],
      },
      {
        id: "coaches",
        label: "Coaches",
        href: `${D}/coaches`,
        pictogram: "coach",
        module: "M3",
        status: "partial",
        keywords: ["coaching", "assignments"],
      },
      {
        id: "global-ids",
        label: "Global ID links",
        href: `${D}/people/links`,
        pictogram: "athlete",
        module: "M2",
        status: "live",
        keywords: ["academorix id", "cross-academy", "link request", "consent"],
      },
      {
        id: "documents",
        label: "Documents & forms",
        href: `${D}/documents`,
        pictogram: "report",
        module: "M2",
        status: "live",
        keywords: [
          "verify",
          "reject",
          "expiry",
          "waiver",
          "consent form",
          "e-signature",
          "sign",
          "template",
        ],
      },
    ],
  },
  {
    kind: "group",
    // Must differ from the "teams" item id: the sidebar tree keys on id, and a
    // group sharing a key with its own child makes React Aria loop forever.
    id: "teams-group",
    label: "Teams",
    pictogram: "programme-team",
    items: [
      {
        id: "teams",
        label: "Teams",
        href: `${D}/teams`,
        pictogram: "programme-team",
        module: "M3",
        status: "live",
        keywords: ["squads", "classes", "groups"],
      },
      {
        id: "rosters",
        label: "Rosters",
        href: `${D}/teams/rosters`,
        pictogram: "athlete",
        module: "M3",
        status: "live",
        keywords: ["captain", "capacity"],
      },
      {
        id: "trials",
        label: "Trials",
        href: `${D}/teams/trials`,
        pictogram: "next",
        module: "M3",
        status: "live",
        keywords: ["trialist", "tryout"],
      },
    ],
  },
  {
    kind: "group",
    id: "enrollment",
    label: "Enrollment",
    pictogram: "next",
    items: [
      {
        id: "registrations",
        label: "Registrations",
        href: `${D}/enrollment/registrations`,
        pictogram: "exam",
        module: "M4",
        status: "live",
        keywords: ["sign-up", "applications"],
      },
      {
        id: "waitlist",
        label: "Waitlist",
        href: `${D}/enrollment/waitlist`,
        pictogram: "schedule",
        module: "M4",
        status: "live",
        keywords: ["queue", "position"],
      },
      {
        id: "offers",
        label: "Offers",
        href: `${D}/enrollment/offers`,
        pictogram: "next",
        module: "M4",
        status: "live",
        keywords: ["expiry", "accept"],
      },
      {
        id: "leads",
        label: "Leads (CRM)",
        href: `${D}/enrollment/leads`,
        pictogram: "message",
        module: "M4",
        status: "live",
        keywords: ["crm", "pipeline", "enquiry"],
      },
    ],
  },
  {
    kind: "group",
    id: "schedule",
    label: "Schedule",
    pictogram: "schedule",
    items: [
      {
        id: "calendar",
        label: "Calendar",
        href: `${D}/schedule`,
        pictogram: "schedule",
        module: "M5",
        status: "live",
        keywords: ["week", "agenda", "events"],
      },
      {
        id: "training",
        label: "Training",
        // The schedule's list view (training sessions are schedule events).
        href: `${D}/schedule?view=list`,
        pictogram: "session",
        module: "M5",
        status: "live",
        keywords: ["practice", "sessions", "recurring"],
      },
      {
        id: "matches",
        label: "Matches",
        // Every match event (competition fixtures + friendlies); Competition › Fixtures stays
        // the competition page.
        href: `${D}/schedule/matches`,
        pictogram: "sport-football",
        module: "M5",
        status: "live",
        keywords: ["games", "meets", "lineup", "results"],
      },
      {
        id: "private-sessions",
        label: "Private sessions",
        href: `${D}/schedule/private-sessions`,
        pictogram: "coach",
        module: "M11",
        status: "live",
        keywords: ["1-on-1", "packs", "credits"],
      },
      {
        id: "bookings",
        label: "Facility bookings",
        href: `${D}/schedule/bookings`,
        pictogram: "venue",
        module: "M11",
        status: "live",
        keywords: ["double-booking", "blackout", "hire", "hold", "rental"],
      },
    ],
  },
  {
    kind: "group",
    id: "attendance",
    label: "Attendance",
    pictogram: "attendance",
    items: [
      {
        id: "registers",
        label: "Registers",
        href: `${D}/attendance/registers`,
        pictogram: "attendance",
        module: "M5",
        status: "live",
        keywords: ["review", "confirm", "submitted"],
      },
      {
        id: "check-in",
        label: "Check-in & credentials",
        href: `${D}/health/credentials?view=board`,
        pictogram: "attendance",
        module: "M5",
        status: "partial",
        keywords: ["nfc", "rfid", "wristband", "qr", "gate"],
      },
      {
        id: "attendance-analytics",
        label: "Analytics",
        href: `${D}/attendance/analytics`,
        pictogram: "report",
        module: "M5",
        status: "live",
        keywords: ["attendance rate", "streaks", "no-shows"],
      },
    ],
  },
  {
    kind: "group",
    id: "coach-studio",
    label: "Coach Studio",
    pictogram: "session",
    items: [
      {
        id: "studio",
        label: "Boards, plans & lineups",
        href: `${D}/studio`,
        pictogram: "session",
        module: "M11",
        status: "live",
        keywords: [
          "tactics board",
          "formation",
          "session planner",
          "lineup",
          "bench",
          "set piece",
          "drill designer",
          "playback",
        ],
      },
    ],
  },
  {
    kind: "group",
    id: "development",
    label: "Development",
    pictogram: "class",
    items: [
      {
        id: "progress",
        label: "Progress & skill cards",
        href: `${D}/athletes?tab=card`,
        pictogram: "report",
        module: "M11",
        status: "partial",
        keywords: ["rating", "belt", "grading", "card"],
      },
      {
        id: "assessments",
        label: "Assessments",
        href: `${D}/athletes?tab=assessment`,
        pictogram: "exam",
        module: "M11",
        status: "partial",
        keywords: ["skills", "coach notes"],
      },
      {
        id: "performance",
        label: "Performance tests",
        href: `${D}/development/performance`,
        pictogram: "sport-athletics",
        module: "M11",
        status: "live",
        keywords: ["fitness", "benchmark", "sprint"],
      },
      {
        id: "team-load",
        label: "Team load (Footbar)",
        href: `${D}/development/team-load`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["footbar", "wearable", "gps", "distance", "sprints", "hsr", "load"],
      },
      {
        id: "footbar-suggestions",
        label: "Footbar suggestions",
        href: `${D}/development/suggestions`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: ["footbar", "wearable", "rating", "approve", "pac", "sho"],
      },
      {
        id: "pathways",
        label: "Pathways & scouting",
        href: `${D}/development/pathways`,
        pictogram: "next",
        module: "M11",
        status: "live",
        keywords: ["talent", "promotion", "idp"],
      },
      {
        id: "goals",
        label: "Goals",
        href: `${D}/development/goals`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: ["targets", "idp", "proposals", "check-ins"],
      },
      {
        id: "drills",
        label: "Drills & curriculum",
        href: `${D}/studio/drills`,
        pictogram: "class",
        module: "M11",
        status: "live",
        keywords: ["session plan", "library", "drill library", "coach studio"],
      },
      {
        id: "awards",
        label: "Awards & certificates",
        href: `${D}/development/awards`,
        pictogram: "programme-elite",
        module: "M11",
        status: "live",
        keywords: ["badges", "motm"],
      },
    ],
  },
  {
    kind: "group",
    id: "health",
    label: "Health & safeguarding",
    pictogram: "guardian",
    items: [
      {
        id: "medical",
        label: "Medical & clearances",
        href: `${D}/health/medical`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: [
          "clearance",
          "allergies",
          "return to play",
          "immunisations",
          "injury",
          "emergency plan",
        ],
      },
      {
        id: "injuries",
        label: "Incidents & injuries",
        href: `${D}/health/incidents`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: [
          "treatment",
          "recovery",
          "incident report",
          "sign-off",
          "concussion",
          "return to play",
        ],
      },
      {
        id: "incidents",
        label: "Safeguarding cases",
        href: `${D}/health/safeguarding`,
        pictogram: "guardian",
        module: "M11",
        status: "live",
        keywords: ["child protection", "report", "dsl", "concern", "welfare"],
      },
      {
        id: "background-checks",
        label: "Staff credentials",
        href: `${D}/health/credentials`,
        pictogram: "coach",
        module: "M11",
        status: "live",
        keywords: ["dbs", "vetting", "background check", "first aid", "licence", "verified coach"],
      },
      {
        id: "consents",
        label: "Consents",
        href: `${D}/health/consents`,
        pictogram: "guardian",
        module: "M2",
        status: "live",
        keywords: ["photo", "medical", "transport", "video", "marketing", "consent report"],
      },
      {
        id: "access-log",
        label: "Access log",
        href: `${D}/health/access-log`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["who viewed", "audit", "medical card", "privacy"],
      },
      {
        id: "emergency",
        label: "Emergency alerts",
        href: `${D}/health/emergency`,
        pictogram: "message",
        module: "M11",
        status: "live",
        keywords: ["weather", "lightning", "broadcast", "roll-call", "evacuation"],
      },
      {
        id: "safety-settings",
        label: "Ratios & pickup",
        href: `${D}/settings/safeguarding`,
        pictogram: "attendance",
        module: "M11",
        status: "live",
        keywords: ["ratio", "supervision", "pickup policy", "pickup code", "autonomy"],
      },
    ],
  },
  {
    kind: "group",
    id: "competition",
    label: "Competition",
    pictogram: "programme-elite",
    items: [
      {
        id: "competitions",
        label: "Competitions",
        href: `${D}/competition`,
        pictogram: "programme-elite",
        module: "M11",
        status: "live",
        keywords: ["league", "tournament", "cup"],
      },
      {
        id: "fixtures",
        label: "Fixtures",
        href: `${D}/competition/fixtures`,
        pictogram: "schedule",
        module: "M11",
        status: "live",
        keywords: ["round robin", "bracket"],
      },
      {
        id: "standings",
        label: "Standings",
        href: `${D}/competition/standings`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["table", "points"],
      },
    ],
  },
  {
    kind: "group",
    id: "finance",
    label: "Finance",
    pictogram: "payment",
    items: [
      {
        id: "invoices",
        label: "Invoices",
        href: `${D}/finance`,
        pictogram: "invoice",
        module: "M6",
        status: "live",
        keywords: ["billing", "overdue", "arrears"],
      },
      {
        id: "payments",
        label: "Payments",
        href: `${D}/orders?tab=payments`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["receipts", "collected"],
      },
      {
        id: "memberships",
        label: "Memberships",
        href: `${D}/finance/memberships`,
        pictogram: "athlete",
        module: "M7",
        status: "live",
        keywords: ["subscriptions", "recurring", "pause"],
      },
      {
        id: "plans",
        label: "Membership plans",
        href: `${D}/settings/memberships`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["pricing", "sibling discount"],
      },
      {
        id: "expenses",
        label: "Expenses",
        href: `${D}/finance/expenses`,
        pictogram: "invoice",
        module: "M11",
        status: "live",
        keywords: ["costs", "receipts", "rent", "vendors", "vat", "reimbursement", "recurring"],
      },
      {
        id: "payroll",
        label: "Payroll",
        href: `${D}/finance/payroll`,
        pictogram: "payment",
        module: "M11",
        status: "live",
        keywords: ["pay rates", "bonuses", "payslip", "wps", "salary", "commission"],
      },
      {
        id: "finance-overview",
        label: "Finance overview",
        href: `${D}/finance/overview`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["p&l", "profit", "loss", "ledger", "branch"],
      },
    ],
  },
  {
    kind: "group",
    id: "commerce",
    label: "Commerce",
    pictogram: "invoice",
    items: [
      {
        id: "orders",
        label: "Orders",
        href: `${D}/orders`,
        pictogram: "invoice",
        module: "M6",
        status: "live",
        keywords: ["checkout", "sale", "kit", "camp", "session pack", "membership"],
      },
      {
        id: "commerce-refunds",
        label: "Refunds",
        href: `${D}/refunds`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["approval", "credit note", "four eyes"],
      },
      {
        id: "returns",
        label: "Returns",
        href: `${D}/returns`,
        pictogram: "invoice",
        module: "M6",
        status: "live",
        keywords: ["kit return", "exchange", "size"],
      },
      {
        id: "disputes",
        label: "Disputes",
        href: `${D}/disputes`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["chargeback", "evidence", "stripe"],
      },
      {
        id: "cases",
        label: "Resolution cases",
        href: `${D}/cases`,
        pictogram: "message",
        module: "M6",
        status: "live",
        keywords: ["complaint", "sla", "support", "ticket"],
      },
      {
        id: "wallets",
        label: "Wallets",
        href: `${D}/wallets`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["credit", "make-up", "ledger", "adjustment"],
      },
      {
        id: "discounts",
        label: "Discounts & promo codes",
        href: `${D}/discounts`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["promo", "coupon", "code", "voucher"],
      },
      {
        id: "payment-plans",
        label: "Payment plans",
        href: `${D}/payment-plans`,
        pictogram: "schedule",
        module: "M7",
        status: "live",
        keywords: ["instalments", "installments", "dunning", "overdue"],
      },
    ],
  },
  {
    kind: "group",
    id: "front-desk",
    label: "Front desk",
    pictogram: "venue",
    items: [
      {
        id: "reception",
        label: "Reception",
        href: `${D}/front-desk`,
        pictogram: "venue",
        module: "M9",
        status: "live",
        keywords: ["walk-in", "desk", "check-in", "arrivals", "pickup", "lookup"],
      },
      {
        id: "visitors",
        label: "Visitors & day passes",
        href: `${D}/front-desk/visitors`,
        pictogram: "guardian",
        module: "M9",
        status: "live",
        keywords: ["day pass", "guest", "visitor log", "badge", "escort", "contractor"],
      },
      {
        id: "approvals",
        label: "Approvals",
        href: `${D}/front-desk/approvals`,
        pictogram: "attendance",
        module: "M9",
        status: "live",
        keywords: [
          "queue",
          "approve",
          "inbox",
          "refund",
          "transfer",
          "leave",
          "discount",
          "playing up",
          "documents",
        ],
      },
    ],
  },
  {
    kind: "group",
    id: "communication",
    label: "Communication",
    pictogram: "message",
    items: [
      {
        id: "announcements",
        label: "Announcements",
        href: `${D}/announcements`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["news", "notice"],
      },
      {
        id: "messages",
        label: "Messages",
        href: `${D}/messages`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["chat", "threads", "inbox"],
      },
      {
        id: "templates",
        label: "Notification settings",
        href: `${D}/settings/notifications`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["push", "email", "sms", "whatsapp", "templates", "quiet hours", "digest"],
      },
      {
        id: "delivery-log",
        label: "Delivery log",
        href: `${D}/notifications/log`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["notifications", "bounced", "failed", "retry", "email", "push"],
      },
    ],
  },
  {
    // Promotional messages (spec 048), kept apart from operational Communication (1.1, 1.2).
    // Only `marketing.view` opens /marketing — the group hides when no item is allowed (1.4).
    kind: "group",
    id: "marketing",
    label: "Marketing",
    pictogram: "message",
    items: [
      {
        id: "marketing-campaigns",
        label: "Campaigns",
        href: `${D}/marketing/campaigns`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["campaign", "promotion", "newsletter", "email", "sms", "single send"],
      },
      {
        id: "marketing-automations",
        label: "Automations",
        href: `${D}/marketing/automations`,
        pictogram: "schedule",
        module: "M10",
        status: "soon",
        keywords: ["trigger", "drip", "journey", "birthday", "renewal"],
      },
      {
        id: "marketing-audiences",
        label: "Audiences",
        href: `${D}/marketing/audiences`,
        pictogram: "guardian",
        module: "M10",
        status: "live",
        keywords: ["segment", "list", "recipients", "consent"],
      },
      {
        id: "marketing-templates",
        label: "Templates",
        href: `${D}/marketing/templates`,
        pictogram: "class",
        module: "M10",
        status: "live",
        keywords: ["copy", "personalisation", "content"],
      },
      {
        id: "marketing-reports",
        label: "Reports",
        href: `${D}/marketing/reports`,
        pictogram: "report",
        module: "M10",
        status: "live",
        keywords: ["opens", "clicks", "unsubscribes", "csv", "sms units"],
      },
      {
        id: "marketing-settings",
        label: "Settings",
        href: `${D}/marketing/settings`,
        pictogram: "exam",
        module: "M10",
        status: "live",
        keywords: ["quiet hours", "frequency cap", "approval", "consent text", "sms provider"],
      },
    ],
  },
  {
    kind: "link",
    id: "reports",
    label: "Reports & exports",
    href: `${D}/reports`,
    pictogram: "report",
    module: "M11",
    status: "live",
    keywords: [
      "analytics",
      "csv",
      "export",
      "retention",
      "churn",
      "arrears",
      "ageing",
      "revenue",
      "collections",
      "utilisation",
      "occupancy",
      "funnel",
      "scheduled report",
    ],
  },
  {
    kind: "link",
    id: "settings",
    label: "Settings",
    href: `${D}/settings`,
    pictogram: "exam",
    module: "M1",
    status: "live",
    keywords: [
      "preferences",
      "organization",
      "general",
      "users",
      "roles",
      "billing",
      "domains",
      "security",
      "privacy",
    ],
  },
];

/**
 * Nav ids key the sidebar's React Aria collection (group AND item ids share one key
 * space), the Refine resources and the planned-module catalogue. A duplicate — a group
 * "teams" beside an item "teams" — crashed the sidebar once; this fails fast instead.
 */
export function assertUniqueNavIds(nav: readonly NavEntry[]): void {
  const seen = new Set<string>();
  const check = (id: string) => {
    if (seen.has(id))
      throw new Error(`nav.ts: duplicate nav id "${id}" (groups and items share one id space)`);
    seen.add(id);
  };
  for (const e of nav) {
    check(e.id);
    if (e.kind === "group") for (const i of e.items) check(i.id);
  }
}

// Dev-only: production never pays for the check (and never throws at boot).
if (import.meta.env?.DEV) assertUniqueNavIds(NAV);

/** Every leaf item, in nav order, with the group it belongs to. */
export const NAV_ITEMS: readonly (NavItem & { group: string | null })[] = NAV.flatMap<
  NavItem & { group: string | null }
>((e) =>
  e.kind === "link" ? [{ ...e, group: null }] : e.items.map((i) => ({ ...i, group: e.label })),
);

const byHref = new Map(NAV_ITEMS.map((i) => [i.href, i]));

export const navItemByHref = (href: string) => byHref.get(href);
export const navItemById = (id: string) => NAV_ITEMS.find((i) => i.id === id);

/** The nav item whose route is the longest prefix of `pathname`. */
export function currentNavItem(pathname: string) {
  let best: (typeof NAV_ITEMS)[number] | undefined;
  for (const item of NAV_ITEMS) {
    const hit =
      item.href === "/"
        ? pathname === "/"
        : pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (hit && (!best || item.href.length > best.href.length)) best = item;
  }
  return best;
}

/** The group id holding the current route (to auto-expand it). */
export function groupOf(itemId: string): string | null {
  for (const e of NAV) if (e.kind === "group" && e.items.some((i) => i.id === itemId)) return e.id;
  return null;
}

export const moduleLabel = (m: ModuleId) => MODULES[m].label;
/** Tooltip copy for a gated write: "Available in M4". */
export const availableIn = (m: ModuleId) => `Available in ${MODULES[m].label}`;
