/**
 * Athletes (blueprint §12.1, §9.1): lifecycle, guardians and consents,
 * documents with expiry, enrollment rules, transfers, eligibility and the
 * career timeline.
 *
 * Every rule is a pure function. `check*` / `validate*` return `null` when the
 * input is acceptable, or a human-readable reason the caller surfaces as a
 * `failed_precondition` / `invalid_argument`.
 */
import type { Id, Iso, IsoDate } from "../ids";
import {
  ageOn,
  CONSENT_KINDS,
  type AthleteStatus,
  type CommunicationChannel,
  type CommunicationPrefs,
  type ConsentKind,
  type Enrollment,
  type EnrollmentEndReason,
  type GuardianLink,
  type Team,
} from "./people";
import { isEligible, parseAgeGroup } from "../scheduling/seasons";
import type { SportKey } from "../sports/sports";
import type { AgeRule, Season } from "../platform/tenancy";

const DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar date: 2026-02-30 is rejected, not rolled over to 2 March. */
export const isIsoDate = (d: string): boolean => {
  if (!ISO_DATE.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d);
};
/** `YYYY-MM-DD` of a Date in UTC. */
export const toIsoDate = (d: Date): IsoDate => d.toISOString().slice(0, 10);
/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: IsoDate, to: IsoDate): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

// --- lifecycle ---------------------------------------------------------------------

export type AthleteStatusAction = "suspend" | "reactivate" | "archive";

/** active → suspended → (reactivate) active; either can be archived; an archived athlete can rejoin. */
export const ATHLETE_STATUS_ACTIONS: Readonly<
  Record<AthleteStatus, readonly AthleteStatusAction[]>
> = {
  active: ["suspend", "archive"],
  suspended: ["reactivate", "archive"],
  archived: ["reactivate"],
};

export function statusAfter(action: AthleteStatusAction): AthleteStatus {
  return action === "suspend" ? "suspended" : action === "archive" ? "archived" : "active";
}

/** One append-only entry per lifecycle change (feeds the timeline and the audit trail). */
export interface AthleteStatusChange {
  athleteId: Id<"athlete">;
  from: AthleteStatus;
  to: AthleteStatus;
  action: AthleteStatusAction;
  reason: string | null;
  at: Iso;
  by: Id<"user">;
}

const PAST: Record<AthleteStatusAction, string> = {
  suspend: "suspended",
  reactivate: "reactivated",
  archive: "archived",
};

/** Why `action` is not allowed from `current`, or null. Suspending and archiving need a reason. */
export function checkAthleteStatusChange(
  current: AthleteStatus,
  action: AthleteStatusAction,
  reason?: string | null,
): string | null {
  if (!ATHLETE_STATUS_ACTIONS[current].includes(action))
    return `A${current === "active" || current === "archived" ? "n" : ""} ${current} athlete can't be ${PAST[action]}`;
  const r = reason?.trim() ?? "";
  if ((action === "suspend" || action === "archive") && !r)
    return `A reason is required to ${action === "suspend" ? "suspend" : "archive"} an athlete`;
  if (r.length > 200) return "Keep the reason under 200 characters";
  return null;
}

/** Guardianship rules apply below this age. */
export const ADULT_AGE = 18;
/** Fails closed: a missing or unreadable date of birth is a minor's (the stricter rules apply). */
export const isMinor = (dateOfBirth: IsoDate | null | undefined, on: Date): boolean => {
  if (!dateOfBirth) return true;
  const age = ageOn(dateOfBirth, on);
  return !Number.isFinite(age) || age < ADULT_AGE;
};

// --- guardians & consents ----------------------------------------------------------

export const DEFAULT_COMMUNICATION: CommunicationPrefs = {
  channels: ["push", "email"],
  language: "en",
};
export const COMMUNICATION_CHANNELS: readonly CommunicationChannel[] = [
  "push",
  "email",
  "sms",
  "whatsapp",
];

export interface EffectiveConsent {
  granted: boolean;
  by: Id<"user"> | null;
  at: Iso | null;
}

/**
 * The athlete's consent per kind: the most recent decision recorded by any of
 * their guardians (an unrecorded decision counts as oldest; ties go to the
 * guardian first in contact order). No guardians → not granted.
 */
export function effectiveConsents(
  links: readonly Pick<GuardianLink, "consents" | "consentLog" | "order" | "isPrimary">[],
): Record<ConsentKind, EffectiveConsent> {
  const ordered = orderGuardians(links);
  const out = {} as Record<ConsentKind, EffectiveConsent>;
  for (const kind of CONSENT_KINDS) {
    let best: EffectiveConsent = { granted: false, by: null, at: null };
    let bestAt = Number.NEGATIVE_INFINITY;
    let seen = false;
    for (const l of ordered) {
      const rec = l.consentLog[kind];
      const at = rec.at ? Date.parse(rec.at) : Number.NEGATIVE_INFINITY;
      if (!seen || at > bestAt) {
        best = { granted: l.consents[kind], by: rec.by, at: rec.at };
        bestAt = at;
        seen = true;
      }
    }
    out[kind] = best;
  }
  return out;
}

/** Primary first, then by contact order. */
export function orderGuardians<T extends Pick<GuardianLink, "order" | "isPrimary">>(
  links: readonly T[],
): T[] {
  return [...links].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.order - b.order);
}

/**
 * Renumbers contact order 1…n after an edit. The primary (or, if none is
 * primary, the first in order) becomes primary and is always 1; `moveUserId`
 * lands at `toOrder` among the rest.
 */
export function normalizeGuardianOrder<
  T extends Pick<GuardianLink, "userId" | "order" | "isPrimary">,
>(links: readonly T[], move?: { userId: string; toOrder: number }): T[] {
  const sorted = orderGuardians(links);
  if (move) {
    const i = sorted.findIndex((l) => l.userId === move.userId);
    if (i >= 0) {
      const [m] = sorted.splice(i, 1);
      sorted.splice(Math.max(0, Math.min(sorted.length, move.toOrder - 1)), 0, m!);
    }
  }
  const primaryId = sorted.find((l) => l.isPrimary)?.userId ?? sorted[0]?.userId;
  const primary = sorted.filter((l) => l.userId === primaryId);
  const rest = sorted.filter((l) => l.userId !== primaryId);
  return [...primary, ...rest].map((l, i) => ({
    ...l,
    isPrimary: l.userId === primaryId,
    order: i + 1,
  }));
}

/**
 * Why a guardian can't be unlinked, or null: a minor always keeps at least one
 * guardian, and the payer of a live membership stays linked (move the
 * membership's payer first — D5).
 */
export function checkGuardianRemoval(input: {
  athlete: { firstName: string; dateOfBirth: IsoDate };
  links: readonly Pick<GuardianLink, "userId">[];
  userId: string;
  payerUserIds: readonly string[];
  now: Date;
}): string | null {
  if (!input.links.some((l) => l.userId === input.userId)) return "This guardian isn't linked";
  if (input.links.length === 1 && isMinor(input.athlete.dateOfBirth, input.now))
    return `${input.athlete.firstName} is under ${ADULT_AGE} and needs at least one guardian`;
  if (input.payerUserIds.includes(input.userId))
    return "This guardian pays the membership — change the payer before removing them";
  return null;
}

export function validateCommunicationPrefs(p: CommunicationPrefs): string | null {
  if (p.channels.length === 0) return "Pick at least one way to be contacted";
  if (new Set(p.channels).size !== p.channels.length) return "Each channel can be listed once";
  const unknown = p.channels.find((c) => !COMMUNICATION_CHANNELS.includes(c));
  if (unknown) return `Unknown channel "${unknown}"`;
  if (p.language !== "en" && p.language !== "ar") return "Language is English or Arabic";
  return null;
}

// --- documents ---------------------------------------------------------------------

export type DocumentType =
  | "passport"
  | "national_id"
  | "emirates_id"
  | "gcc_id"
  | "medical_form"
  | "birth_certificate"
  | "photo_consent"
  | "other";

export const DOCUMENT_TYPES: Readonly<Record<DocumentType, { label: string; expires: boolean }>> = {
  passport: { label: "Passport", expires: true },
  national_id: { label: "National ID", expires: true },
  emirates_id: { label: "Emirates ID", expires: true },
  gcc_id: { label: "GCC national ID", expires: true },
  medical_form: { label: "Medical form", expires: true },
  birth_certificate: { label: "Birth certificate", expires: false },
  photo_consent: { label: "Photo consent form", expires: false },
  other: { label: "Other document", expires: false },
};

/**
 * The identity documents among `DOCUMENT_TYPES`: they carry an identity number (stored in full
 * server-side, always read back masked) or prove who a person is. The `identityDocuments`
 * module flag hides them where it is off (owner decision P-2: off for pilot academies) while
 * the rest of Documents & forms stays available.
 */
export const IDENTITY_DOCUMENT_TYPES: readonly DocumentType[] = [
  "passport",
  "national_id",
  "emirates_id",
  "gcc_id",
  "birth_certificate",
];

export const isIdentityDocumentType = (t: string): boolean =>
  (IDENTITY_DOCUMENT_TYPES as readonly string[]).includes(t);

/**
 * The types an academy may hide from its "add a document" lists (setting `documents.hiddenTypes`).
 * "Other document" always stays, so a person can always add something. Hiding changes only what is
 * offered for a NEW record: documents already on file keep their type and stay readable.
 */
export const HIDEABLE_DOCUMENT_TYPES: readonly DocumentType[] = (
  Object.keys(DOCUMENT_TYPES) as DocumentType[]
).filter((t) => t !== "other");

/**
 * The safeguarding minimum of document types (ACA-2708, carried from ACA-1938): the medical form
 * and the photo consent are how a child's health and image are looked after, and "Other document"
 * is the catch-all, so an academy can never take them out of its lists. Kept while the platform
 * flag `care.safeguardingTypeMinimum` is on; until then a stored `documents.hiddenTypes` that names
 * one of them still hides it, as before.
 */
export const SAFEGUARDING_DOCUMENT_TYPES: readonly DocumentType[] = [
  "medical_form",
  "photo_consent",
  "other",
];

/** True for a type of the safeguarding minimum (`SAFEGUARDING_DOCUMENT_TYPES`). */
export const isSafeguardingDocumentType = (t: string): boolean =>
  (SAFEGUARDING_DOCUMENT_TYPES as readonly string[]).includes(t);

/**
 * The hidden types out of a stored value: known, hideable types only, no repeats. With
 * `keepMinimum` (the flag `care.safeguardingTypeMinimum` on) the safeguarding minimum is never
 * among them, whatever is stored.
 *
 * @param raw - The stored `documents.hiddenTypes` value (anything; a non-list hides nothing).
 * @param keepMinimum - Leave the safeguarding minimum out of the answer.
 * @returns The types to leave out of the "add a document" lists, in catalogue order.
 */
export function hiddenDocumentTypesFrom(raw: unknown, keepMinimum = false): DocumentType[] {
  if (!Array.isArray(raw)) return [];
  return HIDEABLE_DOCUMENT_TYPES.filter(
    (t) => raw.includes(t) && !(keepMinimum && isSafeguardingDocumentType(t)),
  );
}

/**
 * Whether the academy has switched a document type off (ACA-2708): a type it hides, never one of
 * the safeguarding minimum. The server refuses a NEW record of such a type, or a record changed to
 * one; records already on file keep their type and stay editable.
 *
 * @param type - The type asked for (a request's text; an unknown type is not "off" here).
 * @param hiddenRaw - The academy's stored `documents.hiddenTypes`.
 * @returns True when a new record of `type` is refused.
 */
export const isDocumentTypeOff = (type: string, hiddenRaw: unknown): boolean =>
  (hiddenDocumentTypesFrom(hiddenRaw, true) as readonly string[]).includes(type);

/**
 * The document types to offer: every type, or every non-identity type when those are off, less the
 * academy's hidden types. Never empty ("other" is always offered).
 */
export function offeredDocumentTypes(
  identityDocuments: boolean,
  hidden: readonly string[] = [],
): DocumentType[] {
  const gone = new Set(hiddenDocumentTypesFrom(hidden));
  return (Object.keys(DOCUMENT_TYPES) as DocumentType[]).filter(
    (t) => (identityDocuments || !isIdentityDocumentType(t)) && !gone.has(t),
  );
}

/** The type a new record starts as: the first one offered (a passport, or a medical form, unless hidden). */
export const defaultDocumentType = (offered: readonly DocumentType[]): DocumentType =>
  offered[0] ?? "other";

/**
 * A document *record*. The file itself (virus scan, signed URLs) arrives with
 * the Documents & Media module (§10.10); until then `fileId` stays null.
 */
export interface AthleteDocument {
  id: Id<"document">;
  athleteId: Id<"athlete">;
  type: DocumentType;
  /** Required for `other`; optional otherwise ("Emirates ID (front)"). */
  label: string | null;
  /** Stored in full, never returned — reads carry `maskDocumentNumber(number)`. */
  number: string | null;
  issuedOn: IsoDate | null;
  expiresOn: IsoDate | null;
  verifiedBy: Id<"user"> | null;
  verifiedAt: Iso | null;
  uploadedBy: Id<"user">;
  uploadedAt: Iso;
  fileId: string | null;
  /**
   * Set when staff return the record for a new copy (documents' verification queue);
   * cleared when the record is edited or a new file is attached.
   */
  rejection?: { rejectedBy: Id<"user">; rejectedAt: Iso; reason: string } | null;
}

export type DocumentStatus = "valid" | "expiring" | "expired";
/** A document expiring within this many days is `expiring` (and triggers DOCUMENT_EXPIRING). */
export const EXPIRING_WITHIN_DAYS = 30;

/** valid → expiring (≤ 30 days left) → expired (past `expiresOn`). No expiry = valid. */
export function documentStatus(
  doc: Pick<AthleteDocument, "expiresOn">,
  today: IsoDate,
): DocumentStatus {
  if (!doc.expiresOn) return "valid";
  const left = daysBetween(today, doc.expiresOn);
  if (left < 0) return "expired";
  return left <= EXPIRING_WITHIN_DAYS ? "expiring" : "valid";
}

/** "A1234 5678" → "•••• 5678": only the last four characters survive. */
export function maskDocumentNumber(n: string | null): string | null {
  if (!n) return null;
  const compact = n.replace(/\s+/g, "");
  if (compact.length <= 4) return "•".repeat(compact.length);
  return `•••• ${compact.slice(-4)}`;
}

export interface DocumentDraft {
  type: DocumentType;
  label?: string | null;
  number?: string | null;
  issuedOn?: IsoDate | null;
  expiresOn?: IsoDate | null;
}

/** Why a document record is invalid, or null. */
export function validateDocumentDraft(d: DocumentDraft, today: IsoDate): string | null {
  const meta = DOCUMENT_TYPES[d.type];
  if (!meta) return `Unknown document type "${String(d.type)}"`;
  if (d.type === "other" && !d.label?.trim()) return "Name the document";
  if ((d.label?.trim().length ?? 0) > 60) return "Keep the document name under 60 characters";
  if (d.number != null && d.number.trim()) {
    if (!/^[A-Za-z0-9 -]{3,40}$/.test(d.number.trim()))
      return "Document numbers are 3–40 letters, digits, spaces or dashes";
  }
  if (d.issuedOn && !isIsoDate(d.issuedOn)) return "Issue date must be a date (YYYY-MM-DD)";
  if (d.expiresOn && !isIsoDate(d.expiresOn)) return "Expiry date must be a date (YYYY-MM-DD)";
  if (d.issuedOn && d.issuedOn > today) return "Issue date can't be in the future";
  if (d.issuedOn && d.expiresOn && d.expiresOn <= d.issuedOn)
    return "Expiry must be after the issue date";
  if (meta.expires && !d.expiresOn) return `${meta.label} needs an expiry date`;
  return null;
}

/** Counts for list badges. */
export function documentAlerts(
  docs: readonly Pick<AthleteDocument, "expiresOn">[],
  today: IsoDate,
): { expiring: number; expired: number } {
  let expiring = 0;
  let expired = 0;
  for (const d of docs) {
    const s = documentStatus(d, today);
    if (s === "expiring") expiring++;
    else if (s === "expired") expired++;
  }
  return { expiring, expired };
}

// --- eligibility -------------------------------------------------------------------

/** Medical clearance as medical reports it (§14.3, `medical-status-changed`). */
export type MedicalClearance = "valid" | "expired" | "unknown";

/**
 * A document an athlete must hold to play — satisfied by any one of `anyOf`.
 * Scoped to programmes (sports) and/or seasons; null = everywhere.
 */
export interface DocumentRequirement {
  id: string;
  label: string;
  anyOf: readonly DocumentType[];
  sportKeys: readonly SportKey[] | null;
  seasonIds: readonly Id<"season">[] | null;
}

/** The academy default: proof of identity everywhere, an annual medical form for every programme. */
export const DEFAULT_DOCUMENT_REQUIREMENTS: readonly DocumentRequirement[] = [
  {
    id: "identity",
    label: "Proof of identity",
    anyOf: ["passport", "national_id", "emirates_id", "gcc_id", "birth_certificate"],
    sportKeys: null,
    seasonIds: null,
  },
  {
    id: "medical",
    label: "Medical form",
    anyOf: ["medical_form"],
    sportKeys: null,
    seasonIds: null,
  },
];

export function requirementsFor(
  reqs: readonly DocumentRequirement[],
  where: { sportKey: SportKey; seasonId: Id<"season"> },
): DocumentRequirement[] {
  return reqs.filter(
    (r) =>
      (r.sportKeys === null || r.sportKeys.includes(where.sportKey)) &&
      (r.seasonIds === null || r.seasonIds.includes(where.seasonId)),
  );
}

export type CheckState = "pass" | "warn" | "fail";
export type EligibilityStatus = "eligible" | "action_needed" | "ineligible";

export interface EligibilityCheck {
  key: "age" | "documents" | "medical";
  state: CheckState;
  label: string;
  detail: string;
}

export interface RequirementState {
  id: string;
  label: string;
  /** The best document that meets it (valid over expiring over expired), or null. */
  documentId: Id<"document"> | null;
  state: "ok" | "expiring" | "expired" | "missing";
}

export interface EligibilityResult {
  status: EligibilityStatus;
  checks: readonly EligibilityCheck[];
  requirements: readonly RequirementState[];
}

/**
 * The birth-date window an age rule accepts: age on the cut-off between `minAge` and `maxAge`
 * (U10 with a 1 Sep cut-off and 8–9 → 2016-09-02 – 2018-09-01). Inclusive ISO dates.
 */
export function acceptedBirthRange(rule: Pick<AgeRule, "cutoff" | "minAge" | "maxAge">): {
  from: IsoDate;
  to: IsoDate;
} {
  const shift = (years: number): Date => {
    const d = new Date(`${rule.cutoff}T00:00:00Z`);
    const day = d.getUTCDate();
    d.setUTCFullYear(d.getUTCFullYear() - years);
    if (d.getUTCDate() !== day) d.setUTCDate(0); // 29 Feb in a non-leap year → 28 Feb
    return d;
  };
  const from = shift(rule.maxAge + 1);
  from.setUTCDate(from.getUTCDate() + 1);
  const iso = (d: Date) => d.toISOString().slice(0, 10) as IsoDate;
  return { from: iso(from), to: iso(shift(rule.minAge ?? 0)) };
}

const STATUS_RANK: Record<DocumentStatus, number> = { valid: 2, expiring: 1, expired: 0 };

/**
 * Eligibility for one placement (§12.1): age cut-off (M1's `isEligible`),
 * document completeness and medical clearance. Any failing check
 * → ineligible; any warning → action needed.
 */
export function checkEligibility(input: {
  dateOfBirth: IsoDate;
  /** The team's age group ("U10", "Open"). */
  ageGroup: string;
  /** The season's rule for that age group, if any. */
  ageRule: Pick<AgeRule, "cutoff" | "minAge" | "maxAge"> | null;
  documents: readonly Pick<AthleteDocument, "id" | "type" | "expiresOn">[];
  requirements: readonly DocumentRequirement[];
  medicalClearance: MedicalClearance;
  today: IsoDate;
}): EligibilityResult {
  const checks: EligibilityCheck[] = [];

  // Age
  if (input.ageRule) {
    const age = ageOn(input.dateOfBirth, new Date(`${input.ageRule.cutoff}T00:00:00Z`));
    const band =
      input.ageRule.minAge === null
        ? `up to ${input.ageRule.maxAge}`
        : `${input.ageRule.minAge}–${input.ageRule.maxAge}`;
    checks.push(
      isEligible(input.dateOfBirth, input.ageRule)
        ? {
            key: "age",
            state: "pass",
            label: "Age",
            detail: `${age} on ${input.ageRule.cutoff} — ${input.ageGroup} is ${band}`,
          }
        : {
            key: "age",
            state: "fail",
            label: "Age",
            detail: `${age} on ${input.ageRule.cutoff} — outside ${input.ageGroup} (${band})`,
          },
    );
  } else if (parseAgeGroup(input.ageGroup) === null) {
    checks.push({
      key: "age",
      state: "pass",
      label: "Age",
      detail: `${input.ageGroup} has no age limit`,
    });
  } else {
    checks.push({
      key: "age",
      state: "warn",
      label: "Age",
      detail: `No age rule set for ${input.ageGroup} this season`,
    });
  }

  // Documents
  const requirements: RequirementState[] = input.requirements.map((r) => {
    const candidates = input.documents
      .filter((d) => r.anyOf.includes(d.type))
      .map((d) => ({ d, s: documentStatus(d, input.today) }))
      .sort((a, b) => STATUS_RANK[b.s] - STATUS_RANK[a.s]);
    const best = candidates[0];
    return {
      id: r.id,
      label: r.label,
      documentId: best?.d.id ?? null,
      state: !best ? "missing" : best.s === "valid" ? "ok" : best.s,
    };
  });
  const missing = requirements.filter((r) => r.state === "missing" || r.state === "expired");
  const expiring = requirements.filter((r) => r.state === "expiring");
  checks.push(
    missing.length
      ? {
          key: "documents",
          state: "fail",
          label: "Documents",
          detail: missing
            .map((r) => `${r.label} ${r.state === "expired" ? "expired" : "missing"}`)
            .join(" · "),
        }
      : expiring.length
        ? {
            key: "documents",
            state: "warn",
            label: "Documents",
            detail: expiring.map((r) => `${r.label} expiring`).join(" · "),
          }
        : {
            key: "documents",
            state: "pass",
            label: "Documents",
            detail: requirements.length ? "All on file" : "None required",
          },
  );

  // Medical clearance (from medical)
  checks.push(
    input.medicalClearance === "valid"
      ? { key: "medical", state: "pass", label: "Medical clearance", detail: "Cleared to play" }
      : input.medicalClearance === "expired"
        ? { key: "medical", state: "fail", label: "Medical clearance", detail: "Clearance expired" }
        : { key: "medical", state: "warn", label: "Medical clearance", detail: "Not recorded yet" },
  );

  const status: EligibilityStatus = checks.some((c) => c.state === "fail")
    ? "ineligible"
    : checks.some((c) => c.state === "warn")
      ? "action_needed"
      : "eligible";
  return { status, checks, requirements };
}

const ELIGIBILITY_RANK: Record<EligibilityStatus, number> = {
  eligible: 0,
  action_needed: 1,
  ineligible: 2,
};
/** The worst of several placements' statuses; no placements → null. */
export function worstEligibility(statuses: readonly EligibilityStatus[]): EligibilityStatus | null {
  if (!statuses.length) return null;
  return statuses.reduce((w, s) => (ELIGIBILITY_RANK[s] > ELIGIBILITY_RANK[w] ? s : w));
}

/** Console status vocabulary (spec 051 D9): eligibility and attention are separate dimensions. */
export type EligibilityDimension = "eligible" | "ineligible" | "partial" | "unknown";
export type AttentionDimension = "action_required" | "blocked";

/**
 * Splits a placement's eligibility into its two dimensions: whether the athlete may play
 * (eligibility) and whether staff must act (attention). Not placed → unknown, nothing to do.
 */
export function eligibilityDimensions(status: EligibilityStatus | null): {
  eligibility: EligibilityDimension;
  attention: AttentionDimension | null;
} {
  if (status === "ineligible") return { eligibility: "ineligible", attention: "blocked" };
  if (status === "action_needed") return { eligibility: "partial", attention: "action_required" };
  return { eligibility: status ?? "unknown", attention: null };
}

// --- enrollment --------------------------------------------------------------------

export const MAX_JERSEY = 99;

/**
 * Why `athlete` can't join `team`, or null. Multi-sport is fine; one active
 * enrollment per athlete per team; jersey numbers unique per team; capacity.
 */
export function checkEnrollment(input: {
  athlete: { firstName: string; status: AthleteStatus };
  team: Pick<Team, "id" | "name" | "status" | "capacity">;
  season: Pick<Season, "name" | "status"> | null;
  /** The team's active enrollments. */
  teamEnrollments: readonly Pick<Enrollment, "athleteId" | "jerseyNumber">[];
  /** The athlete's active enrollments. */
  athleteEnrollments: readonly Pick<Enrollment, "teamId">[];
  jerseyNumber: number | null;
}): string | null {
  const { athlete, team, season } = input;
  if (athlete.status === "archived")
    return `${athlete.firstName} is archived — reactivate before enrolling`;
  if (team.status !== "active") return `${team.name} is archived`;
  if (season && (season.status === "closed" || season.status === "archived"))
    return `${season.name} is ${season.status}`;
  if (input.athleteEnrollments.some((e) => e.teamId === team.id))
    return `${athlete.firstName} is already on ${team.name}`;
  if (input.jerseyNumber !== null) {
    if (
      !Number.isInteger(input.jerseyNumber) ||
      input.jerseyNumber < 0 ||
      input.jerseyNumber > MAX_JERSEY
    )
      return `Jersey numbers are whole numbers 0–${MAX_JERSEY}`;
    if (input.teamEnrollments.some((e) => e.jerseyNumber === input.jerseyNumber))
      return `#${input.jerseyNumber} is already taken on ${team.name}`;
  }
  if (input.teamEnrollments.length >= team.capacity)
    return `${team.name} is full (${input.teamEnrollments.length}/${team.capacity})`;
  return null;
}

export const ENROLLMENT_END_REASONS: Readonly<Record<EnrollmentEndReason, string>> = {
  transfer: "Transferred",
  left: "Left the academy",
  season_end: "Season ended",
  removed: "Removed from the team",
  archived: "Athlete archived",
  other: "Other",
};

/** Why an enrollment can't end on `endedOn` for `reason`, or null. Transfers end enrollments themselves. */
export function checkEndEnrollment(
  e: Pick<Enrollment, "startedOn" | "endedOn">,
  endedOn: IsoDate,
  reason: EnrollmentEndReason,
): string | null {
  if (e.endedOn !== null) return "This enrollment has already ended";
  if (reason === "transfer") return "Use a transfer to move an athlete between teams";
  if (!isIsoDate(endedOn)) return "End date must be a date (YYYY-MM-DD)";
  if (endedOn < e.startedOn) return "An enrollment can't end before it started";
  return null;
}

// --- transfers (§9.1) --------------------------------------------------------------

/** team → team in one branch, or branch → branch in one tenant. Cross-tenant moves are the People module's (§2.2). */
export type TransferKind = "team" | "branch";
export type TransferStatus = "requested" | "approved" | "rejected" | "completed" | "cancelled";

export const TRANSFER_TRANSITIONS: Readonly<Record<TransferStatus, readonly TransferStatus[]>> = {
  requested: ["approved", "rejected", "cancelled"],
  approved: ["completed", "cancelled"],
  rejected: [],
  completed: [],
  cancelled: [],
};
export const OPEN_TRANSFER_STATUSES: readonly TransferStatus[] = ["requested", "approved"];

/** What the new enrollment inherits from the one it replaces. */
export interface TransferCarryOver {
  /** Skill-card attribute values (per-branch data, D1 — off by default across branches). */
  attributes: boolean;
  squadRole: boolean;
  jerseyNumber: boolean;
}

export function defaultCarryOver(kind: TransferKind): TransferCarryOver {
  return kind === "team"
    ? { attributes: true, squadRole: false, jerseyNumber: false }
    : { attributes: false, squadRole: false, jerseyNumber: false };
}

export interface AthleteTransfer {
  id: Id<"transfer">;
  athleteId: Id<"athlete">;
  kind: TransferKind;
  fromEnrollmentId: Id<"enrollment">;
  fromTeamId: Id<"team">;
  toTeamId: Id<"team">;
  fromBranchScopeId: Id<"scope">;
  toBranchScopeId: Id<"scope">;
  effectiveOn: IsoDate;
  reason: string;
  carryOver: TransferCarryOver;
  status: TransferStatus;
  requestedBy: Id<"user">;
  requestedAt: Iso;
  decidedBy: Id<"user"> | null;
  decidedAt: Iso | null;
  decisionNote: string | null;
  completedBy: Id<"user"> | null;
  completedAt: Iso | null;
  /** The enrollment the completed transfer opened. */
  toEnrollmentId: Id<"enrollment"> | null;
}

export function transferKind(
  from: Pick<Team, "branchScopeId">,
  to: Pick<Team, "branchScopeId">,
): TransferKind {
  return from.branchScopeId === to.branchScopeId ? "team" : "branch";
}

/** Why the transfer can't be requested, or null. */
export function checkTransferRequest(input: {
  athlete: { firstName: string; status: AthleteStatus };
  from: Pick<Enrollment, "id" | "teamId" | "sportKey" | "startedOn" | "endedOn">;
  fromTeam: Pick<Team, "id" | "name">;
  toTeam: Pick<Team, "id" | "name" | "sportKey" | "status" | "capacity">;
  toSeason: Pick<Season, "name" | "status"> | null;
  /** The athlete's active enrollments. */
  athleteEnrollments: readonly Pick<Enrollment, "teamId">[];
  /** Active enrollments on the target team. */
  toTeamCount: number;
  /** The athlete's transfers (any status). */
  transfers: readonly Pick<AthleteTransfer, "fromEnrollmentId" | "status">[];
  effectiveOn: IsoDate;
  reason: string;
}): string | null {
  const { athlete, from, toTeam } = input;
  if (athlete.status === "archived") return `${athlete.firstName} is archived`;
  if (from.endedOn !== null) return "This enrollment has already ended";
  if (from.teamId === toTeam.id) return `${athlete.firstName} is already on ${toTeam.name}`;
  if (from.sportKey !== toTeam.sportKey)
    return `${toTeam.name} is a different sport — end this enrollment and enroll instead`;
  if (toTeam.status !== "active") return `${toTeam.name} is archived`;
  if (
    input.toSeason &&
    (input.toSeason.status === "closed" || input.toSeason.status === "archived")
  )
    return `${input.toSeason.name} is ${input.toSeason.status}`;
  if (input.athleteEnrollments.some((e) => e.teamId === toTeam.id))
    return `${athlete.firstName} is already on ${toTeam.name}`;
  if (
    input.transfers.some(
      (t) => t.fromEnrollmentId === from.id && OPEN_TRANSFER_STATUSES.includes(t.status),
    )
  )
    return `A transfer out of ${input.fromTeam.name} is already open`;
  if (!isIsoDate(input.effectiveOn)) return "Effective date must be a date (YYYY-MM-DD)";
  if (input.effectiveOn < from.startedOn)
    return "A transfer can't take effect before the current enrollment started";
  if (!input.reason.trim()) return "A reason is required";
  if (input.reason.trim().length > 200) return "Keep the reason under 200 characters";
  if (input.toTeamCount >= toTeam.capacity)
    return `${toTeam.name} is full (${input.toTeamCount}/${toTeam.capacity})`;
  return null;
}

/** Why the transfer can't move to `to`, or null. */
export function checkTransferTransition(
  t: Pick<AthleteTransfer, "status">,
  to: TransferStatus,
): string | null {
  if (!TRANSFER_TRANSITIONS[t.status].includes(to))
    return `A ${t.status} transfer can't be ${to === "approved" ? "approved" : to === "rejected" ? "rejected" : to}`;
  return null;
}

/** Why an approved transfer can't complete today, or null. Future-dated transfers wait for their date. */
export function checkTransferCompletion(
  t: Pick<AthleteTransfer, "status" | "effectiveOn">,
  today: IsoDate,
): string | null {
  const why = checkTransferTransition(t, "completed");
  if (why) return t.status === "requested" ? "The transfer needs approval first" : why;
  if (t.effectiveOn > today) return `Takes effect on ${t.effectiveOn}`;
  return null;
}

/**
 * Completing a transfer never mutates identity or deletes history: the old
 * enrollment closes (`endedOn` = effective date, `endReason: "transfer"`,
 * `transferId`), a new one opens on the target team.
 */
export function planTransferCompletion(
  t: Pick<AthleteTransfer, "id" | "effectiveOn" | "carryOver">,
  from: Enrollment,
  toTeam: Pick<Team, "id" | "seasonId" | "sportKey">,
  newEnrollmentId: Id<"enrollment">,
): { closed: Enrollment; opened: Enrollment } {
  const closed: Enrollment = {
    ...from,
    endedOn: t.effectiveOn,
    endReason: "transfer",
    transferId: t.id,
  };
  const opened: Enrollment = {
    id: newEnrollmentId,
    athleteId: from.athleteId,
    teamId: toTeam.id,
    seasonId: toTeam.seasonId,
    sportKey: toTeam.sportKey,
    squadRole: t.carryOver.squadRole ? from.squadRole : "player",
    jerseyNumber: t.carryOver.jerseyNumber ? from.jerseyNumber : null,
    startedOn: t.effectiveOn,
    endedOn: null,
    endReason: null,
    transferId: t.id,
    attributeSetVersion: from.attributeSetVersion,
    attributes: t.carryOver.attributes ? { ...from.attributes } : {},
  };
  return { closed, opened };
}

// --- career timeline ---------------------------------------------------------------

export type TimelineKind =
  | "joined"
  | "left"
  | "transferred"
  | "transfer_pending"
  | "status"
  | "award";

export interface TimelineEntry {
  id: string;
  on: IsoDate;
  kind: TimelineKind;
  title: string;
  detail: string | null;
}

type TimelineEnrollment = Pick<
  Enrollment,
  "id" | "startedOn" | "endedOn" | "endReason" | "transferId"
> & { teamName: string; branchName: string; seasonName: string };
type TimelineTransfer = Pick<
  AthleteTransfer,
  "id" | "kind" | "status" | "effectiveOn" | "reason" | "requestedAt" | "toEnrollmentId"
> & { fromTeamName: string; toTeamName: string; fromBranchName: string; toBranchName: string };

const KIND_ORDER: Record<TimelineKind, number> = {
  status: 0,
  transferred: 1,
  transfer_pending: 2,
  joined: 3,
  left: 4,
  award: 5,
};

/**
 * The career timeline (§12.1): enrollments, transfers, status changes and
 * awards (placeholder until M11), newest first. A transfer shows as one entry,
 * not as the "left" + "joined" pair it produced.
 */
export function buildCareerTimeline(input: {
  enrollments: readonly TimelineEnrollment[];
  transfers: readonly TimelineTransfer[];
  statusChanges: readonly Pick<AthleteStatusChange, "to" | "action" | "reason" | "at">[];
  awards?: readonly { id: string; on: IsoDate; title: string; detail: string | null }[];
}): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const openedByTransfer = new Set(
    input.transfers
      .filter((t) => t.status === "completed" && t.toEnrollmentId)
      .map((t) => t.toEnrollmentId as string),
  );
  for (const e of input.enrollments) {
    if (!openedByTransfer.has(e.id))
      out.push({
        id: `join:${e.id}`,
        on: e.startedOn,
        kind: "joined",
        title: `Joined ${e.teamName}`,
        detail: `${e.seasonName} · ${e.branchName}`,
      });
    if (e.endedOn && e.endReason !== "transfer")
      out.push({
        id: `left:${e.id}`,
        on: e.endedOn,
        kind: "left",
        title: `Left ${e.teamName}`,
        detail: e.endReason ? ENROLLMENT_END_REASONS[e.endReason] : null,
      });
  }
  for (const t of input.transfers) {
    if (t.status === "completed")
      out.push({
        id: `trf:${t.id}`,
        on: t.effectiveOn,
        kind: "transferred",
        title: `Moved to ${t.toTeamName}`,
        detail:
          t.kind === "branch"
            ? `From ${t.fromTeamName}, ${t.fromBranchName} → ${t.toBranchName}${t.reason ? ` · ${t.reason}` : ""}`
            : `From ${t.fromTeamName}${t.reason ? ` · ${t.reason}` : ""}`,
      });
    else if (OPEN_TRANSFER_STATUSES.includes(t.status))
      out.push({
        id: `trf:${t.id}`,
        on: t.requestedAt.slice(0, 10),
        kind: "transfer_pending",
        title: `Transfer to ${t.toTeamName} ${t.status === "approved" ? "approved" : "requested"}`,
        detail: `Effective ${t.effectiveOn}${t.reason ? ` · ${t.reason}` : ""}`,
      });
  }
  for (const [i, s] of input.statusChanges.entries())
    out.push({
      id: `status:${i}:${s.at}`,
      on: s.at.slice(0, 10),
      kind: "status",
      title:
        s.action === "suspend" ? "Suspended" : s.action === "archive" ? "Archived" : "Reactivated",
      detail: s.reason,
    });
  for (const a of input.awards ?? [])
    out.push({ id: `award:${a.id}`, on: a.on, kind: "award", title: a.title, detail: a.detail });
  return out.sort((a, b) => b.on.localeCompare(a.on) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}
