import { isWithin } from "../platform/tenancy";
import { sessionPhase, type SessionPhase } from "./reception";

/*
 * L-C1 (ACA-1452): the reception screen's read (front desk, screen mode). A screen in the lobby is
 * seen by anyone who walks in, so its read carries no person: a session is its team's name, the
 * kind of session, the place and the times (never its free-text title or notes, which staff may
 * have typed a child's name into, and never a roster or a count of children); a private session is
 * left out whole. Scores are counts and club names only (the competition service's
 * `receptionScores`). Notices are the academy's own pinned announcements to families or members,
 * from the last 30 days, at most five, title and a short body. The screen itself waits for its
 * board (design first).
 */

export const RECEPTION_NOTICE_DAYS = 30;
export const RECEPTION_NOTICE_MAX = 5;
export const RECEPTION_NOTICE_BODY_MAX = 280;

export interface ReceptionScreenSessionInput {
  event: {
    id: string;
    kind: string;
    status: string;
    sportKey: string;
    title: string;
    venue: string;
    startsAt: string;
    endsAt: string;
    meetAt: string | null;
    notes: string | null;
  };
  team: { name: string };
  scopePath: string;
  roster: readonly unknown[];
}

export interface ReceptionScreenSession {
  eventId: string;
  teamName: string;
  /** training | match | trial */
  kind: string;
  sportKey: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  phase: SessionPhase;
  cancelled: boolean;
}

/** Today's sessions as the screen shows them: no title, note, roster or count; no private session. */
export function receptionScreenSessions(
  sessions: readonly ReceptionScreenSessionInput[],
  now: Date,
): ReceptionScreenSession[] {
  return sessions
    .filter((s) => s.event.kind !== "private_session")
    .map((s) => ({
      eventId: s.event.id,
      teamName: s.team.name,
      kind: s.event.kind,
      sportKey: s.event.sportKey,
      venue: s.event.venue,
      startsAt: s.event.startsAt,
      endsAt: s.event.endsAt,
      phase: sessionPhase(s.event, now),
      cancelled: s.event.status === "cancelled",
    }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.teamName.localeCompare(b.teamName));
}

export interface ReceptionNoticeInput {
  id: string;
  title: string;
  body: string;
  translations: Readonly<Record<string, { title: string; body: string }>>;
  pinned: boolean;
  status: string;
  sendAt: Date;
  teamIds: readonly string[];
  personas: readonly string[];
  /** The notice's scopes' paths (the academy root, a branch). */
  scopePaths: readonly string[];
}

export interface ReceptionNotice {
  id: string;
  title: string;
  body: string;
  translations: Record<string, { title: string; body: string }>;
  publishedAt: string;
}

const FAMILY_PERSONAS = new Set(["guardian", "athlete", "member"]);
const SENT = new Set(["sending", "sent", "sent_with_failures"]);
const clip = (s: string) =>
  s.length > RECEPTION_NOTICE_BODY_MAX ? `${s.slice(0, RECEPTION_NOTICE_BODY_MAX - 1)}…` : s;

/**
 * The notices a desk's screen shows: pinned, already sent, from the last 30 days, to families or
 * members (never a team's own notice, never staff-only), for the whole academy or a scope above or
 * at the desk's branch. Newest first, at most five, the body cut to 280 characters.
 */
export function receptionNotices(
  rows: readonly ReceptionNoticeInput[],
  now: Date,
  branchPath: string | null,
): ReceptionNotice[] {
  const since = now.getTime() - RECEPTION_NOTICE_DAYS * 86_400_000;
  return rows
    .filter(
      (r) =>
        r.pinned &&
        SENT.has(r.status) &&
        r.sendAt.getTime() <= now.getTime() &&
        r.sendAt.getTime() >= since &&
        r.teamIds.length === 0 &&
        r.personas.some((p) => FAMILY_PERSONAS.has(p)) &&
        (branchPath === null ||
          r.scopePaths.length === 0 ||
          r.scopePaths.some((p) => isWithin(branchPath, p))),
    )
    .slice()
    .sort((a, b) => b.sendAt.getTime() - a.sendAt.getTime())
    .slice(0, RECEPTION_NOTICE_MAX)
    .map((r) => ({
      id: r.id,
      title: r.title,
      body: clip(r.body),
      translations: Object.fromEntries(
        Object.entries(r.translations).map(([k, v]) => [k, { title: v.title, body: clip(v.body) }]),
      ),
      publishedAt: r.sendAt.toISOString(),
    }));
}
