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
  // Coach-reachable areas (their teams).
  { id: "schedule", what: "the schedule", paths: ["/schedule"], anyOf: [W, "attendance.view"] },
  // Facility bookings are an academy-wide calendar.
  { id: "bookings", what: "facility bookings", paths: ["/schedule/bookings"], anyOf: [W] },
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
  // Athletes: coaches read their teams' athletes; registering, importing and transfers
  // are front-desk work.
  { id: "athletes", what: "athletes", paths: ["/athletes"], anyOf: [W, "athletes.view"] },
  {
    id: "athletes-admin",
    what: "athlete registration",
    paths: ["/athletes/new", "/athletes/import", "/athletes/*/transfer"],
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
  { id: "studio", what: "Coach Studio", paths: ["/studio"], anyOf: [W, "studio.use"] },
  { id: "messages", what: "messages", paths: ["/messages"], anyOf: [W, "messages.send"] },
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
