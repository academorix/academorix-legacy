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

/**
 * The server's word decides (lead verdict N6): `clearance` is its eligibility answer, and
 * `clearanceExpiresOn` is the date it decided from, shown as is. The browser's date never replaces
 * or stands beside it, so `today` is not used here.
 */
export function clearanceReading(r: ClearanceFacts, _today?: string): ClearanceReading {
  if (r.clearance === "unknown") return { state: "pending", reason: "none", date: null };
  const lapsed = r.clearance === "expired";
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
  /** Return-to-play: the injury it closes. */
  injuryId?: string | null;
  outcome: string;
  issuedOn: string;
  recordedAt: string;
  /** The server's word that its expiry date has passed (FU-W9-7). */
  expired: boolean;
}

/**
 * What a clearance replaces. A pre-participation clearance is replaced by the newer one (the server
 * decides eligibility from the newest only); a return-to-play one belongs to its own injury, so it
 * is only ever replaced by a newer one for the same injury. With no such link the record is never
 * called "replaced" (lead verdict N6: not by kind alone, across different injuries).
 */
function replaceGroup(c: ClearanceRowFacts): string | null {
  if (c.injuryId) return `${c.kind}:${c.injuryId}`;
  return c.kind === "pre_participation" ? c.kind : null;
}

/**
 * The chip of one clearance in the athlete's list. A clearance with a newer one for the same
 * pre-participation or the same injury reads "replaced", never a red "Not cleared" beside its own
 * word "Cleared" (X11). For the pre-participation one in force, `serverClearance` (the profile's
 * eligibility word) decides; for every other row the server's `expired` does (FU-W9-7), never the
 * browser's clock.
 */
export function clearanceRowState(
  c: ClearanceRowFacts,
  all: readonly ClearanceRowFacts[],
  serverClearance?: RosterClearance,
): "cleared" | "not_cleared" | "replaced" {
  const group = replaceGroup(c);
  if (group !== null) {
    const newest = all
      .filter((x) => replaceGroup(x) === group)
      .reduce(
        (a, b) =>
          b.issuedOn > a.issuedOn || (b.issuedOn === a.issuedOn && b.recordedAt > a.recordedAt)
            ? b
            : a,
        c,
      );
    if (newest.id !== c.id) return "replaced";
  }
  if (c.outcome === "not_cleared") return "not_cleared";
  if (c.kind === "pre_participation" && group !== null && serverClearance)
    return serverClearance === "expired" ? "not_cleared" : "cleared";
  return c.expired ? "not_cleared" : "cleared";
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
  /** The server's date behind its clearance word. */
  clearanceExpiresOn?: string | null;
  clearances: readonly { kind: string; outcome: string; expiresOn?: string | null }[];
  injuries: readonly { label: string; status: string }[];
  profile: { card: { allergies: readonly { name: string; severity: string }[] } } | null;
}

/** The strip at the top of the medical card. Allergies only when the server sent the card. */
export function profileAlerts(p: ProfileAlertFacts, _today?: string): ProfileAlert[] {
  const out: ProfileAlert[] = [];
  const severe = (p.profile?.card.allergies ?? []).filter(
    (a) => a.severity === "severe" || a.severity === "anaphylaxis",
  );
  if (severe.length)
    out.push({ id: "severe_allergy", tone: "danger", names: severe.map((a) => a.name) });
  const open = p.injuries.filter((i) => i.status === "open");
  if (open.length) out.push({ id: "open_injury", tone: "danger", names: open.map((i) => i.label) });
  const reading = clearanceReading({
    clearance: p.clearance,
    clearanceExpiresOn: p.clearanceExpiresOn ?? null,
  });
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

/** How much of the card the server sent this viewer (D6, ACA-2107): its `cardScope`, as is. */
export type CardScope = "full" | "emergency" | "none";

/** The rows of the card's detail block, after the allergies. */
export type CardDetailRow = "notShared" | "conditions" | "medication" | "bloodType";

/**
 * D6 (ACA-2107, ACA-2151): with the emergency information only (no Medical sharing consent) the
 * server held conditions, medication and blood type back. The block then reads as ONE "not
 * shared" row, never "none recorded" (which would claim there is nothing). Otherwise the three
 * rows. The server's `cardScope` decides; this never widens what it sent.
 */
export function cardDetailRows(cardScope: CardScope): readonly CardDetailRow[] {
  return cardScope === "emergency" ? ["notShared"] : ["conditions", "medication", "bloodType"];
}
