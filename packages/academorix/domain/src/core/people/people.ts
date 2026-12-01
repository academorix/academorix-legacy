import type { AvatarConfigWire } from "../avatars/avatar-config";
import type { Id, Iso, IsoDate } from "../ids";
import type { AttributeValues, SportKey } from "../sports/sports";
import type { Tenant } from "../platform/tenancy";

/** Access role — distinct from a team *position* (head coach, captain). */
export type Role =
  | "owner"
  | "admin"
  | "branch_manager"
  | "head_coach"
  | "coach"
  | "parent_guardian"
  | "athlete"
  | "front_desk"
  | "finance"
  | "medical"
  | "viewer";

/** A scoped grant: a role on a scope path, optionally time-boxed. */
export interface Grant {
  role: Role;
  scopePath: string;
  expiresAt: Iso | null;
}

/**
 * The experience a user is in. One app, one account; the persona picks the
 * tab set. Derived from grants — it never widens what the server allows.
 */
export type Persona = "coach" | "family" | "athlete" | "staff";

export interface User {
  id: Id<"user">;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  /** What the member asked to be called (spec 057 V.35); null / absent until set. */
  preferredName?: string | null;
  /**
   * The character avatar the member built (`avatar-config.ts`); null / absent = their default.
   * A preference made of preset ids, never a photo.
   */
  avatar?: AvatarConfigWire | null;
  avatarUrl: string | null;
  locale: "en" | "ar" | "ru";
  /** Server flag; absent on fixtures. `false` = show the soft verify-email prompt. */
  emailVerified?: boolean;
  /**
   * UAE PASS (ADR 0011): null / absent until linked. `verified` = Emirates ID checked (SOP2/3);
   * the verified EN / AR names prefill empty name fields. Never carries the Emirates ID number.
   */
  verifiedIdentity?: { verified: boolean; nameEn: string | null; nameAr: string | null } | null;
  /**
   * When the account was made (server time); null / absent on older payloads and fixtures. The
   * apps use it to leave a brand-new account's first screens quiet: no "What's new" for a release
   * that shipped before the account existed, no dashboard story on its first day (ACA-2229).
   */
  createdAt?: Iso | null;
}

export interface TenantMembership {
  /** `dataRegion` (ADR 0046): the academy's home region; absent from older payloads. */
  tenant: Pick<Tenant, "id" | "name" | "slug" | "logoUrl" | "brandColor"> &
    Partial<Pick<Tenant, "dataRegion">>;
  personas: readonly Persona[];
}

/** Bootstrap payload (`GET /auth/me`) for the active tenant. */
export interface Me {
  user: User;
  memberships: readonly TenantMembership[];
  activeTenantId: Id<"tenant">;
  personas: readonly Persona[];
  grants: readonly Grant[];
  /** Linked athlete when the user is themselves an athlete (older kids). */
  athleteId: Id<"athlete"> | null;
  staffId: Id<"staff"> | null;
  /** Set for academy staff who may open the web console (owner, admin, …). */
  consoleRole: Role | null;
  /** A platform operator suspended the active academy: show "Suspended — contact support". */
  academySuspended?: boolean;
  /**
   * The academy requires a second factor, the grace period is over and the member has none: the
   * server has emptied `grants` (`consoleRole` is kept) until they enrol (BL 3.1).
   */
  factorEnrolmentDue?: boolean;
  /**
   * The realm in use (the active academy, or its organization) doesn't accept how this session
   * signed in, or it is too old or idle there (ACA-2778): the server withheld the academy and the
   * app sends the person to that realm's sign-in. `slug` is the academy's; null for an organization.
   */
  realmSignIn?: { kind: string; id: string; slug: string | null } | null;
}

export type Gender = "male" | "female";
/**
 * Athlete lifecycle (§12.1): active → suspended → reactivated (active again);
 * archived is a leaver — out of rosters and active lists, history kept.
 */
export type AthleteStatus = "active" | "suspended" | "archived";

export interface Athlete {
  id: Id<"athlete">;
  firstName: string;
  lastName: string;
  dateOfBirth: IsoDate;
  gender: Gender;
  photoUrl: string | null;
  /**
   * The character avatar chosen for the athlete (`avatar-config.ts`); null / absent = their
   * default. Shown wherever the athlete is, to everyone who may see them.
   */
  avatar?: AvatarConfigWire | null;
  /** The day the athlete joined the academy; drives the "new joiner" badge. Absent on fixtures. */
  joinedOn?: IsoDate;
  status: AthleteStatus;
  /** Optional link to the cross-academy Academorix ID — never PII from another tenant. */
  personId: Id<"person"> | null;
  medicalNotes: string | null;
  /**
   * Optimistic-lock version of the profile fields (name, date of birth, gender, medical note):
   * an edit sends it back as `expectedVersion` and a stale one is refused.
   */
  version: number;
}

/**
 * A guardian's relationship to the athlete. Stored values are stable: `"guardian"` is a legal
 * guardian (labelled "Legal guardian"); `grandparent`, `other_relative` and `carer` were added
 * 2026-09-29 so families who aren't a mother and father can say who they are.
 */
export type Relationship =
  | "mother"
  | "father"
  | "grandparent"
  | "guardian"
  | "other_relative"
  | "carer"
  | "other";

export type ConsentKind = "photo" | "medical" | "transport";
export const CONSENT_KINDS: readonly ConsentKind[] = ["photo", "medical", "transport"];

/** Who recorded a guardian's current consent decision, and when (null = never recorded). */
export interface ConsentRecord {
  by: Id<"user"> | null;
  at: Iso | null;
}

export type CommunicationChannel = "push" | "email" | "sms" | "whatsapp";

export interface CommunicationPrefs {
  /** Channels in the guardian's order of preference; at least one. */
  channels: readonly CommunicationChannel[];
  language: "en" | "ar" | "ru";
}

export interface GuardianLink {
  athleteId: Id<"athlete">;
  userId: Id<"user">;
  relationship: Relationship;
  isPrimary: boolean;
  /** This guardian's decision per consent; the athlete's effective consent is the latest decision (see `effectiveConsents`). */
  consents: Record<ConsentKind, boolean>;
  consentLog: Record<ConsentKind, ConsentRecord>;
  /** Contact order, 1 = called first. The primary guardian is always 1. */
  order: number;
  /** Free-text custody arrangement visible to staff (e.g. "Collect only by mother on weekdays"). */
  custodyNote: string | null;
  /**
   * The academy's record under its custody notes: false when this guardian holds no parental
   * authority (they can't help the child back into their own login, ACA-2776). Staff only; absent
   * reads as true.
   */
  parentalAuthority?: boolean;
  /** May collect the athlete from sessions. */
  canPickUp: boolean;
  communication: CommunicationPrefs;
}

export type SquadRole = "player" | "captain" | "trialist";

/** Why an enrollment ended. `transfer` is set only by a completed transfer. */
export type EnrollmentEndReason =
  | "transfer"
  | "left"
  | "season_end"
  | "removed"
  | "archived"
  | "other";

/** An athlete's placement in a team for a season — the attribute host. */
export interface Enrollment {
  id: Id<"enrollment">;
  athleteId: Id<"athlete">;
  teamId: Id<"team">;
  seasonId: Id<"season">;
  sportKey: SportKey;
  squadRole: SquadRole;
  jerseyNumber: number | null;
  startedOn: IsoDate;
  endedOn: IsoDate | null;
  /** Set together with `endedOn`; enrollments are never deleted (append-only history, §9.1). */
  endReason: EnrollmentEndReason | null;
  /** The transfer that closed this enrollment (or opened it — see the transfer record). */
  transferId: Id<"transfer"> | null;
  attributeSetVersion: number;
  attributes: AttributeValues;
}

export type StaffTitle = "head_coach" | "coach" | "assistant_coach" | "front_desk" | "admin";

export interface Staff {
  id: Id<"staff">;
  userId: Id<"user">;
  displayName: string;
  title: StaffTitle;
  avatarUrl: string | null;
  /**
   * Deprecated (2026-11-14): always null from the server. Draw a staff member's approved official
   * photo with `useStaffPhoto(userId)` instead.
   */
  photoFileId?: Id<"file"> | null;
  sports: readonly SportKey[];
}

export type TeamLevel = "foundation" | "development" | "advanced" | "elite";

export interface Team {
  id: Id<"team">;
  scopeId: Id<"scope">;
  scopePath: string;
  branchScopeId: Id<"scope">;
  seasonId: Id<"season">;
  name: string;
  sportKey: SportKey;
  ageGroup: string;
  level: TeamLevel;
  capacity: number;
  status: "active" | "archived";
}

export type CoachRole = "head_coach" | "assistant";

export interface CoachAssignment {
  staffId: Id<"staff">;
  teamId: Id<"team">;
  role: CoachRole;
  startedOn: IsoDate;
  endedOn: IsoDate | null;
}

/** Age in whole years on `onDate`. */
export function ageOn(dateOfBirth: IsoDate, onDate: Date = new Date()): number {
  const dob = new Date(`${dateOfBirth}T00:00:00Z`);
  let age = onDate.getUTCFullYear() - dob.getUTCFullYear();
  const m = onDate.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && onDate.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

export function fullName(p: { firstName: string; lastName: string }): string {
  return `${p.firstName} ${p.lastName}`;
}
