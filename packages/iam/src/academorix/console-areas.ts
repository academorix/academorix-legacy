import type { AcademorixPermission } from "./permissions";

/*
 * Which console areas a role may open. Every console role except the coach holds
 * `console.workspace` (the whole academy workspace, as before); a coach reaches only the
 * areas one of their own permissions covers — and those permissions are conditioned on
 * their teams, so the data stays inside them.
 *
 * Deliberately NOT in any coach-reachable area: finance, commerce, payroll, billing,
 * settings (their own profile is /me, outside settings), CRM / enrollment, front desk, safeguarding cases
 * and medical records beyond clearance status. A new route defaults to workspace-only
 * (fail closed for coaches) until an area here names it.
 */

export interface ConsoleArea {
  id: string;
  /** "Your role can't see {what}." */
  what: string;
  /** Path prefixes (segment-aware: "/teams" matches "/teams" and "/teams/rosters"). */
  paths: readonly string[];
  /** Any one of these, held on at least one grant (conditions allowed), opens the area. */
  anyOf: readonly AcademorixPermission[];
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
  // Record links (/r/ATH-000123, scanned QR codes): a redirect; the record's own area decides.
  { id: "record-link", what: "this record", paths: ["/r"], anyOf: ["console.access"] },
  // Coach-reachable areas (their teams).
  { id: "schedule", what: "the schedule", paths: ["/schedule"], anyOf: [W, "attendance.view"] },
  // Facility bookings are an academy-wide calendar.
  { id: "bookings", what: "facility bookings", paths: ["/schedule/facility-bookings"], anyOf: [W] },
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
  { id: "regions", what: "regions", paths: ["/academy/regions"], anyOf: [W] },
  { id: "memberships", what: "memberships", paths: ["/finance/memberships"], anyOf: [W] },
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
  { id: "studio", what: "Coach Studio", paths: ["/studio"], anyOf: [W, "studio.use"] },
  { id: "messages", what: "messages", paths: ["/messages"], anyOf: [W, "messages.send"] },
  // Marketing is never implied by the workspace: only `marketing.view` opens it (048 1.4).
  { id: "marketing", what: "marketing", paths: ["/marketing"], anyOf: ["marketing.view"] },
  {
    id: "fixtures",
    what: "fixtures",
    paths: ["/competition/fixtures"],
    anyOf: [W, "competitions.results.enter"],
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

/** The most specific area for a path, or null (workspace-only). */
export function consoleAreaFor(pathname: string): ConsoleArea | null {
  const clean = pathname.split(/[?#]/)[0] || "/";
  let best: ConsoleArea | null = null;
  let bestLen = 0;
  for (const area of CONSOLE_AREAS)
    for (const pattern of area.paths) {
      const len = matchLength(pattern, clean);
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
  return area.anyOf.some(holds);
}
