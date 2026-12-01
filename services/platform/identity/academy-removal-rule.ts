/**
 * The pure rules of ending someone's access to an academy (ACA-2773): who may remove whom, who may
 * leave, what happens to each of the person's sessions, and the notice an academy's owners get when
 * the person's API keys stop. No I/O: `academy-removal.ts` reads the facts and applies the answer,
 * and `academy-removal-rule.test.ts` pins every branch.
 *
 * The causes of an ended membership:
 *   - `removed`        an owner or admin removed the person ("Remove from academy");
 *   - `left`           the person left the academy themself ("Leave this academy");
 *   - `deprovisioned`  the organization's directory took the person away (SCIM `active:false`,
 *                      SCIM DELETE, or the last mapped single sign-on group removed) and they hold no
 *                      grant the academy gave directly;
 *   - `account_deleted` the person asked for their account to be deleted, or the erase job erased
 *                      it (ACA-2769, account-deletion-access.ts): every membership they hold ends,
 *                      recorded as ended by the academy (`academy`), so an organization's sync never
 *                      makes it active again.
 *
 * Who ended it (`memberships.ended_via`, migration 48):
 *   - `academy`        the academy itself: "Remove from academy" or "Leave this academy". An
 *                      organization's sync (single sign-on, SCIM, an organization role change) never
 *                      makes such a membership active again; only the academy does, by inviting the
 *                      person back;
 *   - `organization`   the organization took away the person's only way in (its owner, admin or
 *                      directory): the organization giving it back makes the membership active again.
 */

import { toPublicId, tryFromPublicId } from "@academorix/db";
import { notificationIntent, type NotificationIntent } from "@academorix/domain";

/** Why a membership ended; also the `memberships.end_cause` column (migrations 47 and 59). */
export type EndCause = "removed" | "left" | "deprovisioned" | "account_deleted";

/** Every cause, in the order the migration's CHECK lists them. */
export const END_CAUSES = [
  "removed",
  "left",
  "deprovisioned",
  "account_deleted",
] as const satisfies readonly EndCause[];

/** Who ended a membership; also the `memberships.ended_via` column (migration 48). */
export type EndVia = "academy" | "organization";

/** Every way, in the order the migration's CHECK lists them. */
export const END_VIAS: readonly EndVia[] = ["academy", "organization"];

/**
 * The one spelling of a user id (`usr_…`) the rules compare, or null for anything that is not a
 * user id. Public ids decode without regard to letter case, so `usr_ABC…` and `usr_abc…` name the
 * same person: every id from a request is put through this before it is compared with an id the
 * server holds (the caller, the owners), or an upper-cased spelling would slip past the owner and
 * self rules while still naming the owner's row (ACA-2773 D1).
 */
export function canonicalUserId(value: string): string | null {
  const uuid = tryFromPublicId("user", value);
  return uuid ? toPublicId("user", uuid) : null;
}

/** A membership row, as far as the organization's sync needs it. */
export interface HeldFacts {
  status: string;
  /** `memberships.ended_via`, or null for a membership that never ended. */
  endedVia: string | null;
}

/**
 * Whether the academy itself ended this membership (removed the person, or they left), so an
 * organization's sync must leave it ended (ACA-2773 D2): a person removed by the academy does not
 * come back by signing in again through their organization's single sign-on, a SCIM update or an
 * organization role change. Only the academy brings them back (an invite). A membership the
 * organization ended (`organization`) is the organization's to give back.
 */
export function heldByAcademy(m: HeldFacts): boolean {
  return (m.status === "removed" || m.status === "left") && m.endedVia === "academy";
}

/** An ended membership as the family-return rule sees it. */
export interface FamilyReturnFacts extends HeldFacts {
  /** `memberships.ended_at`, or null for a membership that never ended. */
  endedAt: Date | null;
}

/**
 * Whether a family-only `addMembership` (people's guardian path: a link made effective, a waitlist
 * place, a verified address) must leave an ended membership ended (ACA-2769 b1, SAFEGUARDING). A
 * guardian removed from an academy (or who left it, or whose organization took them away) never
 * comes back as family because staff linked them to a sibling, an import named them or a
 * registration found their address. people asks for the return with `readmittedAt`, the time the
 * person accepted a fresh invite that staff confirmed after seeing the earlier end; it counts only
 * when it is later than this end, so a readmission before an earlier removal never covers a later
 * one. Any other caller (a staff invite, an own login, onboarding) is judged as before; an
 * organization's sync by `heldByAcademy`.
 */
export function familyReturnHeld(
  m: FamilyReturnFacts,
  personas: readonly string[],
  readmittedAt: Date | null,
): boolean {
  if (m.status !== "removed" && m.status !== "left") return false;
  if (personas.length === 0 || !personas.every((p) => p === "family")) return false;
  if (readmittedAt && m.endedAt && readmittedAt.getTime() > m.endedAt.getTime()) return false;
  return true;
}

/**
 * The membership status an ended membership takes: `left` for a person who left or deleted their
 * account (their own choice), else `removed`.
 */
export function endedStatusOf(cause: EndCause): "removed" | "left" {
  return cause === "left" || cause === "account_deleted" ? "left" : "removed";
}

/** The audit action recorded for each cause (packages/figentra/audit actions.ts). */
export function auditActionOf(
  cause: EndCause,
):
  | "academy_member.removed"
  | "academy_member.left"
  | "academy_member.deprovisioned"
  | "academy_member.account_deleted" {
  if (cause === "left") return "academy_member.left";
  if (cause === "account_deleted") return "academy_member.account_deleted";
  if (cause === "deprovisioned") return "academy_member.deprovisioned";
  return "academy_member.removed";
}

/**
 * The steps of ending access that follow the membership (ACA-2769 cv, adversarial verify): every
 * step is tried even when an earlier one failed. Before this, one service failing (people's
 * guardian links, say) skipped everything after it: the person's open invites, calendar feeds and
 * live pickup codes stayed live, and the membership's audit entry was never written, because a
 * repeat finds the membership ended and has nothing left to audit. `run` answers `none` for a step
 * that failed and remembers it; `rethrow` throws the first failure once every step has run, so the
 * caller still answers an error (a removal is retried; an account deletion counts the academy as
 * failed and the erase job runs it again).
 */
export interface EndSteps {
  /** Run one step; a failure is remembered and `none` answered instead. */
  run<T>(step: string, fn: () => Promise<T>, none: T): Promise<T>;
  /** The names of the steps that failed, in the order they ran. */
  readonly failed: readonly string[];
  /** Throw the first failure, when a step failed. */
  rethrow(): void;
}

/** A fresh {@link EndSteps}; `onFail` hears each failure as it happens (a log line). */
export function endSteps(onFail: (step: string, error: unknown) => void = () => {}): EndSteps {
  const failed: string[] = [];
  const errors: unknown[] = [];
  return {
    failed,
    async run<T>(step: string, fn: () => Promise<T>, none: T): Promise<T> {
      try {
        return await fn();
      } catch (e) {
        failed.push(step);
        errors.push(e);
        onFail(step, e);
        return none;
      }
    },
    rethrow(): void {
      if (errors.length) throw errors[0];
    },
  };
}

/** The stable codes of the refusals below (`@academorix/domain` error-codes-platform.ts). */
export type RemovalRefusalCode =
  | "identity_remove_yourself_by_leaving"
  | "identity_only_owner_removes_owner"
  | "identity_sole_owner_cannot_leave";

/** A refusal: its stable code and the words the apps show (`error.code.<code>` translates them). */
export interface RemovalRefusal {
  kind: "failed_precondition" | "permission_denied";
  code: RemovalRefusalCode;
  message: string;
}

/** The facts "Remove from academy" is judged on, all read by the server. */
export interface RemovalFacts {
  /** The member asking (`usr_…`, from AuthData). */
  actorUserId: string;
  /** The person to remove (`usr_…`). */
  targetUserId: string;
  /** Who holds an active `owner` grant on the academy root right now (iam.rootOwners). */
  owners: readonly string[];
}

/**
 * Whether "Remove from academy" is refused, or null when it may go ahead. The caller has already
 * checked `iam.grants.manage` on the academy root and a fresh second factor.
 *
 *   - nobody removes themself here: leaving is its own action, with its own sole-owner rule;
 *   - only an owner removes an owner (an admin can't take the academy away from its owner);
 *   - the academy's last owner is never removed.
 */
export function removalRefusal(f: RemovalFacts): RemovalRefusal | null {
  if (f.actorUserId === f.targetUserId)
    return {
      kind: "failed_precondition",
      code: "identity_remove_yourself_by_leaving",
      message: "to take yourself out of this academy, use Leave this academy",
    };
  const targetIsOwner = f.owners.includes(f.targetUserId);
  if (!targetIsOwner) return null;
  if (!f.owners.includes(f.actorUserId))
    return {
      kind: "permission_denied",
      code: "identity_only_owner_removes_owner",
      message: "only an owner can remove an owner",
    };
  if (f.owners.filter((o) => o !== f.targetUserId).length === 0) return soleOwnerRefusal();
  return null;
}

/** The facts "Leave this academy" is judged on. */
export interface LeaveFacts {
  /** The member leaving (`usr_…`, from AuthData). */
  userId: string;
  /** Who holds an active `owner` grant on the academy root right now (iam.rootOwners). */
  owners: readonly string[];
}

/** Whether "Leave this academy" is refused, or null: the academy's only owner can't leave it. */
export function leaveRefusal(f: LeaveFacts): RemovalRefusal | null {
  if (!f.owners.includes(f.userId)) return null;
  return f.owners.some((o) => o !== f.userId) ? null : soleOwnerRefusal();
}

function soleOwnerRefusal(): RemovalRefusal {
  return {
    kind: "failed_precondition",
    code: "identity_sole_owner_cannot_leave",
    message: "the academy's only owner can't leave it; make someone else an owner first",
  };
}

/** One of the person's live sessions, as far as the plan needs it. */
export interface SessionFacts {
  id: string;
  /** `ten_…` or null. */
  activeTenantId: string | null;
  /** A support Impersonation Session (spec 046). */
  impersonated: boolean;
  /** Bound to a realm's host (`realmKind` set) or signed in on a custom domain (`customHost`). */
  hostBound: boolean;
}

/** What happens to the person's sessions: ended outright, or moved to their default academy. */
export interface SessionPlan {
  end: string[];
  move: string[];
  /** The academy the moved sessions now point at (`ten_…`), or null when nothing moves. */
  moveTo: string | null;
}

/**
 * Every session whose active academy is the one the person lost access to is dealt with; any
 * other session is left alone (it already points elsewhere, and every request re-checks the
 * membership anyway).
 *
 *   - A support session or one bound to that academy's host ends: neither can sensibly move.
 *   - Otherwise, when the person still belongs to another academy, the session moves to their
 *     default academy (`defaultTenantId`: the oldest active membership) so they keep working there.
 *   - When they belong nowhere else, the session ends.
 */
export function planSessions(
  tenantId: string,
  sessions: readonly SessionFacts[],
  defaultTenantId: string | null,
): SessionPlan {
  const end: string[] = [];
  const move: string[] = [];
  const target = defaultTenantId && defaultTenantId !== tenantId ? defaultTenantId : null;
  for (const s of sessions) {
    if (s.activeTenantId !== tenantId) continue;
    if (s.impersonated || s.hostBound || !target) end.push(s.id);
    else move.push(s.id);
  }
  return { end, move, moveTo: move.length ? target : null };
}

/**
 * The notice the academy's owners get when keys stop because their creator lost access (in-app
 * and email, the `account.access_changed` kind). It names no person and no key: the count, and
 * where to look (Settings → Integrations & API lists the revoked keys). The removed person is never
 * told about their own keys here, and an owner who is the person is skipped.
 */
export function apiKeysRevokedIntents(input: {
  /** The academy's owners (`usr_…`). */
  owners: readonly string[];
  /** The person whose keys were revoked (`usr_…`): never a recipient. */
  creatorUserId: string;
  /** How many keys this change revoked; nothing is sent for zero. */
  revoked: number;
  /** One notice per removal: the membership id and when it ended. */
  dedupeKey: string;
  at: string;
}): NotificationIntent[] {
  if (input.revoked <= 0) return [];
  const one = input.revoked === 1;
  const title = one ? "An API key was revoked" : `${input.revoked} API keys were revoked`;
  const body = one
    ? "It stopped working: the person who made it no longer has access to the academy."
    : "They stopped working: the person who made them no longer has access to the academy.";
  return [...new Set(input.owners)]
    .filter((o) => o !== input.creatorUserId)
    .map((recipientUserId) =>
      notificationIntent("account", "access_changed", {
        recipientUserId,
        dedupeKey: `api-keys-revoked:${input.dedupeKey}`,
        createdAt: input.at,
        title,
        body,
        data: { summary: one ? "1 API key revoked" : `${input.revoked} API keys revoked` },
      }),
    );
}
