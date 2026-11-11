import type {
  CoachRole,
  Id,
  ImportJobFields,
  SportKey,
  Staff,
  StaffTitle,
  Team,
  TeamLevel,
} from "@academorix/domain";

/*
 * Staff + team setup for the pilot console (BE-2, 2026-09-30):
 *
 * - `saveTeam` creates (no `teamId`: a new team node under the branch) or edits a team — its
 *   season, sport, age group, level, capacity and coaches. `teams.create` on the branch.
 * - Staff invites: an owner / admin invites a coach / head coach (on their teams) or a
 *   front-desk member by email; the invitee signs in with that address and accepts, which gives
 *   the membership, the role and their staff record. Open invites count against the plan's
 *   staff logins (Free: the owner only → `failed_precondition` with the plan-limit field).
 *   The accept link is `/invite/accept?token=…` on the console.
 */

interface Idempotent {
  idempotencyKey: string;
}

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

export interface StaffApi {
  /** `GET /tenancy/branches/:branchId/staff` — branch staff + notes (`structure.view`). */
  branchStaff(input: { branchScopeId: Id<"scope"> }): Promise<BranchStaffView>;
  /** `PUT /tenancy/branches/:branchId/notes` — replace the notes (`structure.edit`, audited). */
  saveBranchNotes(
    input: Idempotent & { branchScopeId: Id<"scope">; notes: string },
  ): Promise<BranchNotes>;
  saveTeam(input: Idempotent & TeamDraft): Promise<Team>;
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
  /** Owner / admin: set (`fileId`) or remove (`null`) a staff member's profile photo. */
  setStaffPhoto(
    input: Idempotent & { staffId: Id<"staff">; fileId: Id<"file"> | null },
  ): Promise<{ staffId: Id<"staff">; photoFileId: Id<"file"> | null }>;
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
    input: Idempotent & { token: string },
  ): Promise<{ tenantId: Id<"tenant">; role: StaffInviteRole; active: boolean }>;
}
