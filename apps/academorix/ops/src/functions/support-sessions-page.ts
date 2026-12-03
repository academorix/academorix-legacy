/*
 * Ops > Support sessions (board OpsSupport, ACA-2638, ported by ACA-3951): the page model behind the sessions table,
 * "Start a session" and "What the academy sees". Pure. Every decision is the server's: whether a
 * session may start (`canStart`, the `support.opsSessions` flag and the `support` role), how long it
 * runs (never past the grant) and which pages are redacted. This only picks what to show.
 */

/** The lengths an operator picks (minutes), as the server allows them. Written out, not computed. */
export type SessionMinutes = 30 | 60 | 240;
export const SESSION_MINUTES = [30, 60, 240] as const satisfies readonly SessionMinutes[];

/** The length the start dialog offers first (board: "Start a 1 hour session"). */
export const DEFAULT_SESSION_MINUTES: SessionMinutes = 60;

export type SessionState = "active" | "ended" | "expired";

export interface SessionLike {
  state: SessionState;
  expiresAt: string;
  tenantName: string | null;
  operatorName: string;
  memberName: string;
  reason: string | null;
}

export interface GrantLike {
  id: string;
  tenantName: string | null;
  impersonatedName: string;
  grantorName: string;
  special: boolean;
  expiresAt: string;
}

/** The chip tone of a session's state; the chip's words still say it. */
export function stateTone(state: SessionState): "success" | "default" | "warning" {
  return state === "active" ? "success" : state === "expired" ? "warning" : "default";
}

/** "2 sessions open now" and when the soonest one ends. */
export function openSessions(
  sessions: readonly SessionLike[],
  now: number,
): { open: number; nextEndsAt: string | null } {
  let open = 0;
  let next: string | null = null;
  for (const s of sessions) {
    const end = Date.parse(s.expiresAt);
    if (s.state !== "active" || Number.isNaN(end) || end <= now) continue;
    open += 1;
    if (next === null || end < Date.parse(next)) next = s.expiresAt;
  }
  return { open, nextEndsAt: next };
}

/** The grants a session can start under: not yet ended at `now`, by academy name. */
export function startableGrants<G extends GrantLike>(grants: readonly G[], now: number): G[] {
  return grants
    .filter((g) => {
      const end = Date.parse(g.expiresAt);
      return !Number.isNaN(end) && end > now;
    })
    .sort((a, b) =>
      (a.tenantName ?? a.impersonatedName).localeCompare(b.tenantName ?? b.impersonatedName),
    );
}

/**
 * When a session started at `now` for `minutes` ends, and whether the grant cuts it short (the
 * dialog then says it ends with the grant). The server applies the same rule.
 */
export function sessionEnd(
  minutes: SessionMinutes,
  grantExpiresAt: string,
  now: number,
): { endsAt: string; cutByGrant: boolean } {
  const wanted = now + minutes * 60_000;
  const grantEnd = Date.parse(grantExpiresAt);
  return grantEnd < wanted
    ? { endsAt: new Date(grantEnd).toISOString(), cutByGrant: true }
    : { endsAt: new Date(wanted).toISOString(), cutByGrant: false };
}

/**
 * Where the operator continues a session they started: the console's operator view, which asks
 * the server for the member's token in that tab. The address names the session only; it is not a
 * credential (continuing needs the operator's own sign-in and a fresh second factor).
 */
export function continueLink(consoleOrigin: string | null, sessionId: string): string | null {
  if (!consoleOrigin || !/^ims_[A-Za-z0-9_-]+$/.test(sessionId)) return null;
  return `${consoleOrigin}/operator?session=${encodeURIComponent(sessionId)}`;
}

/** Whether a session matches the search box (academy, operator, member, reason). */
export function sessionMatches(query: string, s: SessionLike): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [s.tenantName, s.operatorName, s.memberName, s.reason].some(
    (v) => !!v && v.toLowerCase().includes(q),
  );
}

/** Save `csv` as a file in the browser (the server already recorded the export). */
export function downloadCsv(csv: string, fileName: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.click();
  URL.revokeObjectURL(url);
}
