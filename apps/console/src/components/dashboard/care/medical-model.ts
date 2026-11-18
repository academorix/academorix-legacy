/*
 * Medical page model (R1-58). Pure and plain: no React, no fetch, no cache. It only re-words what
 * the server already returned for this viewer (status words for everyone with `medical.status.read`,
 * clinical fields for medical staff), so it never widens what a role sees: a field the server left
 * null is never turned into an alert, and a clinical alert needs `clinical` to be true.
 */

export type RosterClearance = "valid" | "expired" | "unknown";

/** The three words a clearance can have on a screen. */
export type ClearanceState = "cleared" | "not_cleared" | "pending";

/** Why: the clearance is in date, lapsed, or there is no record on file yet. */
export type ClearanceReason = "in_date" | "lapsed" | "none";

export interface ClearanceFacts {
  clearance: RosterClearance;
  clearanceExpiresOn: string | null;
}

export interface ClearanceReading {
  state: ClearanceState;
  reason: ClearanceReason;
  /** The date the reason speaks of: "until" for in date, "since" for lapsed, null for none. */
  date: string | null;
}

/** `today` is a calendar day (YYYY-MM-DD). A roster that says valid but is past its date is not valid. */
export function clearanceReading(r: ClearanceFacts, today: string): ClearanceReading {
  if (r.clearance === "unknown") return { state: "pending", reason: "none", date: null };
  const lapsed =
    r.clearance === "expired" || (r.clearanceExpiresOn !== null && r.clearanceExpiresOn < today);
  if (lapsed) return { state: "not_cleared", reason: "lapsed", date: r.clearanceExpiresOn };
  return { state: "cleared", reason: "in_date", date: r.clearanceExpiresOn };
}

export type RosterAlertId =
  | "injured"
  | "clearance_lapsed"
  | "no_clearance"
  | "severe_allergy"
  | "immunisations_due";

export interface RosterAlert {
  id: RosterAlertId;
  tone: "danger" | "warning";
  /** A count for the words ("2 immunisations due"). */
  count?: number;
}

export interface RosterAlertFacts extends ClearanceFacts {
  status: { status: "available" | "injured" | "cleared" };
  severeAllergy: boolean | null;
  immunisationsDue: number | null;
}

export interface ClearanceRowFacts {
  id: string;
  kind: string;
  outcome: string;
  issuedOn: string;
  recordedAt: string;
  expiresOn?: string | null;
}

/**
 * The chip of one clearance in the athlete's list. Only the newest clearance of each kind is in
 * force and gets cleared / not cleared; an older one was replaced, so it reads "replaced" and never
 * a red "Not cleared" beside its own word "Cleared" (lead verdict X11).
 */
export function clearanceRowState(
  c: ClearanceRowFacts,
  all: readonly ClearanceRowFacts[],
  today: string,
): "cleared" | "not_cleared" | "replaced" {
  const newest = all
    .filter((x) => x.kind === c.kind)
    .reduce((a, b) =>
      b.issuedOn > a.issuedOn || (b.issuedOn === a.issuedOn && b.recordedAt > a.recordedAt) ? b : a,
    );
  if (newest.id !== c.id) return "replaced";
  if (c.outcome === "not_cleared") return "not_cleared";
  return c.expiresOn && c.expiresOn < today ? "not_cleared" : "cleared";
}

/**
 * Whether the server sent this person the clinical columns. It leaves both null for a role without
 * clinical access, and then "no alerts" would claim more than the screen knows (Y1).
 */
export const clinicalShown = (r: Pick<RosterAlertFacts, "severeAllergy" | "immunisationsDue">) =>
  r.severeAllergy !== null || r.immunisationsDue !== null;

/** Most urgent first. Clinical alerts need the server to have sent the clinical columns. */
export function rosterAlerts(r: RosterAlertFacts, today: string): RosterAlert[] {
  const out: RosterAlert[] = [];
  if (r.status.status === "injured") out.push({ id: "injured", tone: "danger" });
  if (r.severeAllergy === true) out.push({ id: "severe_allergy", tone: "danger" });
  const c = clearanceReading(r, today);
  if (c.reason === "lapsed") out.push({ id: "clearance_lapsed", tone: "warning" });
  if (c.reason === "none") out.push({ id: "no_clearance", tone: "warning" });
  if (r.immunisationsDue !== null && r.immunisationsDue > 0)
    out.push({ id: "immunisations_due", tone: "warning", count: r.immunisationsDue });
  return out;
}

export type ProfileAlertId = "severe_allergy" | "open_injury" | "clearance_lapsed" | "no_clearance";

export interface ProfileAlert {
  id: ProfileAlertId;
  tone: "danger" | "warning";
  /** Names for the words: the allergies, or the open injury labels. */
  names: readonly string[];
}

export interface ProfileAlertFacts {
  clearance: RosterClearance;
  clearances: readonly { kind: string; outcome: string; expiresOn?: string | null }[];
  injuries: readonly { label: string; status: string }[];
  profile: { card: { allergies: readonly { name: string; severity: string }[] } } | null;
}

/** The latest end date of a pre-participation clearance that was not a refusal; null when none has one. */
export function preParticipationExpiry(
  clearances: readonly { kind: string; outcome: string; expiresOn?: string | null }[],
): string | null {
  const dates = clearances
    .filter((c) => c.kind === "pre_participation" && c.outcome !== "not_cleared")
    .map((c) => c.expiresOn ?? null)
    .filter((d): d is string => d !== null)
    .sort();
  return dates.at(-1) ?? null;
}

/** The strip at the top of the medical card. Allergies only when the server sent the card. */
export function profileAlerts(p: ProfileAlertFacts, today: string): ProfileAlert[] {
  const out: ProfileAlert[] = [];
  const severe = (p.profile?.card.allergies ?? []).filter(
    (a) => a.severity === "severe" || a.severity === "anaphylaxis",
  );
  if (severe.length)
    out.push({ id: "severe_allergy", tone: "danger", names: severe.map((a) => a.name) });
  const open = p.injuries.filter((i) => i.status === "open");
  if (open.length) out.push({ id: "open_injury", tone: "danger", names: open.map((i) => i.label) });
  const latestExpiry = preParticipationExpiry(p.clearances);
  const reading = clearanceReading(
    { clearance: p.clearance, clearanceExpiresOn: latestExpiry },
    today,
  );
  if (reading.reason === "lapsed") out.push({ id: "clearance_lapsed", tone: "warning", names: [] });
  if (reading.reason === "none") out.push({ id: "no_clearance", tone: "warning", names: [] });
  return out;
}

/** Whole days from `today` to `date` (negative when past). Both are calendar days. */
export function daysBetween(today: string, date: string): number {
  const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((ms(date) - ms(today)) / 86_400_000);
}

/** In date, but ending within `within` days: worth saying in words. */
export function endsSoon(reading: ClearanceReading, today: string, within = 30): number | null {
  if (reading.state !== "cleared" || !reading.date) return null;
  const d = daysBetween(today, reading.date);
  return d >= 0 && d <= within ? d : null;
}
