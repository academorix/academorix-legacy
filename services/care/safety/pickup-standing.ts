/**
 * Whose say still stands on a child's pickup (ACA-2769, child safety).
 *
 * A pickup code, or a pickup person, carries the word of the guardian who issued or added it. Once
 * that guardian is removed, suspended or erased, their word no longer stands:
 *   - `unlinkGuardian` (internal.ts) and the account erasure cancel the codes they issued;
 *   - the people they added are SUSPENDED (not deleted): off the desk's release list, no photo,
 *     their codes refused, until a guardian who still stands saves them again (`savePickupPerson`);
 *   - the gate (`verifyPickup`) checks again at release, against safety's own read model AND
 *     people (the owner of guardian links): an "unlinked" event that is late, lost or overtaken by
 *     a stale "linked" must not leave a removed guardian able to collect. If people does not answer,
 *     the gate refuses (fail closed) and the lead is alerted, as for an unknown code;
 *   - the gate also honours people's pickup switch (`canPickUp` on the guardian link), read at the
 *     same moment: a guardian whose pickup is off is never released, from the list or by a code
 *     that names them or names nobody (c1); nor through someone else: a pickup person they added,
 *     or a code they issued naming one, is refused while their pickup is off, and they can neither
 *     add or edit a pickup person nor issue a code (c2). A guardian whose pickup is on saving that
 *     person again takes them over (`savePickupPerson`).
 * Ids only cross service lines here; never a name.
 */
import { people } from "~encore/clients";

import { coded } from "../../lib/errors";
import type { Em } from "./core";
import { AuthorisationRow, CodeRow, GuardianRow, type Authorisation, type Code } from "./entities";

/**
 * Per athlete, the guardians who still stand in safety's read model: linked (`athlete_guardians`)
 * AND their own always-authorised pickup row unrevoked (an erased guardian's row is revoked while
 * the link is kept).
 */
export async function standingGuardians(
  em: Em,
  athleteIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const ids = [...new Set(athleteIds)];
  if (ids.length === 0) return out;
  const linked = new Set(
    (await em.find(GuardianRow, { athleteId: { $in: ids as never[] } })).map(
      (g) => `${g.athleteId}:${g.userId}`,
    ),
  );
  const own = await em.find(AuthorisationRow, {
    athleteId: { $in: ids as never[] },
    isGuardian: true,
    revokedAt: null,
  });
  for (const r of own)
    if (r.guardianUserId && linked.has(`${r.athleteId}:${r.guardianUserId}`))
      out.set(r.athleteId, (out.get(r.athleteId) ?? new Set()).add(r.guardianUserId));
  return out;
}

/**
 * A pickup person (not a guardian's own row) whose adder no longer stands. Only guardians add
 * pickup people (`savePickupPerson`), so an adder outside the standing set is a removed, suspended
 * or erased guardian: the person is suspended until a standing guardian saves them again.
 */
export function isSuspendedPerson(
  row: Pick<Authorisation, "isGuardian" | "addedBy">,
  standing: ReadonlySet<string> | undefined,
): boolean {
  return !row.isGuardian && !(standing?.has(row.addedBy) ?? false);
}

/** What people (the owner of guardian links) says right now about one guardian of one child. */
export interface PeoplePickupLink {
  /** An ACTIVE guardian link exists. */
  linked: boolean;
  /** That link's pickup switch is on (false when not linked). */
  canPickUp: boolean;
}

/**
 * Read this guardian's link to this athlete from people at decision time (ids only). Throws when
 * people does not answer: the caller refuses (fail closed).
 */
export async function pickupLinkInPeople(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<PeoplePickupLink> {
  const { links } = await people.guardianChildrenInternal({ tenantId, userId });
  const link = links.find((l) => l.athleteId === athleteId && l.userId === userId);
  return { linked: !!link, canPickUp: link?.canPickUp === true };
}

/**
 * A guardian act that can lead to a release (issuing a code, naming or editing a pickup person)
 * stands only while people holds an ACTIVE link (ACA-2769, h1v: safety's own guardians table is a
 * cache that a lost or stale-overtaken "unlinked" event can leave behind) AND that link's pickup
 * switch is on (c2: a guardian whose pickup is off is never released, and handing pickup to
 * someone else is a release path). Either "no" answers not_found, exactly like `requireGuardian`
 * (no reason, no existence leak); a people call that fails throws, so the act is refused (fail
 * closed).
 */
export async function requirePickupOnInPeople(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<void> {
  const l = await pickupLinkInPeople(tenantId, userId, athleteId);
  if (!l.linked || !l.canPickUp)
    throw coded.notFound("safety_athlete_not_found", "athlete not found");
}

/** A code that can still be presented: unused, uncancelled, unexpired. */
export function isLiveCode(c: Pick<Code, "usedAt" | "cancelledAt" | "expiresAt">, at: Date) {
  return !c.usedAt && !c.cancelledAt && c.expiresAt > at;
}

/**
 * Cancel every live code this user issued for this athlete (`cancelledAt` = now). Returns the
 * cancelled codes' ids (for an ids-and-count audit entry).
 */
export async function cancelCodesIssuedBy(
  em: Em,
  athleteId: string,
  userId: string,
  at = new Date(),
): Promise<string[]> {
  const rows = await em.find(CodeRow, {
    athleteId: athleteId as never,
    issuedBy: userId as never,
    usedAt: null,
    cancelledAt: null,
    expiresAt: { $gt: at },
  });
  for (const c of rows) c.cancelledAt = at;
  return rows.map((c) => c.id as string);
}
