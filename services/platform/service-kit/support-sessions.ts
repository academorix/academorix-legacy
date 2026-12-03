/**
 * Support sessions seen from Ops (ACA-2638, board OpsSupport): the pure rules behind the sessions
 * list, "Start a session" and "Export the log". No I/O: support's `ops-sessions.action.ts` does the reads
 * and writes and passes rows in.
 *
 * An Impersonation Session is still opened only under a Support Grant the member or academy owner
 * gave (spec 046). Starting one from Ops adds a length (30 minutes, 1 hour or 4 hours, never past
 * the grant) and a reason the owner reads in the academy's audit log.
 *
 * HIGH (FIG-88, 30 Nov): starting a session from Ops, continuing it in the console and exporting
 * the log are behind the platform flag `support.opsSessions`, OFF in production until Lukas's test
 * track has walked them; on in development and staging.
 *
 * @module
 */
import { csvCell } from "@academorix/domain";

/** The platform flag that turns Start a session, continue and Export the log on (off in production). */
export const OPS_SESSIONS_FLAG = "support.opsSessions";

/** The lengths an operator may pick when starting a session from Ops (board: 30 min, 1 h, 4 h). */
export const SESSION_MINUTES = [30, 60, 240] as const;

/** One of {@link SESSION_MINUTES}. */
export type SessionMinutes = (typeof SESSION_MINUTES)[number];

/** How far back the sessions list and the export reach. */
export const SESSION_LOG_DAYS = 30;

/** The most rows the sessions list and the export answer. */
export const SESSION_LOG_LIMIT = 500;

/** The most pages the "What the academy sees" preview lists for one session. */
export const SESSION_PAGES_LIMIT = 200;

/**
 * Whether `n` is a length an operator may pick.
 *
 * @param n - the asked length in minutes
 * @returns true for 30, 60 or 240
 */
export function isSessionMinutes(n: unknown): n is SessionMinutes {
  return typeof n === "number" && (SESSION_MINUTES as readonly number[]).includes(n);
}

/**
 * When a session started now for `minutes` ends: never after the grant it runs under.
 *
 * @param now - the start
 * @param minutes - the picked length
 * @param grantExpiresAt - when the grant ends
 * @returns the earlier of now + minutes and the grant's end
 */
export function sessionEndsAt(now: Date, minutes: SessionMinutes, grantExpiresAt: Date): Date {
  return new Date(Math.min(now.getTime() + minutes * 60_000, grantExpiresAt.getTime()));
}

/** What the sessions table shows: Active, Ended (someone ended it) or Expired (its time ran out). */
export type SessionState = "active" | "ended" | "expired";

/** The stored facts {@link sessionState} reads. */
export interface SessionFacts {
  /** `active` | `ended` | `failed` (impersonation_sessions.status). */
  status: string;
  expiresAt: Date;
  /** `exit` | `revoked` | `expired` | `operator_removed` | `failed` | null. */
  endReason: string | null;
}

/**
 * The state the table shows. An active row past its end reads as Expired before the next request
 * or the sweep closes it; an ended row is Expired only when time ended it.
 *
 * @param s - the stored session facts
 * @param now - the time of the read
 * @returns active, ended or expired
 */
export function sessionState(s: SessionFacts, now: Date): SessionState {
  if (s.status === "active") return s.expiresAt.getTime() > now.getTime() ? "active" : "expired";
  return s.endReason === "expired" ? "expired" : "ended";
}

/**
 * Whether a session ended by its own time while its grant is still open. Only that session closes;
 * other sessions under the same grant keep running (a 30-minute Ops session must not end a longer
 * one another operator holds).
 *
 * @param sessionExpiresAt - the session's own end
 * @param grantLive - whether the grant is still active and unexpired
 * @param now - the time of the check
 * @returns true when only this session should close
 */
export function onlySessionExpired(sessionExpiresAt: Date, grantLive: boolean, now: Date): boolean {
  return grantLive && sessionExpiresAt.getTime() <= now.getTime();
}

/** One row of the exported log. Names and reasons only as the sessions table shows them. */
export interface SessionLogRow {
  academy: string;
  operator: string;
  member: string;
  /** The operator's reason (sessions started from Ops); empty for older sessions. */
  reason: string;
  startedAt: string;
  /** When it ended, or when it ends while still active. */
  endsAt: string;
  state: SessionState;
  /** How many requests were served in the session. */
  pages: number;
}

/** The export's header row, in the table's order. */
export const SESSION_LOG_HEADER = [
  "Academy",
  "Operator",
  "Member",
  "Reason",
  "Started",
  "Ends",
  "Status",
  "Pages opened",
] as const;

/**
 * The support session log as CSV (RFC 4180, CRLF, spreadsheet formulas neutralised).
 *
 * @param rows - the sessions, newest first
 * @returns the CSV text with a header row
 */
export function sessionsCsv(rows: readonly SessionLogRow[]): string {
  const lines = [SESSION_LOG_HEADER.map((h) => csvCell(h)).join(",")];
  for (const r of rows)
    lines.push(
      [r.academy, r.operator, r.member, r.reason, r.startedAt, r.endsAt, r.state, r.pages]
        .map((v) => csvCell(v))
        .join(","),
    );
  return `${lines.join("\r\n")}\r\n`;
}
