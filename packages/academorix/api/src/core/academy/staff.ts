import type {
  AvatarConfigWire,
  CoachRole,
  Id,
  ImportJobFields,
  NamingRulesView,
  SportKey,
  Staff,
  StaffPhotoMode,
  StaffAssignment,
  StaffAssignmentRole,
  StaffPhotoStatus,
  StaffTitle,
  StaffTransfer,
  Team,
  TeamLevel,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/*
 * Staff + team setup for the pilot console (BE-2, 2026-09-30):
 *
 * - `saveTeam` creates (no `teamId`: a new team node under the branch) or edits a team — its
 *   season, sport, age group, level, capacity and coaches. `teams.create` on the branch.
 * - Staff invites: an owner / admin invites a coach / head coach (on their teams) or a
 *   front-desk member by email; the invitee signs in with that address and accepts, which gives
 *   the membership, the role and their staff record. Open invites count against the plan's
 *   staff logins (Free: the owner only → `failed_precondition` with the plan-limit field).
 * The invite email carries a short code on the console (`/i/K7QM-4XPA`, ACA-2144): the console
 *   exchanges it once for an httpOnly pending-invite cookie, then `pendingStaffInvite` and
 *   `acceptStaffInvite` read that cookie. The code never rides in a URL, history or `?next=`.
 */

export type StaffInviteRole =
  | "coach"
  | "head_coach"
  | "front_desk"
  | "admin"
  | "branch_manager"
  | "finance"
  | "medical"
  /** An academy-defined role (ADR 0032): `custom:<rol_…>`. */
  | `custom:${string}`;
export type StaffInviteStatus = "pending" | "accepted" | "revoked" | "expired";

export interface StaffInviteView {
  id: Id<"staffInvite">;
  email: string;
  name: string;
  role: StaffInviteRole;
  /** The nodes the role goes on: the teams, or the academy root for front desk. */
  scopeIds: readonly Id<"scope">[];
  status: StaffInviteStatus;
  invitedByName: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
}

export interface StaffInviteList {
  invites: readonly StaffInviteView[];
  /** Staff logins in use and invites still open (both count against the plan). */
  staffLogins: { used: number; pending: number };
  canInvite: boolean;
}

export interface TeamDraft {
  /** Omit to create. */
  teamId?: Id<"team">;
  branchScopeId: Id<"scope">;
  seasonId: Id<"season"> | null;
  name: string;
  sportKey: SportKey;
  ageGroup: string;
  level: TeamLevel;
  capacity: number;
  status?: Team["status"];
  coaches: readonly { staffId: Id<"staff">; role: CoachRole }[];
  /**
   * Create only (ACA-1841): the academy's team naming-rule prefix staff kept, as offered
   * (`namePrefixOptions("team", rules, { ageGroup })`), put in front of `name`, never twice. Omit
   * to keep the name exactly as typed. Refused while `tenancy.namingRules` is off.
   */
  namePrefix?: string | null;
}

export interface BranchNotes {
  notes: string;
  /** Who saved them last, and when; null until first saved. */
  notesEditedBy: string | null;
  notesEditedAt: string | null;
}

export interface BranchStaffView extends BranchNotes {
  /** People granted a role at or under the branch. */
  staff: readonly {
    staffId: Id<"staff">;
    name: string;
    role: string;
    email: string;
    teams: readonly {
      id: Id<"team">;
      name: string;
      sportKey: SportKey;
      ageGroup: string;
      level: string;
    }[];
  }[];
}

export interface TeamImportResult extends ImportJobFields {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly {
    line: number;
    raw: Readonly<Record<string, string>>;
    errors: readonly { field: string; message: string }[];
  }[];
  /** Teams created inside the request (empty on a dry run or when the commit was queued). */
  created: readonly string[];
  /** Rows not created, each with a reason safe to show. */
  failed: readonly { line: number; reason: string }[];
}

/** The staff CSV report (row 12.28): one invite per valid row; same shape as the team import. */
export type StaffImportResult = TeamImportResult;

// --- staff official photos (2026-11-14, services/platform/tenancy/src/modules/staff/actions/staff-photos.action.ts) -----------------

/** The caller's own official photo in the active academy (`GET /tenancy/staff/me/photo`). */
export interface MyStaffPhoto {
  /** The caller holds a staff role here (only then may they add a photo). */
  eligible: boolean;
  /** Their staff record; null until their first photo creates it (a founding owner). */
  staffId: Id<"staff"> | null;
  status: StaffPhotoStatus;
  /** The approved photo: a 5-minute link to the 1024 px copy, while they hold a staff role here. */
  approved: { url: string; expiresAt: string; approvedAt: string } | null;
  /** The waiting photo; `url` (1024 px) once it has been checked and its copy made. */
  pending: {
    url: string | null;
    state: "checking" | "ready" | "failed";
    submittedAt: string;
  } | null;
  /** The last rejection (cleared by the next photo). */
  rejection: { reason: string; rejectedAt: string } | null;
  /** `staff.officialPhoto.missing`: `block` means no new team / session assignment without one. */
  mode: StaffPhotoMode;
}

/** One staff member in the review queue. URLs are 5-minute links to derived copies. */
export interface StaffPhotoRow {
  staffId: Id<"staff">;
  userId: Id<"user">;
  name: string;
  /** Title key (`head_coach`, `coach`, `assistant_coach`, `front_desk`, `admin`). */
  title: string;
  /** Their drawn character (preset ids), the fallback while there is no photo; null = default. */
  avatar: AvatarConfigWire | null;
  status: StaffPhotoStatus;
  /** "Photo needed" = `!hasApproved`. */
  hasApproved: boolean;
  submittedAt: string | null;
  /** The waiting file the reviewer sees; send it back with the decision (optimistic check). */
  pendingFileId: Id<"file"> | null;
  /** The waiting photo, 1024 px (null while it is checked). */
  pendingUrl: string | null;
  /** The approved photo, 256 px. */
  approvedUrl: string | null;
  rejection: { reason: string; rejectedAt: string } | null;
  /** Active teams they coach (who is assigned without a photo). */
  onTeams: number;
}

export type StaffPhotoQueueFilter = "needed" | "pending" | "approved" | "all";

export interface StaffPhotoQueue {
  mode: StaffPhotoMode;
  counts: { staff: number; approved: number; needed: number; pending: number };
  rows: readonly StaffPhotoRow[];
}

/** One approved photo for an avatar: a 5-minute link to the derived copy. */
export interface StaffPhotoLink {
  userId: Id<"user">;
  staffId: Id<"staff">;
  url: string;
  expiresAt: string;
}

export type StaffPhotoSize = "256" | "1024";

/** One branch assignment with its branch's name. */
export interface StaffAssignmentView extends Omit<
  StaffAssignment,
  "id" | "staffId" | "branchScopeId" | "transferId"
> {
  id: Id<"staffAssignment">;
  staffId: Id<"staff">;
  branchScopeId: Id<"scope">;
  branchName: string;
  transferId: Id<"staffTransfer"> | null;
}

/** One branch-to-branch transfer with both branches' names. */
export interface StaffTransferView extends StaffTransfer {
  fromBranchName: string;
  toBranchName: string;
}

/** A staff member's branch history, transfers, current branch, and what the caller may do. */
export interface StaffAssignmentsView {
  staffId: Id<"staff">;
  /** Newest first. */
  assignments: readonly StaffAssignmentView[];
  /** Newest first. */
  transfers: readonly StaffTransferView[];
  current: StaffAssignmentView | null;
  can: { assign: boolean; requestTransfer: boolean };
}

/** One staff transfer in the approvals inbox, with the staff member's name and what the caller may do. */
export interface StaffTransferInboxItem extends StaffTransferView {
  staffName: string;
  /** Approve or reject (`structure.edit` on the target branch, still waiting). */
  canDecide: boolean;
  /** Cancel (the requester, or `structure.edit` on either branch). */
  canCancel: boolean;
}

/** The academy's staff transfer approvals inbox, narrowed by the server to what the caller may act on. */
export interface StaffTransferInbox {
  /** Waiting for a decision, oldest request first. */
  requested: readonly StaffTransferInboxItem[];
  /** Approved and waiting for their date, soonest first. */
  approved: readonly StaffTransferInboxItem[];
}

/** One of the caller's own approved photos in another academy (ACA-1473). */
export interface StaffPhotoElsewhere {
  academyId: Id<"tenant">;
  academyName: string;
  approvedAt: string;
  /** 256 px, signed for 5 minutes, for the caller alone; null while it can't be signed. */
  url: string | null;
  expiresAt: string | null;
}

/** `GET /tenancy/staff/me/photo/elsewhere` (ACA-1473). */
export interface StaffPhotosElsewhere {
  /** This academy's name, for the consent sentence. */
  academyName: string;
  consentVersion: string;
  photos: readonly StaffPhotoElsewhere[];
}

export interface StaffApi {
  /** `GET /tenancy/staff/:staffId/assignments` — branch history, transfers and the current branch. */
  staffAssignments(input: { staffId: Id<"staff"> }): Promise<StaffAssignmentsView>;
  /** `POST /tenancy/staff/:staffId/assignments` — the first branch assignment (`structure.edit` there). */
  assignStaff(
    input: Idempotent & {
      staffId: Id<"staff">;
      branchScopeId: Id<"scope">;
      role: StaffAssignmentRole;
      effectiveFrom: string;
    },
  ): Promise<StaffAssignmentsView>;
  /** `POST /tenancy/staff/:staffId/transfers` — request a move to another branch (`structure.edit` there). */
  requestStaffTransfer(
    input: Idempotent & {
      staffId: Id<"staff">;
      toBranchScopeId: Id<"scope">;
      role: StaffAssignmentRole;
      effectiveOn: string;
      reason: string;
    },
  ): Promise<StaffAssignmentsView>;
  /** `PUT /tenancy/staff-transfers/:transferId/decision` — approve, reject (note) or cancel; the server decides who may. */
  decideStaffTransfer(
    input: Idempotent & {
      transferId: Id<"staffTransfer">;
      decision: "approve" | "reject" | "cancel";
      note?: string | null;
    },
  ): Promise<StaffAssignmentsView>;
  /** `GET /tenancy/staff-transfers/inbox` — open and approved staff transfers the caller may act on. */
  staffTransferInbox(): Promise<StaffTransferInbox>;
  /** `GET /tenancy/branches/:branchId/staff` — branch staff + notes (`structure.view`). */
  branchStaff(input: { branchScopeId: Id<"scope"> }): Promise<BranchStaffView>;
  /** `PUT /tenancy/branches/:branchId/notes` — replace the notes (`structure.edit`, audited). */
  saveBranchNotes(
    input: Idempotent & { branchScopeId: Id<"scope">; notes: string },
  ): Promise<BranchNotes>;
  saveTeam(input: Idempotent & TeamDraft): Promise<Team>;
  /**
   * `GET /tenancy/naming-rules` (ACA-1841): the academy's name prefixes for new teams, chat groups
   * and channels, the limits and whether the caller may change them (`canManage`, the server's
   * answer). Build the create form's hint with `suggestedName` / `namePrefixOptions` from
   * `@academorix/domain`. `failed_precondition` (`tenancy_naming_rules_off`) while
   * `tenancy.namingRules` is off: show no hint then.
   */
  namingRules(): Promise<NamingRulesView>;
  /**
   * `PUT /tenancy/naming-rules` (ACA-1841): staff with `settings.tenant.edit` at the academy set
   * every kind's prefixes at once (up to ten each; a team prefix may hold `{ageGroup}`;
   * `tenancy_naming_rules_invalid` otherwise). Audited with the prefixes only; refused while the
   * flag is off.
   */
  updateNamingRules(
    input: Idempotent & {
      team: readonly string[];
      group: readonly string[];
      channel: readonly string[];
    },
  ): Promise<NamingRulesView>;
  /** `POST /tenancy/teams/import` — team CSV (row 12.28); dry run = the report only. */
  importTeams(input: Idempotent & { csv: string; dryRun: boolean }): Promise<TeamImportResult>;
  staffInvites(): Promise<StaffInviteList>;
  /** `POST /iam/invites/import` — staff CSV (row 12.28), one invite per row; dry run = report only. */
  importStaffInvites(
    input: Idempotent & { csv: string; dryRun: boolean },
  ): Promise<StaffImportResult>;
  createStaffInvite(
    input: Idempotent & {
      email: string;
      /** Optional: the invitee sets their own; the server falls back to the address. */
      name?: string;
      role: StaffInviteRole;
      /** Coaches' teams; none = academy-wide. Ignored for every other role (held academy-wide). */
      teamIds?: readonly Id<"team">[];
      /** Branch manager: the branch (a node inside the caller's grants) the role is held on; required. */
      scopeId?: Id<"scope">;
    },
  ): Promise<StaffInviteView>;
  /**
   * `staff.photos.review` (owners / admins): `null` removes the staff member's official photo;
   * a `fileId` (an image the caller uploaded with purpose `staff_official_photo`, already checked)
   * adds one on their behalf and approves it at once (`failed_precondition`
   * `tenancy_staff_photo_still_checking` while it is being checked; one's own photo only for the
   * academy's sole reviewer). `photoFileId` is always null.
   */
  setStaffPhoto(
    input: Idempotent & { staffId: Id<"staff">; fileId: Id<"file"> | null },
  ): Promise<{ staffId: Id<"staff">; photoFileId: Id<"file"> | null }>;
  /** `GET /tenancy/staff/me/photo` — the caller's own official photo here. */
  myStaffPhoto(): Promise<MyStaffPhoto>;
  /**
   * `PUT /tenancy/staff/me/photo` — send a photo for approval (`fileId`: uploaded by the caller
   * with purpose `staff_official_photo`), replacing any still waiting; `null` withdraws the waiting
   * photo. Any staff role; the approved photo keeps showing until a new one is approved.
   */
  submitMyStaffPhoto(input: Idempotent & { fileId: Id<"file"> | null }): Promise<MyStaffPhoto>;
  /**
   * `DELETE /tenancy/staff/me/photo` — remove one's own approved photo, at any time and with no
   * reviewer step (SP-8): the file is deleted at once and the character shows again. A waiting
   * photo stays waiting; a new photo is reviewed as before. Nothing to remove answers as it is.
   */
  removeMyStaffPhoto(input: Idempotent): Promise<MyStaffPhoto>;
  /**
   * `GET /tenancy/staff/me/photo/elsewhere` — the caller's own approved photos in their other
   * academies, by academy name (ACA-1473). Empty for someone with no staff role here.
   */
  photosElsewhere(): Promise<StaffPhotosElsewhere>;
  /**
   * `POST /tenancy/staff/me/photo/reuse` — "Use this photo": a fresh copy of the caller's own
   * approved photo from `fromAcademyId` arrives here as their WAITING photo, after they agreed to
   * the consent sentence (`consent: true`) in the wording `consentVersion` (the version the client
   * showed: a missing or older one is `failed_precondition`, ask again). Only the person starts it;
   * the other academy is never told and nothing links the copies.
   */
  reuseMyStaffPhoto(
    input: Idempotent & { fromAcademyId: Id<"tenant">; consent: boolean; consentVersion: string },
  ): Promise<MyStaffPhoto>;
  /** `GET /tenancy/staff/photos` — the review queue (`staff.photos.review`); default `needed`. */
  staffPhotoQueue(input?: { status?: StaffPhotoQueueFilter }): Promise<StaffPhotoQueue>;
  /**
   * `POST /tenancy/staff/:staffId/photo/review` — approve or reject (a reason, 3–200 characters,
   * one line) the waiting photo `pendingFileId`. A newer photo is `failed_precondition`
   * (`tenancy_staff_photo_changed`); one's own photo only for the sole reviewer.
   */
  reviewStaffPhoto(
    input: Idempotent & {
      staffId: Id<"staff">;
      decision: "approve" | "reject";
      pendingFileId: Id<"file">;
      reason?: string;
    },
  ): Promise<StaffPhotoRow>;
  /**
   * `GET /tenancy/staff/photos/links` — approved official photos of these users in the active
   * academy (any member). At most 200 ids (sent 100 per request); anyone without one is simply
   * absent. A read: it keeps working while the academy is read-only.
   */
  staffPhotoLinks(input: {
    userIds: readonly Id<"user">[];
    size?: StaffPhotoSize;
  }): Promise<{ links: readonly StaffPhotoLink[] }>;
  /** Owner / admin: a staff member's name and title (the sign-in email stays the account's). */
  updateStaff(
    input: Idempotent & { staffId: Id<"staff">; name: string; title: StaffTitle },
  ): Promise<Staff>;
  revokeStaffInvite(input: Idempotent & { inviteId: Id<"staffInvite"> }): Promise<StaffInviteView>;
  /**
   * The signed-in invitee; their account email must be the invited one (else `not_found`).
   * `active: false`: the account's email isn't verified yet — the invite is spent and the
   * membership turns active when they open the verification link (spec 4.1).
   */
  acceptStaffInvite(
    input: Idempotent,
  ): Promise<{ tenantId: Id<"tenant">; role: StaffInviteRole; active: boolean }>;
  /**
   * The invite link, read once (ACA-2144; no sign-in needed): the emailed code, or the token of a
   * link sent before the code existed. Spends it and sets an httpOnly cookie that holds the
   * pending invite for an hour. Answers the academy's public name only; any refusal is
   * `not_found`, and repeated attempts `resource_exhausted`.
   */
  exchangeStaffInvite(
    input: { code: string } | { token: string },
  ): Promise<{ academy: InviteAcademy | null }>;
  /** Whether this browser holds an opened invite (the cookie), and its academy. No sign-in needed. */
  pendingStaffInvite(): Promise<{ pending: boolean; academy: InviteAcademy | null }>;
}

/** The public part of an invite's academy (heading and brand panel of the invite page). */
export interface InviteAcademy {
  id: Id<"tenant">;
  slug: string;
  name: string;
}
