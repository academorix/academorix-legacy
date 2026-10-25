import type { ArrivalState } from "@academorix/domain";

/*
 * The front-desk Desk workspace (owner decision 2026-10-25): who lands on it, which console
 * routes still open for a desk-only person (inside the Desk frame), and today's alerts. Pure, so
 * `scripts/desk-model.test.mjs` imports it. Persona is presentation: the server still answers
 * every read and write.
 */

export const DESK_HOME = "/desk";

/**
 * Where a desk-only person may still go. Each is a flow the Desk hands off to (a visitor, a day
 * pass, an approval, an order to take payment on, a new family, a walk-in trial) or their own
 * account; everything else sends them back to the Desk.
 */
export const DESK_PATHS: readonly string[] = [
  DESK_HOME,
  "/front-desk",
  "/attendance/check-in",
  "/people/athletes",
  "/commerce/orders",
  "/enrollment/leads",
  "/enrollment/registrations",
  "/me",
  "/help",
  "/r",
];

/** `none`: not front desk · `desk`: front desk only · `mixed`: front desk plus another console role. */
export type DeskPersona = "none" | "desk" | "mixed";

/** A head coach opens the console as a coach (identity `consoleRoleOf`). */
const ALIASES: Readonly<Record<string, string>> = { head_coach: "coach" };

/** The console roles a session holds (its console role and every grant), from `consoleRoleKeys`. */
export function heldConsoleRoles(
  me:
    | {
        consoleRole: string | null;
        grants: readonly { role: string; expiresAt?: string | null }[];
      }
    | null
    | undefined,
  consoleRoleKeys: readonly string[],
  now = Date.now(),
): string[] {
  if (!me) return [];
  // An expired time-boxed grant no longer counts (it must not untrap a desk-only person).
  const live = me.grants.filter((g) => !g.expiresAt || Date.parse(g.expiresAt) > now);
  const roles = [me.consoleRole, ...live.map((g) => g.role)]
    .filter((r): r is string => !!r)
    .map((r) => ALIASES[r] ?? r)
    .filter((r) => consoleRoleKeys.includes(r));
  return [...new Set(roles)];
}

export function deskPersona(roles: readonly string[]): DeskPersona {
  if (!roles.includes("front_desk")) return "none";
  return roles.some((r) => r !== "front_desk") ? "mixed" : "desk";
}

const under = (path: string, base: string) =>
  base === "/" ? path === "/" : path === base || path.startsWith(`${base}/`);

export const inDesk = (pathname: string) => DESK_PATHS.some((p) => under(pathname, p));

/**
 * Where to send this path, or null to stay. Front desk lands on the Desk; a desk-only person
 * never sees the rest of the console. Someone who also holds another role reaches the full
 * console through "Open full console" (`wantsFull`, per tab).
 */
export function deskRedirect(
  pathname: string,
  persona: DeskPersona,
  wantsFull: boolean,
): string | null {
  if (persona === "none") return null;
  if (pathname === "/" && (persona === "desk" || !wantsFull)) return DESK_HOME;
  if (persona === "desk" && !inDesk(pathname)) return DESK_HOME;
  return null;
}

/** The Desk frame (no sidebar) for /desk itself, and for every desk route of a desk-only person. */
export function usesDeskShell(pathname: string, persona: DeskPersona): boolean {
  return under(pathname, DESK_HOME) || (persona === "desk" && inDesk(pathname));
}

// --- today's alerts -------------------------------------------------------------------------------

interface BoardLike {
  sessions: readonly {
    title: string;
    phase: string;
    cancelled: boolean;
    arrivals: readonly {
      athleteId: string;
      name: string;
      state: ArrivalState;
      pickupList: readonly unknown[];
    }[];
  }[];
  visitorAlerts: number;
}

export type DeskAlertKind = "latePickup" | "noPickupPeople" | "visitorUnescorted" | "overdue";

export interface DeskAlert {
  kind: DeskAlertKind;
  count: number;
  /** Who, for the people alerts (athlete names, first few). */
  names: readonly string[];
}

const ON_SITE: readonly ArrivalState[] = ["arrived", "checked_in", "in_session", "done"];
const SHOWN = 5;

/**
 * What needs the desk now: children still here after their session ended, children today with
 * nobody approved to collect them, visitors near minors without an escort, overdue invoices.
 * Only non-zero alerts, most urgent first.
 */
export function deskAlerts(board: BoardLike | undefined, overdueInvoices: number): DeskAlert[] {
  const late = new Map<string, string>();
  const noPickup = new Map<string, string>();
  for (const s of board?.sessions ?? []) {
    if (s.cancelled) continue;
    for (const a of s.arrivals) {
      if (s.phase === "finished" && ON_SITE.includes(a.state)) late.set(a.athleteId, a.name);
      if (a.pickupList.length === 0 && a.state !== "picked_up" && a.state !== "not_coming")
        noPickup.set(a.athleteId, a.name);
    }
  }
  const people = (kind: DeskAlertKind, m: Map<string, string>): DeskAlert => ({
    kind,
    count: m.size,
    names: [...m.values()].slice(0, SHOWN),
  });
  const all: DeskAlert[] = [
    people("latePickup", late),
    { kind: "visitorUnescorted", count: board?.visitorAlerts ?? 0, names: [] },
    people("noPickupPeople", noPickup),
    { kind: "overdue", count: overdueInvoices, names: [] },
  ];
  return all.filter((a) => a.count > 0);
}
