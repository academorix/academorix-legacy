/*
 * Access grants — Settings → Users & access. Over http these are the iam service's
 * `/iam/grants` endpoints (`services/platform/iam/api.ts`); the fixture keeps them in memory, seeded
 * from the demo world's console roles and coach assignments.
 *
 * A grant gives a role (or one permission) on a scope node and covers everything below it.
 * Decisions (`check`, "explain access") always come from `@academorix/iam` — these methods
 * only store and list rows. A grant's role and place are fixed once given: to change either,
 * revoke it and give a new one (the server only edits the end date, note and conditions).
 */

export interface AccessGrantView {
  id: string;
  /** The user's public id (`usr_…`). */
  subjectUserId: string;
  /**
   * Who the grant is for, when the server says (the fixture does; the iam service's wire
   * grant carries only the id, so the page falls back to the staff list and then to a label).
   */
  subjectName?: string | null;
  subjectEmail?: string | null;
  role: string | null;
  permission: string | null;
  scopeId: string;
  scopePath: string;
  conditions: readonly string[];
  startsAt: string | null;
  expiresAt: string | null;
  note: string | null;
  /** `active | scheduled | expired | revoked` */
  status: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface GiveAccessGrantInput {
  idempotencyKey: string;
  subjectUserId: string;
  /** Exactly one of `role` / `permission`. */
  role?: string | null;
  permission?: string | null;
  scopeId: string;
  conditions?: readonly string[];
  startsAt?: string | null;
  expiresAt?: string | null;
  note?: string | null;
}

export interface ChangeAccessGrantInput {
  idempotencyKey: string;
  id: string;
  expiresAt?: string | null;
  note?: string | null;
  conditions?: readonly string[];
}

export interface AccessApi {
  /** `GET /iam/grants` (all pages). Active grants unless `includeRevoked`. Needs `iam.grants.view`. */
  accessGrants(query?: {
    subjectUserId?: string;
    includeRevoked?: boolean;
  }): Promise<readonly AccessGrantView[]>;
  /** `POST /iam/grants` — needs `iam.grants.manage` on the node; the plan caps staff logins. */
  giveAccessGrant(input: GiveAccessGrantInput): Promise<AccessGrantView>;
  /** `PATCH /iam/grants/:id` — end date, note, conditions. */
  changeAccessGrant(input: ChangeAccessGrantInput): Promise<AccessGrantView>;
  /** `PUT /iam/grants/:id/revoke` — soft; a second call is a no-op. */
  revokeAccessGrant(id: string): Promise<AccessGrantView>;
}
