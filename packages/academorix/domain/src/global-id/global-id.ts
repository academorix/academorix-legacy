/**
 * Academorix ID — one platform-wide identity per person, separate from any
 * academy's athlete record, so an athlete who trains at two academies (or moves)
 * can carry their history with the family's consent.
 *
 * Privacy by design:
 * - The registry holds only what verification needs: the id, the date of birth
 *   and a pointer to the home record. No name, no contact, nothing medical.
 * - Lookup answers exactly `{ found }` — true only when the id AND date of birth
 *   match. A wrong DOB and an unknown id are indistinguishable. Lookups are rate
 *   limited per caller and every one is logged.
 * - A link shares nothing until the guardian (or the athlete, if an adult)
 *   approves, and then only the fields they ticked. Medical and safeguarding data
 *   are not shareable at all — not by type (the shareable profile has no such
 *   field) and not at run time (the projection is an allow-list).
 * - Either side can end a link; revoking stops every future read.
 *
 * The real registry is a platform service with its own data-residency decision;
 * this module is the rule set both the fixture and that service run.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import { ADULT_AGE } from "../people/athletes";
import type { SportKey } from "../sports/sports";

// --- the registry ------------------------------------------------------------------------------

export interface GlobalPerson {
  id: Id<"person">;
  dateOfBirth: IsoDate;
  /** Where the record the family controls lives. */
  homeTenantId: Id<"tenant">;
  homeAthleteId: Id<"athlete">;
  createdAt: Iso;
}

const ID_BODY = /^[0-9A-Z]{12}$/;

/** `per_01JZAIN7F3K9` → `01JZ-AIN7-F3K9` (what families read out and staff type). */
export function formatAcademorixId(id: Id<"person"> | string): string {
  const body = id.startsWith("per_") ? id.slice(4) : id;
  return ID_BODY.test(body) ? `${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8)}` : body;
}

/** Accepts `per_…`, `01JZ-AIN7-F3K9`, spaces, lower case. Null when it can't be an id. */
export function normalizeAcademorixId(input: string): Id<"person"> | null {
  const raw = input.trim().replace(/^per_/i, "").replace(/[\s-]/g, "").toUpperCase();
  return ID_BODY.test(raw) ? (`per_${raw}` as Id<"person">) : null;
}

export interface LookupQuery {
  personId: string;
  dateOfBirth: IsoDate;
}

/** The only thing a lookup ever returns. */
export interface LookupResult {
  found: boolean;
}

/**
 * `{ found: true }` only for a matching id + date of birth. Both fields are always
 * compared, and nothing else about the person is read or returned.
 */
export function lookupPerson(
  registry: readonly Pick<GlobalPerson, "id" | "dateOfBirth">[],
  q: LookupQuery,
): LookupResult {
  const id = normalizeAcademorixId(q.personId);
  const dob = typeof q.dateOfBirth === "string" ? q.dateOfBirth.trim() : "";
  let found = false;
  for (const p of registry) {
    const idMatch = id !== null && p.id === id;
    const dobMatch = p.dateOfBirth === dob;
    found = found || (idMatch && dobMatch);
  }
  return { found };
}

// --- rate limiting + the lookup log ----------------------------------------------------------------

export interface LookupLimit {
  max: number;
  windowMs: number;
}

/** 10 lookups per caller per hour. */
export const LOOKUP_LIMIT: LookupLimit = { max: 10, windowMs: 3_600_000 };

/** One logged lookup. The queried id is kept as a hint (last 4) — the log isn't a second registry. */
export interface LookupLogEntry {
  at: Iso;
  /** `tenantId:userId` — the limit is per person per academy. */
  callerKey: string;
  tenantId: Id<"tenant">;
  userId: Id<"user">;
  queriedHint: string;
  found: boolean;
  /** Refused by the rate limit (logged too). */
  limited: boolean;
}

export const lookupCallerKey = (tenantId: string, userId: string) => `${tenantId}:${userId}`;

export const queriedHint = (input: string) => {
  const n = normalizeAcademorixId(input);
  return n ? `…${n.slice(-4)}` : "invalid";
};

export function rateLimitState(
  log: readonly Pick<LookupLogEntry, "at" | "callerKey" | "limited">[],
  callerKey: string,
  now: Date,
  limit: LookupLimit = LOOKUP_LIMIT,
): { allowed: boolean; remaining: number; retryAfterMs: number } {
  const since = now.getTime() - limit.windowMs;
  const recent = log
    .filter((e) => e.callerKey === callerKey && !e.limited && Date.parse(e.at) > since)
    .map((e) => Date.parse(e.at))
    .sort((a, b) => a - b);
  const allowed = recent.length < limit.max;
  return {
    allowed,
    remaining: Math.max(0, limit.max - recent.length),
    retryAfterMs: allowed ? 0 : recent[0]! + limit.windowMs - now.getTime(),
  };
}

// --- what can be shared ------------------------------------------------------------------------

export type ShareField = "name" | "dateOfBirth" | "photo" | "sportHistory" | "certificates";

export const SHARE_FIELDS: readonly ShareField[] = [
  "name",
  "dateOfBirth",
  "photo",
  "sportHistory",
  "certificates",
];

export const SHARE_FIELD_LABEL: Readonly<Record<ShareField, string>> = {
  name: "Name",
  dateOfBirth: "Date of birth",
  photo: "Photo",
  sportHistory: "Sport history",
  certificates: "Certificates & awards",
};

/** Categories no link can ever carry — listed so the UI can say so, never selectable. */
export const NEVER_SHARED = ["medical", "safeguarding"] as const;
export const NEVER_SHARED_LABEL: Readonly<Record<(typeof NEVER_SHARED)[number], string>> = {
  medical: "Medical information",
  safeguarding: "Safeguarding records",
};

export const isShareField = (v: string): v is ShareField =>
  (SHARE_FIELDS as readonly string[]).includes(v);

/** Null when every field may be shared; otherwise why not. */
export function validateShareFields(fields: readonly string[]): string | null {
  if (!fields.length) return "Choose at least one thing to share";
  for (const f of fields) {
    if ((NEVER_SHARED as readonly string[]).includes(f))
      return `${NEVER_SHARED_LABEL[f as (typeof NEVER_SHARED)[number]]} can never be shared through a link`;
    if (!isShareField(f)) return `"${f}" can't be shared`;
  }
  if (new Set(fields).size !== fields.length) return "A field is listed twice";
  return null;
}

/** The home record's shareable view. There is deliberately no medical / safeguarding field. */
export interface ShareableProfile {
  firstName: string;
  lastName: string;
  dateOfBirth: IsoDate;
  photoUrl: string | null;
  sportHistory: readonly {
    sportKey: SportKey;
    academyName: string;
    team: string | null;
    from: IsoDate;
    to: IsoDate | null;
  }[];
  certificates: readonly { title: string; issuedOn: IsoDate; issuer: string }[];
}

export interface SharedRecord {
  personId: Id<"person">;
  fields: readonly ShareField[];
  name?: { firstName: string; lastName: string };
  dateOfBirth?: IsoDate;
  photoUrl?: string | null;
  sportHistory?: ShareableProfile["sportHistory"];
  certificates?: ShareableProfile["certificates"];
}

/**
 * Only the granted fields, copied one by one (an allow-list — nothing is spread,
 * so a source object carrying extra keys at run time can't leak them).
 */
export function projectShared(
  personId: Id<"person">,
  source: ShareableProfile,
  fields: readonly ShareField[],
): SharedRecord {
  const granted = SHARE_FIELDS.filter((f) => fields.includes(f));
  const out: SharedRecord = { personId, fields: granted };
  if (granted.includes("name"))
    out.name = { firstName: source.firstName, lastName: source.lastName };
  if (granted.includes("dateOfBirth")) out.dateOfBirth = source.dateOfBirth;
  if (granted.includes("photo")) out.photoUrl = source.photoUrl;
  if (granted.includes("sportHistory"))
    out.sportHistory = source.sportHistory.map((h) => ({
      sportKey: h.sportKey,
      academyName: h.academyName,
      team: h.team,
      from: h.from,
      to: h.to,
    }));
  if (granted.includes("certificates"))
    out.certificates = source.certificates.map((c) => ({
      title: c.title,
      issuedOn: c.issuedOn,
      issuer: c.issuer,
    }));
  return out;
}

// --- link requests ---------------------------------------------------------------------------------

export type PersonLinkStatus =
  | "pending"
  | "approved"
  | "declined"
  | "withdrawn"
  | "revoked"
  | "expired";

export const PERSON_LINK_STATUS_LABEL: Readonly<Record<PersonLinkStatus, string>> = {
  pending: "Awaiting family",
  approved: "Linked",
  declined: "Declined",
  withdrawn: "Withdrawn",
  revoked: "Revoked",
  expired: "Expired",
};

/** An unanswered request lapses after 14 days. */
export const LINK_REQUEST_TTL_DAYS = 14;

export interface PersonLink {
  id: Id<"personLink">;
  personId: Id<"person">;
  requesterTenantId: Id<"tenant">;
  requesterTenantName: string;
  requestedByUserId: Id<"user">;
  /** The requester's own athlete record the link is for (if they have one yet). */
  requesterAthleteId: Id<"athlete"> | null;
  requestedFields: readonly ShareField[];
  /** Why the academy asks — shown to the family verbatim. */
  purpose: string;
  status: PersonLinkStatus;
  /** Set on approval: a subset of `requestedFields` the family chose. */
  grantedFields: readonly ShareField[];
  createdAt: Iso;
  expiresAt: Iso;
  decidedAt: Iso | null;
  decidedByUserId: Id<"user"> | null;
  endedAt: Iso | null;
  endedByUserId: Id<"user"> | null;
  version: number;
}

export interface LinkRequestInput {
  personId: Id<"person">;
  requesterTenantId: Id<"tenant">;
  requesterTenantName: string;
  requestedByUserId: Id<"user">;
  requesterAthleteId: Id<"athlete"> | null;
  requestedFields: readonly string[];
  purpose: string;
}

/** A pending request past its expiry reads as expired. */
export function effectiveLinkStatus(
  l: Pick<PersonLink, "status" | "expiresAt">,
  now: Date,
): PersonLinkStatus {
  return l.status === "pending" && Date.parse(l.expiresAt) <= now.getTime() ? "expired" : l.status;
}

/** Pending or approved — at most one per person per requesting academy. */
export const isOpenLink = (l: Pick<PersonLink, "status" | "expiresAt">, now: Date) => {
  const s = effectiveLinkStatus(l, now);
  return s === "pending" || s === "approved";
};

export function createLinkRequest(
  input: LinkRequestInput,
  ctx: {
    id: Id<"personLink">;
    now: Date;
    person: Pick<GlobalPerson, "id" | "homeTenantId">;
    existing: readonly PersonLink[];
  },
): { ok: true; link: PersonLink } | { ok: false; reason: string } {
  if (ctx.person.homeTenantId === input.requesterTenantId)
    return { ok: false, reason: "This person's record is already at your academy" };
  const fieldProblem = validateShareFields(input.requestedFields);
  if (fieldProblem) return { ok: false, reason: fieldProblem };
  const purpose = input.purpose.trim();
  if (purpose.length < 10)
    return { ok: false, reason: "Tell the family why (at least 10 characters)" };
  if (purpose.length > 500) return { ok: false, reason: "Keep the reason under 500 characters" };
  if (
    ctx.existing.some(
      (l) =>
        l.personId === input.personId &&
        l.requesterTenantId === input.requesterTenantId &&
        isOpenLink(l, ctx.now),
    )
  )
    return {
      ok: false,
      reason: "Your academy already has an open request or link for this person",
    };
  const at = ctx.now.toISOString();
  return {
    ok: true,
    link: {
      id: ctx.id,
      personId: input.personId,
      requesterTenantId: input.requesterTenantId,
      requesterTenantName: input.requesterTenantName,
      requestedByUserId: input.requestedByUserId,
      requesterAthleteId: input.requesterAthleteId,
      requestedFields: SHARE_FIELDS.filter((f) => input.requestedFields.includes(f)),
      purpose,
      status: "pending",
      grantedFields: [],
      createdAt: at,
      expiresAt: new Date(ctx.now.getTime() + LINK_REQUEST_TTL_DAYS * 86_400_000).toISOString(),
      decidedAt: null,
      decidedByUserId: null,
      endedAt: null,
      endedByUserId: null,
      version: 1,
    },
  };
}

/** Age in whole years on `on`. */
export function ageOnDate(dateOfBirth: IsoDate, on: IsoDate): number {
  const [y, m, d] = dateOfBirth.split("-").map(Number) as [number, number, number];
  const [oy, om, od] = on.split("-").map(Number) as [number, number, number];
  return oy - y - (om < m || (om === m && od < d) ? 1 : 0);
}

/**
 * Who answers for this person: the athlete themselves once an adult (if they have
 * an account), otherwise their guardians at the home academy.
 */
export function linkDeciders(
  home: {
    dateOfBirth: IsoDate;
    athleteUserId: Id<"user"> | null;
    guardianUserIds: readonly Id<"user">[];
  },
  today: IsoDate,
): { who: "self" | "guardians"; userIds: readonly Id<"user">[] } {
  if (ageOnDate(home.dateOfBirth, today) >= ADULT_AGE && home.athleteUserId)
    return { who: "self", userIds: [home.athleteUserId] };
  return { who: "guardians", userIds: home.guardianUserIds };
}

export function decideLink(
  link: PersonLink,
  d: { approve: boolean; fields?: readonly string[]; byUserId: Id<"user"> },
  now: Date,
): { ok: true; link: PersonLink } | { ok: false; reason: string } {
  const status = effectiveLinkStatus(link, now);
  if (status !== "pending")
    return {
      ok: false,
      reason: `This request is ${PERSON_LINK_STATUS_LABEL[status].toLowerCase()}`,
    };
  const at = now.toISOString();
  if (!d.approve)
    return {
      ok: true,
      link: {
        ...link,
        status: "declined",
        grantedFields: [],
        decidedAt: at,
        decidedByUserId: d.byUserId,
        version: link.version + 1,
      },
    };
  const fields = d.fields ?? [];
  const problem = validateShareFields(fields);
  if (problem) return { ok: false, reason: problem };
  const extra = fields.filter((f) => !link.requestedFields.includes(f as ShareField));
  if (extra.length) return { ok: false, reason: "You can only share what the academy asked for" };
  return {
    ok: true,
    link: {
      ...link,
      status: "approved",
      grantedFields: SHARE_FIELDS.filter((f) => fields.includes(f)),
      decidedAt: at,
      decidedByUserId: d.byUserId,
      version: link.version + 1,
    },
  };
}

/**
 * Ends a link. The family revokes an approved link (or declines by revoking a
 * pending one); the requesting academy withdraws a pending request or ends an
 * approved link. Nothing is readable afterwards.
 */
export function endLink(
  link: PersonLink,
  by: { side: "family" | "requester"; userId: Id<"user"> },
  now: Date,
): { ok: true; link: PersonLink } | { ok: false; reason: string } {
  const status = effectiveLinkStatus(link, now);
  if (status !== "pending" && status !== "approved")
    return {
      ok: false,
      reason: `This link is already ${PERSON_LINK_STATUS_LABEL[status].toLowerCase()}`,
    };
  const next: PersonLinkStatus =
    status === "pending" ? (by.side === "requester" ? "withdrawn" : "declined") : "revoked";
  return {
    ok: true,
    link: {
      ...link,
      status: next,
      grantedFields: [],
      ...(status === "pending" ? { decidedAt: now.toISOString(), decidedByUserId: by.userId } : {}),
      endedAt: now.toISOString(),
      endedByUserId: by.userId,
      version: link.version + 1,
    },
  };
}

/** The shared record, or null when the link doesn't allow a read right now. */
export function readShared(
  link: PersonLink,
  source: ShareableProfile,
  now: Date,
): SharedRecord | null {
  if (effectiveLinkStatus(link, now) !== "approved" || !link.grantedFields.length) return null;
  return projectShared(link.personId, source, link.grantedFields);
}
