/**
 * Front desk (M9, blueprint §10.20) — the visitor log.
 *
 * Minimal PII by design: a visitor is a display name, an optional company, who they came
 * to see, why, and the badge they wore. No phone number, no ID document, no photo — the
 * desk doesn't need them to run a gate, and what isn't collected can't leak. Entries are
 * kept for {@link VISITOR_RETENTION_DAYS} after the visitor leaves, then the name and
 * company are redacted (the row stays, so headcounts and badge history still add up).
 *
 * Safeguarding: a visitor is never alone with minors. A visitor whose purpose takes them
 * into an area with children (a session, the changing rooms) needs a named staff escort
 * before they go in; without one the entry carries the `unescorted_with_minors` flag.
 */
import type { Iso } from "../core/ids";

export type VisitorId = `vis_${string}`;

export type VisitorPurpose =
  | "meeting"
  | "tour"
  | "spectator"
  | "contractor"
  | "delivery"
  | "trial_family"
  | "other";

export const VISITOR_PURPOSES: readonly {
  code: VisitorPurpose;
  label: string;
  nearMinors: boolean;
}[] = [
  { code: "meeting", label: "Meeting", nearMinors: false },
  { code: "tour", label: "Facility tour", nearMinors: true },
  { code: "spectator", label: "Spectator", nearMinors: false },
  { code: "contractor", label: "Contractor / maintenance", nearMinors: true },
  { code: "delivery", label: "Delivery", nearMinors: false },
  { code: "trial_family", label: "Trial family", nearMinors: false },
  { code: "other", label: "Other", nearMinors: false },
];

/** Days a visitor's name is kept after they sign out (then redacted). */
export const VISITOR_RETENTION_DAYS = 30;
/** Name shown once an entry is past retention. */
export const REDACTED_VISITOR_NAME = "Visitor (redacted)";

export interface VisitorEntry {
  id: VisitorId;
  /** Display name only — "Ahmed K." is enough. */
  name: string;
  company: string | null;
  purpose: VisitorPurpose;
  /** Who they came to see: a staff member, or a free-text host ("Parent evening"). */
  hostName: string;
  hostUserId: string | null;
  /** Badge / lanyard number handed out ("V-014"). */
  badge: string;
  /** Where they're going on site ("Main pitch", "Office"). */
  area: string;
  /** Their purpose takes them where children are (session, changing rooms, pool deck). */
  nearMinors: boolean;
  /** The staff member escorting them; required before a visitor goes near minors. */
  escortUserId: string | null;
  escortName: string | null;
  inAt: Iso;
  outAt: Iso | null;
  checkedInBy: string;
  /** Set once the retention window has passed and the name was redacted. */
  redactedAt: Iso | null;
}

export interface VisitorDraft {
  name: string;
  company?: string | null;
  purpose: VisitorPurpose;
  hostName: string;
  hostUserId?: string | null;
  area: string;
  nearMinors?: boolean;
  escortUserId?: string | null;
}

export type VisitorFlag = "unescorted_with_minors" | "overstay";

/** A visitor still on site after this many hours is flagged for a check. */
export const VISITOR_OVERSTAY_HOURS = 8;

export const purposeNearMinors = (p: VisitorPurpose) =>
  VISITOR_PURPOSES.find((x) => x.code === p)?.nearMinors ?? false;

/** Why the draft can't be checked in, per field; empty when it can. */
export function validateVisitorDraft(d: VisitorDraft): Record<string, string> {
  const e: Record<string, string> = {};
  const name = d.name?.trim() ?? "";
  if (!name) e.name = "Enter the visitor's name";
  else if (name.length > 60) e.name = "Keep the name under 60 characters";
  // Minimal PII: a name field is not the place for a phone or an ID number.
  else if (/\d{5,}/.test(name.replace(/\s/g, "")))
    e.name = "Just the name — no phone or ID numbers";
  if (!VISITOR_PURPOSES.some((p) => p.code === d.purpose)) e.purpose = "Choose a purpose";
  if (!d.hostName?.trim()) e.hostName = "Who are they here to see?";
  if (!d.area?.trim()) e.area = "Where are they going?";
  if (d.company && d.company.trim().length > 80) e.company = "Keep the company under 80 characters";
  return e;
}

/** The next free badge number ("V-001", "V-002", …), reusing numbers handed back today. */
export function nextBadge(onSite: readonly Pick<VisitorEntry, "badge">[]): string {
  const taken = new Set(onSite.map((v) => v.badge));
  for (let n = 1; n < 1000; n++) {
    const b = `V-${String(n).padStart(3, "0")}`;
    if (!taken.has(b)) return b;
  }
  throw new Error("No free visitor badges");
}

/** Why the visitor can't be signed out now, or null. */
export function checkVisitorCheckOut(
  v: Pick<VisitorEntry, "inAt" | "outAt">,
  at: Iso,
): string | null {
  if (v.outAt) return "This visitor has already signed out";
  if (at < v.inAt) return "Sign-out can't be before sign-in";
  return null;
}

/** When the entry's name is redacted: {@link VISITOR_RETENTION_DAYS} after sign-out. */
export function visitorRetainUntil(v: Pick<VisitorEntry, "outAt">): Iso | null {
  if (!v.outAt) return null;
  return new Date(new Date(v.outAt).getTime() + VISITOR_RETENTION_DAYS * 86_400_000).toISOString();
}

export function isPastRetention(v: Pick<VisitorEntry, "outAt">, now: Date): boolean {
  const until = visitorRetainUntil(v);
  return until !== null && until <= now.toISOString();
}

/** The entry with its personal fields redacted (idempotent). */
export function redactVisitor<V extends VisitorEntry>(v: V, at: Iso): V {
  if (v.redactedAt) return v;
  return { ...v, name: REDACTED_VISITOR_NAME, company: null, redactedAt: at };
}

/** Safeguarding + housekeeping flags for one entry. */
export function visitorFlags(
  v: Pick<VisitorEntry, "nearMinors" | "escortUserId" | "outAt" | "inAt">,
  now: Date,
): VisitorFlag[] {
  const flags: VisitorFlag[] = [];
  if (v.outAt) return flags;
  if (v.nearMinors && !v.escortUserId) flags.push("unescorted_with_minors");
  if (now.getTime() - new Date(v.inAt).getTime() > VISITOR_OVERSTAY_HOURS * 3_600_000)
    flags.push("overstay");
  return flags;
}

export const VISITOR_FLAG_LABELS: Record<VisitorFlag, string> = {
  unescorted_with_minors: "No escort — can't be alone with minors",
  overstay: `On site over ${VISITOR_OVERSTAY_HOURS}h`,
};
