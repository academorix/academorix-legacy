/*
 * What a code scanned at the check-in station means, and what to do with it (backlog 3D.7).
 *
 * A HID scanner types whatever the code holds. Three kinds are expected:
 *
 *   pickup code   six digits, or the pickup QR `academorix://pickup?code=…` shown in the family's
 *                 app. It is only ever handed to the pickup check: a scan never releases a child.
 *   athlete id    `ath_…`, the public id (a printed membership card).
 *   record ref    a display id (`ATH-000123`), a record QR token or the `/r/<ref>` link that QR
 *                 encodes — resolved by the server inside the signed-in academy.
 *
 * The functions here are pure: they read the station's board (counts and expected ids with a state,
 * never a name) and decide.
 */
import type { StationSession } from "@academorix/api";
import { parseDisplayId, parsePickupQr, recordTypeOf, type ArrivalState } from "@academorix/domain";

export type ScanTarget =
  | { kind: "pickup"; code: string }
  | { kind: "athlete"; athleteId: string }
  /** `display`: a printed, sequential display id (`ATH-000123`), which anyone can guess or show. */
  | { kind: "record"; ref: string; display: boolean };

/** What a record reference may contain: nothing that could shape a request. */
const REF = /^[A-Za-z0-9._~-]{4,200}$/;
const ATHLETE_ID = /^ath_[A-Za-z0-9]+$/;

/** Reads a scanned string; null when it is not something this station acts on. */
export function classifyScan(raw: string): ScanTarget | null {
  const text = raw.trim();
  if (!text) return null;

  const pickup = parsePickupQr(text);
  if (pickup) return { kind: "pickup", code: pickup };

  if (/^https?:\/\//i.test(text)) {
    try {
      const m = /^\/r\/([^/]+)\/?$/.exec(new URL(text).pathname);
      const ref = m ? decodeURIComponent(m[1]!) : "";
      return REF.test(ref) ? { kind: "record", ref, display: parseDisplayId(ref) !== null } : null;
    } catch {
      return null;
    }
  }

  if (ATHLETE_ID.test(text) && recordTypeOf(text) === "athlete")
    return { kind: "athlete", athleteId: text };
  return REF.test(text)
    ? { kind: "record", ref: text, display: parseDisplayId(text) !== null }
    : null;
}

/** An expected athlete as the station knows them: an id and a state. */
export type StationRow = StationSession["athletes"][number];

export type CheckInPlan =
  /** Record the check-in: this athlete, this session. */
  | { kind: "check_in"; session: StationSession; row: StationRow }
  | { kind: "already"; session: StationSession; row: StationRow }
  | { kind: "not_coming"; session: StationSession; row: StationRow }
  /** On today's board, but the caller may not check in for that session. */
  | { kind: "no_access"; session: StationSession; row: StationRow }
  | { kind: "not_expected" };

const WAITING: readonly ArrivalState[] = ["expected", "arrived"];
const HERE: readonly ArrivalState[] = ["checked_in", "in_session", "done", "picked_up"];
const PHASE_RANK: Record<StationSession["phase"], number> = {
  arriving: 0,
  live: 1,
  upcoming: 2,
  finished: 3,
};

const byTime = (a: StationSession, b: StationSession) =>
  PHASE_RANK[a.phase] - PHASE_RANK[b.phase] || a.startsAt.localeCompare(b.startsAt);

/** Which session an athlete's scan checks them in to (the one arriving or live comes first). */
export function planCheckIn(sessions: readonly StationSession[], athleteId: string): CheckInPlan {
  const entries = sessions
    .filter((s) => !s.cancelled)
    .toSorted(byTime)
    .flatMap((session) =>
      session.athletes.filter((r) => r.athleteId === athleteId).map((row) => ({ session, row })),
    );
  if (entries.length === 0) return { kind: "not_expected" };

  const waiting = entries.find((e) => WAITING.includes(e.row.state) && e.session.canCheckIn);
  if (waiting) return { kind: "check_in", ...waiting };
  const here = entries.find((e) => HERE.includes(e.row.state));
  if (here) return { kind: "already", ...here };
  const declined = entries.find((e) => e.row.state === "not_coming");
  if (declined) return { kind: "not_coming", ...declined };
  return { kind: "no_access", ...entries[0]! };
}

/** The sessions a pickup code could belong to: someone is on site and the caller may release them. */
export function pickupSessions(sessions: readonly StationSession[]): StationSession[] {
  return sessions
    .filter(
      (s) =>
        !s.cancelled &&
        s.canCheckIn &&
        s.athletes.some(
          (r) => r.state !== "expected" && r.state !== "not_coming" && r.state !== "picked_up",
        ),
    )
    .toSorted(byTime);
}
