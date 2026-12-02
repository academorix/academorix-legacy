import type { PictogramName, UiPictogramName } from "@academorix/brand/pictograms";
import { defineCommand, type CommandDeclaration } from "@academorix/domain";

/*
 * The academy console's information architecture — every module of the domain
 * blueprint (Part IV, §10–§16) has a place and a route here. Pure data: safe to
 * import from server components (metadata, the not-found catch-all route).
 *
 * `status` is `live` for every item: real data from `@academorix/api`, reads and writes (v1.0
 * ships no preview, scaffold or read-only stand-in pages). Academorix AI has no pages: it is the
 * ✨ assistant panel.
 */

export type ModuleId = "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | "M7" | "M8" | "M9" | "M10" | "M11";
export type NavStatus = "live";

export interface ModuleInfo {
  id: ModuleId;
  /** Short label as shown on chips: "M4", "M11+". */
  label: string;
  name: string;
  /** Blueprint build wave (§17). */
  wave: string;
}

/** The module table (Phase 2). */
export const MODULES: Readonly<Record<ModuleId, ModuleInfo>> = {
  M1: { id: "M1", label: "M1", name: "Structure & Seasons", wave: "Wave 1" },
  M2: { id: "M2", label: "M2", name: "Athletes", wave: "Wave 1" },
  M3: { id: "M3", label: "M3", name: "Teams & Coaching", wave: "Wave 1–2" },
  M4: { id: "M4", label: "M4", name: "Enrolment & Waitlist", wave: "Wave 1" },
  M5: { id: "M5", label: "M5", name: "Scheduling & Attendance", wave: "Wave 1–2" },
  M6: { id: "M6", label: "M6", name: "Billing & Payments", wave: "Wave 1" },
  M7: { id: "M7", label: "M7", name: "Memberships", wave: "Wave 1" },
  M8: { id: "M8", label: "M8", name: "Staff & HR", wave: "Wave 1" },
  M9: { id: "M9", label: "M9", name: "Reception & Approvals", wave: "Wave 1" },
  M10: { id: "M10", label: "M10", name: "Communication", wave: "Wave 2" },
  M11: { id: "M11", label: "M11+", name: "Wave 2–4 modules", wave: "Wave 2–4" },
};

export interface NavItem {
  /** Stable id; also the i18n key (`nav.item.<id>`). */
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
  /**
   * The module's commands (ACA-2856): the desktop app's menus, the menu bar, the Dock, ⌘K and the
   * shortcuts sheet build their items from these declarations (the command registry,
   * `components/platform/command-center/command-registry.ts`), filtered by the person's
   * server-given access. A module adds a menu item here; the desktop shell does not change.
   */
  commands?: readonly CommandDeclaration[];
}

export interface NavGroup {
  id: string;
  label: string;
  pictogram: PictogramName;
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
    label: "Overview", // i18n-ignore: English fallback, catalog key by id
    href: "/",
    pictogram: "report",
    module: "M11",
    status: "live",
    keywords: ["home", "dashboard", "kpi"],
  },
  {
    kind: "group",
    id: "academy",
    label: "Academy", // i18n-ignore: English fallback, catalog key by id
    pictogram: "venue",
    items: [
      {
        id: "structure",
        label: "Organisations & branches", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/academy/organizations`,
        pictogram: "venue",
        module: "M1",
        status: "live",
        keywords: ["org", "branch", "venue", "location"],
      },
      {
        id: "regions",
        label: "Regions", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/academy/regions`,
        pictogram: "venue",
        module: "M1",
        status: "live",
        keywords: ["currency", "tax", "vat", "timezone"],
      },
      {
        id: "seasons",
        label: "Seasons", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/academy/seasons`,
        pictogram: "schedule",
        module: "M1",
        status: "live",
        keywords: ["registration window", "age cut-off", "rollover"],
      },
      {
        id: "sports",
        label: "Sports & terminology", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/settings/sports`,
        pictogram: "sport-other",
        module: "M1",
        status: "live",
        keywords: ["sport registry", "terms", "overlay"],
      },
      {
        id: "facilities",
        label: "Facilities & resources", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/academy/facilities`,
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
      {
        id: "venue-bench",
        label: "Venue bench", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/academy/facilities/venue-bench`,
        pictogram: "venue",
        module: "M11",
        status: "live",
        keywords: ["venue", "3d", "plan", "digital twin", "shape", "developer", "bench", "checks"],
      },
      {
        id: "onboarding-funnel",
        label: "Onboarding funnel", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/reports/onboarding`,
        pictogram: "report",
        module: "M1",
        status: "live",
        keywords: ["setup", "journey", "first run", "completion", "drop-off"],
      },
    ],
  },
  {
    kind: "group",
    id: "people",
    label: "People", // i18n-ignore: English fallback, catalog key by id
    pictogram: "athlete",
    items: [
      {
        id: "athletes",
        label: "Athletes", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/people/athletes`,
        pictogram: "athlete",
        module: "M2",
        status: "live",
        keywords: ["players", "children", "kids"],
        create: { href: `${D}/people/athletes/new`, label: "New athlete" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
        commands: [
          defineCommand({
            id: "new-athlete",
            labelKey: "console.shortcuts.create",
            placement: ["file.new", "dock", "shortcuts"],
            shortcut: "create",
            permission: `${D}/people/athletes/new`,
            flag: "athletes",
            opens: `${D}/people/athletes/new`,
          }),
        ],
      },
      {
        id: "families",
        label: "Families & guardians", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/people/guardians`,
        pictogram: "guardian",
        module: "M2",
        status: "live",
        keywords: ["parents", "payer"],
      },
      {
        id: "staff",
        label: "Staff", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/people/staff`,
        pictogram: "coach",
        module: "M8",
        status: "live",
        keywords: ["hr", "employees", "reception"],
        create: { href: `${D}/people/staff/invite`, label: "Invite staff" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
      },
      {
        id: "coaches",
        label: "Coaches", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/people/coaches`,
        pictogram: "coach",
        module: "M3",
        status: "live",
        keywords: ["coaching", "assignments"],
      },
      {
        id: "staff-transfers",
        label: "Staff transfers", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/people/staff-transfers`,
        pictogram: "coach",
        module: "M8",
        status: "live",
        keywords: ["transfer", "move", "approvals", "inbox", "branch move"],
      },
      {
        id: "global-ids",
        label: "Global ID links", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/people/global-id`,
        pictogram: "athlete",
        module: "M2",
        status: "live",
        keywords: ["academorix id", "cross-academy", "link request", "consent"],
      },
      {
        id: "documents",
        label: "Documents & forms", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/people/documents`,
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
    label: "Teams", // i18n-ignore: English fallback, catalog key by id
    pictogram: "programme-team",
    items: [
      {
        id: "teams",
        label: "Teams", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/teams`,
        pictogram: "programme-team",
        module: "M3",
        status: "live",
        keywords: ["squads", "classes", "groups"],
        create: { href: `${D}/teams/new`, label: "New team" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
      },
      {
        id: "rosters",
        label: "Rosters", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/teams/rosters`,
        pictogram: "athlete",
        module: "M3",
        status: "live",
        keywords: ["captain", "capacity"],
      },
      {
        id: "trials",
        label: "Trials", // i18n-ignore: English fallback, catalog key by id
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
    label: "Enrolment", // i18n-ignore: English fallback, catalog key by id
    pictogram: "next",
    items: [
      {
        id: "registrations",
        label: "Registrations", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/enrollment/registrations`,
        pictogram: "exam",
        module: "M4",
        status: "live",
        keywords: ["sign-up", "applications"],
      },
      {
        id: "waitlist",
        label: "Waitlist", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/enrollment/waitlist`,
        pictogram: "schedule",
        module: "M4",
        status: "live",
        keywords: ["queue", "position"],
      },
      {
        id: "offers",
        label: "Offers", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/enrollment/offers`,
        pictogram: "next",
        module: "M4",
        status: "live",
        keywords: ["expiry", "accept"],
      },
      {
        id: "leads",
        label: "Leads", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/enrollment/leads`,
        pictogram: "message",
        module: "M4",
        status: "live",
        keywords: ["crm", "pipeline", "enquiry"],
        create: { href: `${D}/enrollment/leads/new`, label: "New lead" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
      },
    ],
  },
  {
    kind: "group",
    id: "schedule",
    label: "Schedule", // i18n-ignore: English fallback, catalog key by id
    pictogram: "schedule",
    items: [
      {
        id: "calendar",
        label: "Calendar", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/schedule/calendar`,
        pictogram: "schedule",
        module: "M5",
        status: "live",
        keywords: ["week", "agenda", "events"],
        create: { href: `${D}/schedule/calendar/new`, label: "New session" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
        commands: [
          defineCommand({
            id: "today",
            labelKey: "console.commands.today",
            placement: ["go", "tray", "dock"],
            shortcut: null,
            permission: `${D}/schedule/calendar`,
            flag: "schedule",
            opens: `${D}/schedule/calendar`,
          }),
        ],
      },
      {
        id: "venue",
        label: "Venue", // i18n-ignore: English fallback, catalog key by id
        // The live page: the venue as a plan or in 3D with what is on each space, now or later today.
        href: `${D}/venue`,
        pictogram: "venue",
        module: "M11",
        status: "live",
        keywords: ["venue", "live", "3d", "digital twin", "plan", "spaces", "now"],
      },
      {
        id: "vision",
        label: "Vision", // i18n-ignore: English fallback, catalog key by id
        // The Vision home (ACA-2830): camera health, the next recorded sessions and "Add a stream". Listed only while the
        // server says venue cameras are on for the academy (lib/access.ts) and the role reads camera health.
        href: `${D}/vision`,
        pictogram: "venue",
        module: "M11",
        status: "live",
        keywords: ["cameras", "add a stream", "recording", "video", "stream", "phone camera"],
      },
      {
        id: "training",
        label: "Training", // i18n-ignore: English fallback, catalog key by id
        // The schedule's list view (training sessions are schedule events).
        href: `${D}/schedule/training`,
        pictogram: "session",
        module: "M5",
        status: "live",
        keywords: ["practice", "sessions", "recurring"],
      },
      {
        id: "matches",
        label: "Matches", // i18n-ignore: English fallback, catalog key by id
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
        label: "Private sessions", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/schedule/private-sessions`,
        pictogram: "coach",
        module: "M11",
        status: "live",
        keywords: ["1-on-1", "packs", "credits"],
      },
      {
        id: "bookings",
        label: "Facility bookings", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/schedule/facility-bookings`,
        pictogram: "venue",
        module: "M11",
        status: "live",
        keywords: ["double-booking", "blackout", "hire", "hold", "rental"],
      },
      {
        id: "facility-hires",
        label: "Recurring hires", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/schedule/facility-hires`,
        pictogram: "venue",
        module: "M11",
        status: "live",
        keywords: ["block booking", "weekly hire", "deposit", "series", "rental"],
      },
    ],
  },
  {
    kind: "group",
    id: "attendance",
    label: "Attendance", // i18n-ignore: English fallback, catalog key by id
    pictogram: "attendance",
    items: [
      {
        id: "registers",
        label: "Registers", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/attendance/registers`,
        pictogram: "attendance",
        module: "M5",
        status: "live",
        keywords: ["review", "confirm", "submitted"],
      },
      {
        id: "check-in",
        label: "Check-in & credentials", // i18n-ignore: English fallback, catalog key by id
        // Gate/NFC check-in (TASKLIST 5.14, P2) isn't built: the page checks athletes in at the desk.
        href: `${D}/attendance/check-in`,
        pictogram: "attendance",
        module: "M5",
        status: "live",
        keywords: ["nfc", "rfid", "wristband", "qr", "gate"],
      },
      {
        id: "attendance-analytics",
        label: "Analytics", // i18n-ignore: English fallback, catalog key by id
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
    label: "Coach Studio", // i18n-ignore: English fallback, catalog key by id
    pictogram: "session",
    items: [
      {
        id: "studio",
        label: "Boards, plans & lineups", // i18n-ignore: English fallback, catalog key by id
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
      {
        id: "studio-season",
        label: "Season plan", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/studio/season`,
        pictogram: "session",
        module: "M11",
        status: "live",
        keywords: ["season", "periodisation", "phase", "load", "weeks", "pre-season"],
      },
      {
        id: "drills",
        label: "Drills & curriculum", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/studio/drills`,
        pictogram: "class",
        module: "M11",
        status: "live",
        keywords: ["session plan", "library", "drill library", "coach studio"],
      },
      {
        id: "curricula",
        label: "Curricula", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/studio/curricula`,
        pictogram: "class",
        module: "M11",
        status: "live",
        keywords: ["curriculum", "syllabus", "programme", "units", "session plan"],
      },
    ],
  },
  {
    kind: "group",
    id: "development",
    label: "Development", // i18n-ignore: English fallback, catalog key by id
    pictogram: "class",
    items: [
      {
        id: "development-overview",
        label: "Overview", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/overview`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["development", "skills", "trend", "kpi"],
      },
      {
        id: "progress",
        label: "Progress & skill cards", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/progress`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["rating", "belt", "grading", "card"],
      },
      {
        id: "assessments",
        label: "Assessments", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/assessments`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: ["skills", "coach notes"],
      },
      {
        id: "coach-notes",
        label: "Coach notes", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/notes`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: ["notes", "coach", "athlete", "feedback", "shared with family"],
      },
      {
        id: "performance",
        label: "Performance tests", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/performance`,
        pictogram: "sport-athletics",
        module: "M11",
        status: "live",
        keywords: ["fitness", "benchmark", "sprint"],
      },
      {
        id: "team-load",
        label: "Team load", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/team-load`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["footbar", "wearable", "gps", "distance", "sprints", "hsr", "load"],
      },
      {
        id: "footbar-suggestions",
        label: "Footbar suggestions", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/suggestions`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: ["footbar", "wearable", "rating", "approve", "pac", "sho"],
      },
      {
        id: "pathways",
        label: "Pathways & scouting", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/pathways`,
        pictogram: "next",
        module: "M11",
        status: "live",
        keywords: ["talent", "promotion", "idp"],
      },
      {
        id: "goals",
        label: "Goals", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/goals`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: ["targets", "idp", "proposals", "check-ins"],
      },
      {
        id: "gradings",
        label: "Gradings", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/development/gradings`,
        pictogram: "exam",
        module: "M11",
        status: "live",
        keywords: ["belt", "grading", "stripes", "promotion", "ready to grade"],
      },
      {
        id: "awards",
        label: "Awards & certificates", // i18n-ignore: English fallback, catalog key by id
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
    label: "Health & safeguarding", // i18n-ignore: English fallback, catalog key by id
    pictogram: "guardian",
    items: [
      {
        id: "medical",
        label: "Medical & clearances", // i18n-ignore: English fallback, catalog key by id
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
        label: "Incidents & injuries", // i18n-ignore: English fallback, catalog key by id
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
        label: "Safeguarding cases", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/health/safeguarding`,
        pictogram: "guardian",
        module: "M11",
        status: "live",
        keywords: ["child protection", "report", "dsl", "concern", "welfare"],
      },
      {
        id: "background-checks",
        label: "Staff credentials", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/health/credentials`,
        pictogram: "coach",
        module: "M11",
        status: "live",
        keywords: ["dbs", "vetting", "background check", "first aid", "licence", "verified coach"],
      },
      {
        id: "consents",
        label: "Consents", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/health/consents`,
        pictogram: "guardian",
        module: "M2",
        status: "live",
        keywords: ["photo", "medical", "transport", "video", "marketing", "consent report"],
      },
      {
        id: "access-log",
        label: "Access log", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/health/access-log`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["who viewed", "audit", "medical card", "privacy"],
      },
      {
        id: "emergency",
        label: "Emergency alerts", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/health/emergency`,
        pictogram: "message",
        module: "M11",
        status: "live",
        keywords: ["weather", "lightning", "broadcast", "roll-call", "evacuation"],
      },
      {
        id: "safety-settings",
        label: "Ratios & pickup", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/health/pickup`,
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
    label: "Competition", // i18n-ignore: English fallback, catalog key by id
    pictogram: "programme-elite",
    items: [
      {
        id: "competitions",
        label: "Competitions", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/competition/competitions`,
        pictogram: "programme-elite",
        module: "M11",
        status: "live",
        keywords: ["league", "tournament", "cup"],
      },
      {
        id: "fixtures",
        label: "Fixtures", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/competition/fixtures`,
        pictogram: "schedule",
        module: "M11",
        status: "live",
        keywords: ["round robin", "bracket"],
      },
      {
        id: "standings",
        label: "Standings", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/competition/standings`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["table", "points"],
      },
      {
        id: "ladders",
        label: "Ladders", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/competition/ladders`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["ladder", "challenge", "tennis", "squash", "box league"],
      },
      {
        id: "competition-history",
        label: "Analytics & history", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/competition/history`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["record", "win rate", "past seasons", "results"],
      },
    ],
  },
  {
    kind: "group",
    id: "finance",
    label: "Finance", // i18n-ignore: English fallback, catalog key by id
    pictogram: "payment",
    items: [
      {
        id: "finance-overview",
        label: "Finance overview", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/overview`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["p&l", "profit", "loss", "ledger", "branch"],
      },
      {
        id: "invoices",
        label: "Invoices", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/invoices`,
        pictogram: "invoice",
        module: "M6",
        status: "live",
        keywords: ["billing", "overdue", "arrears"],
        create: { href: `${D}/finance/invoices/new`, label: "New invoice" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
      },
      {
        id: "payments",
        label: "Payments", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/payments`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["receipts", "collected"],
      },
      {
        id: "payouts",
        label: "Balance and payouts", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/payouts`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["balance", "payout", "bank", "stripe", "statement", "academorix pay"],
      },
      {
        id: "memberships",
        label: "Memberships", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/memberships`,
        pictogram: "athlete",
        module: "M7",
        status: "live",
        keywords: ["subscriptions", "recurring", "pause"],
      },
      {
        id: "plans",
        label: "Membership plans", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/memberships/plans`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["sibling discount", "freeze", "dunning"],
      },
      {
        id: "pricing",
        label: "Pricing", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/pricing`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["price", "pack", "pay as you go", "credit rule", "schedule a price", "version"],
      },
      {
        id: "booking-policies",
        label: "Booking policies", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/booking-policies`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["cancellation", "no-show", "late cancel", "extras", "override"],
      },
      {
        id: "entitlements",
        label: "Entitlements", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/entitlements`,
        pictogram: "athlete",
        module: "M7",
        status: "live",
        keywords: ["sessions", "credits", "units", "adjust", "allowance", "pack"],
      },
      {
        id: "exceptions",
        label: "Exceptions", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/exceptions`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["extra session", "waive", "approve", "offline conflict", "unresolved"],
      },
      {
        id: "expenses",
        label: "Expenses", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/expenses`,
        pictogram: "invoice",
        module: "M11",
        status: "live",
        keywords: ["costs", "receipts", "rent", "vendors", "vat", "reimbursement", "recurring"],
      },
      {
        id: "payroll",
        label: "Payroll", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/payroll`,
        pictogram: "payment",
        module: "M11",
        status: "live",
        keywords: ["pay rates", "bonuses", "payslip", "wps", "salary", "commission"],
      },
    ],
  },
  {
    kind: "group",
    id: "commerce",
    label: "Commerce", // i18n-ignore: English fallback, catalog key by id
    pictogram: "invoice",
    items: [
      {
        id: "orders",
        label: "Orders", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/orders`,
        pictogram: "invoice",
        module: "M6",
        status: "live",
        keywords: ["checkout", "sale", "kit", "camp", "session pack", "membership"],
      },
      {
        id: "shop",
        label: "Shop", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/orders/shop`,
        pictogram: "invoice",
        module: "M6",
        status: "live",
        keywords: ["kit", "products", "merchandise", "store", "sizes", "catalogue"],
      },
      {
        id: "commerce-refunds",
        label: "Refunds", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/refunds`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["approval", "credit note", "four eyes"],
      },
      {
        id: "returns",
        label: "Returns", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/returns`,
        pictogram: "invoice",
        module: "M6",
        status: "live",
        keywords: ["kit return", "exchange", "size"],
      },
      {
        id: "disputes",
        label: "Disputes", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/disputes`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["chargeback", "evidence", "stripe"],
      },
      {
        id: "cases",
        label: "Resolution cases", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/cases`,
        pictogram: "message",
        module: "M6",
        status: "live",
        keywords: ["complaint", "sla", "support", "ticket"],
      },
      {
        id: "wallets",
        label: "Wallets", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/wallets`,
        pictogram: "payment",
        module: "M6",
        status: "live",
        keywords: ["credit", "make-up", "ledger", "adjustment"],
      },
      {
        id: "discounts",
        label: "Discounts & promo codes", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/discounts`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["promo", "coupon", "code", "voucher"],
      },
      {
        id: "payment-plans",
        label: "Instalment plans", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/commerce/payment-plans`,
        pictogram: "schedule",
        module: "M7",
        status: "live",
        keywords: ["instalments", "installments", "dunning", "overdue"],
      },
      {
        id: "schools",
        label: "Schools that pay", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/finance/schools`,
        pictogram: "invoice",
        module: "M7",
        status: "live",
        keywords: ["school", "purchase order", "split billing", "sponsor", "b2b"],
      },
    ],
  },
  {
    kind: "group",
    id: "front-desk",
    label: "Front desk", // i18n-ignore: English fallback, catalog key by id
    pictogram: "venue",
    items: [
      {
        id: "reception",
        label: "Reception", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/front-desk`,
        pictogram: "venue",
        module: "M9",
        status: "live",
        keywords: ["walk-in", "desk", "check-in", "arrivals", "pickup", "lookup"],
        commands: [
          defineCommand({
            id: "reception",
            labelKey: "nav.item.reception",
            placement: ["go", "dock"],
            shortcut: null,
            permission: `${D}/front-desk`,
            flag: "frontDesk",
            opens: `${D}/front-desk`,
          }),
        ],
      },
      {
        id: "visitors",
        label: "Visitors & day passes", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/front-desk/visitors`,
        pictogram: "guardian",
        module: "M9",
        status: "live",
        keywords: ["day pass", "guest", "visitor log", "badge", "escort", "contractor"],
      },
      {
        id: "approvals",
        label: "Approvals", // i18n-ignore: English fallback, catalog key by id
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
    label: "Communication", // i18n-ignore: English fallback, catalog key by id
    pictogram: "message",
    items: [
      {
        id: "announcements",
        label: "Announcements", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/communication/announcements`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["news", "notice"],
      },
      {
        id: "messages",
        label: "Messages", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/communication/messages`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["chat", "threads", "inbox"],
      },
      {
        id: "community",
        label: "Community", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/communication/community`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["feed", "posts", "stories", "live", "moderation", "photos", "comments"],
      },
      {
        // ACA-893: consented photos the academy holds; owners and admins (media.manage).
        id: "media-library",
        label: "Media library", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/communication/media`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["photos", "images", "media", "gallery", "consent", "take down"],
      },
      {
        id: "templates",
        label: "Notification settings", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/settings/notifications`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["push", "email", "sms", "whatsapp", "templates", "quiet hours", "digest"],
      },
      {
        id: "notification-templates",
        label: "Notification templates", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/communication/notifications/templates`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["templates", "email", "sms", "push", "in-app", "catalogue"],
      },
      {
        id: "delivery-log",
        label: "Delivery log", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/communication/notifications/log`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["notifications", "bounced", "failed", "retry", "email", "push"],
      },
    ],
  },
  {
    // Workforce (ACA-937, R1-113): duty tasks, opening and closing checklists, task templates and
    // hours to pay. Only `workforce.view` / `workforce.manage` open /workforce; behind the module flag.
    kind: "group",
    id: "workforce",
    label: "Workforce", // i18n-ignore: English fallback, catalog key by id
    pictogram: "coach",
    items: [
      {
        id: "workforce-overview",
        label: "Overview", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/workforce`,
        pictogram: "report",
        module: "M8",
        status: "live",
        keywords: ["workforce", "hours", "hours to pay", "overtime", "rota", "staff"],
      },
      {
        id: "workforce-rota",
        label: "Duty rota", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/workforce/rota`,
        pictogram: "schedule",
        module: "M8",
        status: "live",
        keywords: ["rota", "shifts", "duty", "who is on", "plan", "publish"],
      },
      {
        id: "workforce-open-shifts",
        label: "Open shifts", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/workforce/open-shifts`,
        pictogram: "schedule",
        module: "M8",
        status: "live",
        keywords: ["open shifts", "cover", "unfilled", "rota", "assign"],
      },
      {
        id: "workforce-shift-templates",
        label: "Shift templates", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/workforce/shift-templates`,
        pictogram: "class",
        module: "M8",
        status: "live",
        keywords: ["shift template", "rota", "week", "pattern", "build"],
      },
      {
        id: "workforce-tasks",
        label: "Tasks today", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/workforce/tasks`,
        pictogram: "schedule",
        module: "M8",
        status: "live",
        keywords: ["tasks", "duty", "to do", "shift"],
      },
      {
        id: "workforce-checklists",
        label: "Opening and closing", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/workforce/checklists`,
        pictogram: "attendance",
        module: "M8",
        status: "live",
        keywords: ["checklist", "opening", "closing", "venue"],
      },
      {
        id: "workforce-templates",
        label: "Task templates", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/workforce/templates`,
        pictogram: "class",
        module: "M8",
        status: "live",
        keywords: ["template", "checklist", "tasks", "opening", "closing"],
      },
    ],
  },
  {
    // Promotional messages (spec 048), kept apart from operational Communication (1.1, 1.2).
    // Only `marketing.view` opens /marketing — the group hides when no item is allowed (1.4).
    kind: "group",
    id: "marketing",
    label: "Marketing", // i18n-ignore: English fallback, catalog key by id
    pictogram: "message",
    items: [
      {
        id: "marketing-overview",
        label: "Overview", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["marketing", "overview", "results", "at a glance"],
      },
      {
        id: "marketing-campaigns",
        label: "Campaigns", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/campaigns`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["campaign", "promotion", "newsletter", "email", "sms", "single send"],
        create: { href: `${D}/marketing/campaigns/new`, label: "New campaign" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
      },
      {
        id: "marketing-automations",
        label: "Automations", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/automations`,
        pictogram: "schedule",
        module: "M10",
        status: "live",
        keywords: ["trigger", "drip", "journey", "welcome", "wait"],
      },
      {
        id: "marketing-audiences",
        label: "Audiences", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/audiences`,
        pictogram: "guardian",
        module: "M10",
        status: "live",
        keywords: ["segment", "list", "recipients", "consent"],
      },
      {
        id: "marketing-templates",
        label: "Templates", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/templates`,
        pictogram: "class",
        module: "M10",
        status: "live",
        keywords: ["copy", "personalisation", "content"],
      },
      {
        // Showcase (spec 059): pieces made from consented media, behind the `showcase` flag.
        id: "showcase",
        label: "Showcase", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/showcase`,
        pictogram: "message",
        module: "M10",
        status: "live",
        keywords: ["studio", "collage", "photo set", "clip", "poster", "render", "piece"],
      },
      {
        id: "showcase-renders",
        label: "Renders", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/showcase/renders`,
        pictogram: "schedule",
        module: "M10",
        status: "live",
        keywords: ["render", "queue", "showcase"],
      },
      {
        id: "marketing-reports",
        label: "Reports", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/reports`,
        pictogram: "report",
        module: "M10",
        status: "live",
        keywords: ["opens", "clicks", "unsubscribes", "csv", "sms units"],
      },
      {
        id: "marketing-referrals",
        label: "Referrals", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/referrals`,
        pictogram: "guardian",
        module: "M10",
        status: "live",
        keywords: ["referral", "invite", "refer a friend", "free month", "reward"],
      },
      {
        id: "marketing-consent",
        label: "Consent ledger", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/consent`,
        pictogram: "report",
        module: "M10",
        status: "live",
        keywords: ["consent", "opt in", "opt out", "unsubscribe", "ledger", "gdpr"],
      },
      {
        id: "marketing-short-links",
        label: "Short links", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/short-links`,
        pictogram: "report",
        module: "M10",
        status: "live",
        keywords: ["short link", "qr", "qr code", "poster", "utm", "scans"],
      },
      {
        id: "marketing-ads",
        label: "Ads", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/ads`,
        pictogram: "report",
        module: "M10",
        status: "live",
        keywords: ["ads", "boost", "meta", "facebook", "instagram", "advert", "ad account"],
        create: { href: `${D}/marketing/ads/new`, label: "New boost" }, // i18n-ignore: English fallback, catalog key nav.create.<id>
      },
      {
        id: "marketing-in-app",
        label: "In-app messages", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/in-app`,
        pictogram: "report",
        module: "M10",
        status: "live",
        keywords: ["in-app", "banner", "pop-up", "popup", "inbox card", "website bar"],
      },
      {
        id: "marketing-settings",
        label: "Settings", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/marketing/settings`,
        pictogram: "exam",
        module: "M10",
        status: "live",
        keywords: ["quiet hours", "frequency cap", "approval", "consent text", "sms provider"],
      },
    ],
  },
  {
    kind: "group",
    id: "reports-group",
    label: "Reports & exports", // i18n-ignore: English fallback, catalog key by id
    pictogram: "report",
    items: [
      {
        id: "reports",
        label: "Overview", // i18n-ignore: English fallback, catalog key by id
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
      // The Reports page's tabs (`?tab=`): currentNavItem matches the query (row 12.35).
      {
        id: "reports-library",
        label: "All reports", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/reports?tab=reports`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["catalog", "library", "report"],
      },
      {
        id: "reports-saved",
        label: "Saved views", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/reports?tab=saved`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["saved", "favourite", "view"],
      },
      {
        id: "reports-schedules",
        label: "Schedules", // i18n-ignore: English fallback, catalog key by id
        href: `${D}/reports?tab=schedules`,
        pictogram: "report",
        module: "M11",
        status: "live",
        keywords: ["scheduled report", "email", "weekly", "monthly"],
      },
    ],
  },
  {
    kind: "link",
    id: "settings",
    label: "Settings", // i18n-ignore: English fallback, catalog key by id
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
    // The app menu's Settings… stays the desktop shell's own item; this command is ⌘K's and the sheet's.
    commands: [
      defineCommand({
        id: "settings",
        labelKey: "console.shortcuts.preferences",
        placement: ["launcher", "shortcuts"],
        shortcut: "preferences",
        permission: null,
        flag: null,
      }),
    ],
  },
];

/**
 * Nav ids key the sidebar's React Aria collection (group AND item ids share one key
 * space) and the Refine resources. A duplicate — a group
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

/** Whether every `key=value` of an item's query (`?tab=saved`) holds in `search`. */
const queryHolds = (query: string, search: string) => {
  const have = new URLSearchParams(search);
  return [...new URLSearchParams(query)].every(([k, v]) => have.get(k) === v);
};

/**
 * The nav item whose route is the longest prefix of `pathname`. An item with a query (a page's
 * tab, `/reports?tab=saved`) matches only its own path with that query in `search`.
 */
export function currentNavItem(pathname: string, search = "") {
  let best: (typeof NAV_ITEMS)[number] | undefined;
  for (const item of NAV_ITEMS) {
    const [path = "", query] = item.href.split("?");
    const hit = query
      ? pathname === path && queryHolds(query, search)
      : path === "/"
        ? pathname === "/"
        : pathname === path || pathname.startsWith(`${path}/`);
    if (hit && (!best || item.href.length > best.href.length)) best = item;
  }
  return best;
}

/** The group id holding the current route (to auto-expand it). */
export function groupOf(itemId: string): string | null {
  for (const e of NAV) if (e.kind === "group" && e.items.some((i) => i.id === itemId)) return e.id;
  return null;
}

/**
 * Page-type classification (spec 051 §2): not every nav item is a CRUD page.
 *   crud           Header → KPI group → ActionBar → table → drawer detail (the default)
 *   workspace      operational surfaces with richer interaction (calendar, registers, front desk)
 *   focused        a full application in focused mode (Coach Studio)
 *   control-plane  platform capabilities, not business CRUD (settings, reports, logs)
 */
export type PageType = "crud" | "workspace" | "focused" | "control-plane";

/** Every nav id that is NOT a CRUD page; anything unlisted is `crud`. */
export const PAGE_TYPES: Readonly<Record<string, Exclude<PageType, "crud">>> = {
  overview: "workspace",
  calendar: "workspace",
  registers: "workspace",
  fixtures: "workspace",
  "finance-overview": "workspace",
  reception: "workspace",
  studio: "focused",
  reports: "control-plane",
  "reports-library": "control-plane",
  "reports-saved": "control-plane",
  "reports-schedules": "control-plane",
  settings: "control-plane",
  "access-log": "control-plane",
  "delivery-log": "control-plane",
};

export const pageTypeOf = (navId: string): PageType => PAGE_TYPES[navId] ?? "crud";

export const moduleLabel = (m: ModuleId) => MODULES[m].label;
/** Tooltip copy for a gated write: "Available in M4". */
export const availableIn = (m: ModuleId) => `Available in ${MODULES[m].label}`;

/*
 * The section layer (console revamp R1-04, plan 6.1 and 6.2). Release 1 regroups the rail and keeps
 * every address: a section lists existing item ids. Each page on the rail is one item (the hub);
 * the items listed as its `tabs` are its tab row, and they belong to the same section. The three
 * Grouped labels hold the sections. A destination sits in exactly one section; `nav.test.ts` proves it.
 *
 * Workforce is one People page (ACA-1364): its overview is the hub and the rota, tasks, opening and
 * closing and templates are its tabs, listed only while the workforce module is on and the person
 * holds `workforce.view` / `workforce.manage` (`workforce-rail.test.ts`). Inventory has no pages yet,
 * so it has no section (owner, 16 Nov: a section is one entry here when it ships). Analytics has no
 * page yet either: it stays hidden until one is listed.
 */

/** The three labels of the Grouped rail (`console.rail.label.<id>`). */
export type RailLabelId = "today" | "people-teams" | "business";

export const RAIL_LABELS: readonly { id: RailLabelId; label: string }[] = [
  { id: "today", label: "Today" }, // i18n-ignore: English fallback, catalog key console.rail.label.<id>
  { id: "people-teams", label: "People and teams" }, // i18n-ignore: English fallback, catalog key console.rail.label.<id>
  { id: "business", label: "Business" }, // i18n-ignore: English fallback, catalog key console.rail.label.<id>
];

/** One page on the rail: the hub item and the items that are its tabs. */
export interface NavSectionPage {
  id: string;
  tabs?: readonly string[];
}

export interface NavSection {
  /** Stable id; the i18n key is `nav.section.<id>`. */
  id: string;
  label: string;
  /** The Grouped label that holds the section; null = not on the rail (the Settings window). */
  rail: RailLabelId | null;
  pictogram: PictogramName | UiPictogramName;
  pages: readonly NavSectionPage[];
}

/* i18n-ignore: English fallbacks below, catalog key nav.section.<id> */
export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: "home",
    label: "Home", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "today",
    pictogram: "ui-home",
    pages: [{ id: "overview" }],
  },
  {
    id: "schedule",
    label: "Schedule", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "today",
    pictogram: "schedule",
    pages: [
      { id: "calendar" },
      { id: "venue" },
      { id: "vision" },
      { id: "training" },
      { id: "matches" },
      { id: "private-sessions" },
      { id: "bookings", tabs: ["facility-hires", "facilities", "venue-bench"] },
    ],
  },
  {
    id: "attendance",
    label: "Attendance", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "today",
    pictogram: "attendance",
    pages: [
      { id: "registers", tabs: ["emergency"] },
      { id: "check-in", tabs: ["reception", "approvals", "safety-settings"] },
      { id: "visitors" },
      { id: "attendance-analytics" },
    ],
  },
  {
    id: "people",
    label: "People", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "people-teams",
    pictogram: "athlete",
    pages: [
      { id: "athletes", tabs: ["global-ids"] },
      { id: "families" },
      { id: "staff", tabs: ["coaches", "staff-transfers", "background-checks"] },
      {
        id: "workforce-overview",
        tabs: [
          "workforce-rota",
          "workforce-open-shifts",
          "workforce-shift-templates",
          "workforce-tasks",
          "workforce-checklists",
          "workforce-templates",
        ],
      },
      { id: "documents" },
      { id: "medical", tabs: ["injuries"] },
      { id: "consents", tabs: ["access-log"] },
      { id: "incidents" },
    ],
  },
  {
    id: "teams",
    label: "Teams", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "people-teams",
    pictogram: "programme-team",
    pages: [
      { id: "teams", tabs: ["rosters"] },
      { id: "trials" },
      // Coach Studio (StudioMap2): the drill library and curricula are its pages.
      { id: "studio", tabs: ["drills", "curricula"] },
      // R1-89: the season plan beside Coach Studio.
      { id: "studio-season" },
      {
        id: "development-overview",
        tabs: [
          "progress",
          "performance",
          "team-load",
          "footbar-suggestions",
          "pathways",
          "goals",
          "gradings",
          "awards",
        ],
      },
      { id: "assessments" },
      { id: "coach-notes" },
      { id: "competitions", tabs: ["fixtures", "standings", "ladders", "competition-history"] },
    ],
  },
  {
    id: "enrollment",
    label: "Enrolment", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "people-teams",
    pictogram: "class",
    pages: [{ id: "registrations" }, { id: "waitlist" }, { id: "offers" }, { id: "leads" }],
  },
  {
    id: "money",
    label: "Money", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "business",
    pictogram: "payment",
    pages: [
      { id: "finance-overview" },
      { id: "invoices", tabs: ["payment-plans", "schools"] },
      { id: "payments", tabs: ["payouts", "wallets", "exceptions"] },
      { id: "memberships", tabs: ["plans", "entitlements"] },
      { id: "pricing", tabs: ["discounts", "booking-policies"] },
      { id: "orders", tabs: ["commerce-refunds", "returns", "disputes", "cases"] },
      { id: "shop" },
      { id: "expenses" },
      { id: "payroll" },
    ],
  },
  {
    id: "messages",
    label: "Messages", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "business",
    pictogram: "message",
    pages: [
      { id: "announcements" },
      { id: "messages" },
      { id: "community" },
      { id: "notification-templates" },
      { id: "delivery-log" },
    ],
  },
  {
    id: "marketing",
    label: "Marketing", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "business",
    pictogram: "programme-community",
    pages: [
      // R1-95: the overview is the section's first page (review: every destination in one section).
      { id: "marketing-overview" },
      {
        id: "marketing-campaigns",
        tabs: [
          "marketing-automations",
          "marketing-audiences",
          "marketing-referrals",
          "marketing-consent",
          "marketing-short-links",
          "marketing-ads",
          "marketing-in-app",
          "marketing-reports",
        ],
      },
      { id: "marketing-templates" },
      { id: "showcase", tabs: ["showcase-renders"] },
    ],
  },
  {
    id: "analytics",
    label: "Analytics", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "business",
    pictogram: "ui-progress",
    pages: [],
  },
  {
    id: "reports",
    label: "Reports", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: "business",
    pictogram: "report",
    pages: [
      {
        id: "reports",
        tabs: ["reports-library", "reports-saved", "reports-schedules", "onboarding-funnel"],
      },
    ],
  },
  {
    // The Settings window (plan 6.3): reached from the account menu, not from the three labels.
    id: "settings",
    label: "Settings", // i18n-ignore: English fallback, catalog key nav.section.<id>
    rail: null,
    pictogram: "ui-sliders",
    pages: [
      {
        id: "settings",
        tabs: ["structure", "regions", "seasons", "sports", "templates", "marketing-settings"],
      },
    ],
  },
];

/** Every item id a section holds: its pages and their tabs. */
export const sectionItemIds = (s: NavSection): readonly string[] =>
  s.pages.flatMap((p) => [p.id, ...(p.tabs ?? [])]);

const sectionByItem = new Map<string, NavSection>(
  NAV_SECTIONS.flatMap((s) => sectionItemIds(s).map((id) => [id, s] as const)),
);
const pageByItem = new Map<string, NavSectionPage>(
  NAV_SECTIONS.flatMap((s) =>
    s.pages.flatMap((p) => [p.id, ...(p.tabs ?? [])].map((id) => [id, p] as const)),
  ),
);

/** The section that holds an item (a page or one of its tabs). */
export const sectionOf = (itemId: string): NavSection | undefined => sectionByItem.get(itemId);

/** The rail page an item sits under: the item itself when it is a page, its hub when it is a tab. */
export const railPageOf = (itemId: string): NavSectionPage | undefined => pageByItem.get(itemId);
