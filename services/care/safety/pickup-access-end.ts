/**
 * @file pickup-access-end.ts
 * @description A guardian who loses their link to a child loses every way to get that child
 * released (ACA-2769, SAFEGUARDING). The database steps safety takes when a link ends (people's
 * `guardian-linked` "unlinked", people's `endGuardianLinks`, a return hold opening, an account
 * erasure), and the guardian-linked version guard that keeps a stale event from undoing them:
 *
 *   - every live code the guardian issued for the child is cancelled (`cancelledAt = now`);
 *   - every person the guardian ADDED to the child's pickup list is suspended (kept, not deleted):
 *     off the desk list, their codes refused and cancelled, their photo not served, until a
 *     remaining guardian confirms them again (family.ts `savePickupPerson`);
 *   - at a return hold (the person's access to the academy ended) every live code they issued in
 *     the academy is cancelled, whichever child it was for;
 *   - the last `guardian-linked` seq applied per child and guardian is kept, so an older or equal
 *     event is ignored and an add-only snapshot never re-links a guardian whose link ended.
 *
 * verifyPickup's own issuer check (coach.ts, people as the source of truth) refuses such a code
 * even when none of this ran (the event delayed or lost, a code issued in a race).
 *
 * Purpose: cancel and suspend what a removed guardian left behind; order guardian-linked events.
 * Boundary: called inside the caller's `withTenant` (RLS keeps every statement in that academy).
 * Ids and counts only: no name, phone, photo or reason is read or written here.
 * Runtime: Encore service (safety).
 * Governing contract: Linear ACA-2769, ACA-2773; AGENTS.md rule 10; services/care/safety/AGENTS.md.
 */
import { recordSystemAudit } from "./audit-publish";
import type { Em } from "./core";
import { AuthorisationRow, CodeRow, GuardianLinkVersionRow } from "./entities";

/** What ending one guardian's pickup access changed: counts only. */
export interface PickupAccessEnded {
  /** Live codes cancelled (the guardian's own, and those of the people they added). */
  codesCancelled: number;
  /** People the guardian added who are now suspended. */
  peopleSuspended: number;
}

/** Live: not used, not cancelled, not expired at `now`. */
const live = (now: Date) => ({ usedAt: null, cancelledAt: null, expiresAt: { $gt: now } });

/**
 * End one guardian's pickup access for one child: cancel every live code they issued for the
 * child, suspend every person they added to the child's list and cancel those people's live codes.
 * Idempotent (a second run finds nothing live and nobody unsuspended).
 *
 * @param em - the tenant-scoped entity manager (inside `withTenant`).
 * @param athleteId - the child (`ath_…`).
 * @param userId - the guardian whose link ended (`usr_…`).
 * @returns the counts changed.
 */
export async function endGuardianPickupFor(
  em: Em,
  athleteId: string,
  userId: string,
): Promise<PickupAccessEnded> {
  const now = new Date();
  let codesCancelled = 0;
  for (const c of await em.find(CodeRow, {
    athleteId: athleteId as never,
    issuedBy: userId as never,
    ...live(now),
  })) {
    c.cancelledAt = now;
    codesCancelled++;
  }
  const added = await em.find(AuthorisationRow, {
    athleteId: athleteId as never,
    addedBy: userId as never,
    isGuardian: false,
    revokedAt: null,
    suspendedAt: null,
  });
  for (const p of added) p.suspendedAt = now;
  await em.flush();
  if (added.length)
    for (const c of await em.find(CodeRow, {
      authorisationId: { $in: added.map((p) => p.id) as never[] },
      ...live(now),
    })) {
      if (c.cancelledAt) continue;
      c.cancelledAt = now;
      codesCancelled++;
    }
  return { codesCancelled, peopleSuspended: added.length };
}

/**
 * Cancel every live code the person issued in the caller's academy, for any child (a return hold
 * opened, or their account was erased). Idempotent.
 *
 * @param em - the tenant-scoped entity manager (inside `withTenant`).
 * @param userId - the issuer (`usr_…`).
 * @returns how many codes were cancelled.
 */
export async function cancelCodesIssuedBy(em: Em, userId: string): Promise<number> {
  const now = new Date();
  const rows = await em.find(CodeRow, { issuedBy: userId as never, ...live(now) });
  for (const c of rows) c.cancelledAt = now;
  return rows.length;
}

/**
 * One audit line for an ended pickup access: ids and counts only (never a name or a reason). No
 * line when nothing changed.
 *
 * @param tenantId - the academy.
 * @param scopePath - the child's scope path ("" when unknown).
 * @param athleteId - the child, or null for an academy-wide cancel (return hold, erasure).
 * @param userId - the guardian whose access ended.
 * @param ended - the counts changed.
 */
export async function auditPickupAccessEnded(
  tenantId: string,
  scopePath: string,
  athleteId: string | null,
  userId: string,
  ended: PickupAccessEnded,
): Promise<void> {
  if (ended.codesCancelled === 0 && ended.peopleSuspended === 0) return;
  await recordSystemAudit(tenantId, "Safety", {
    action: "pickup_access.guardian_ended",
    scopePath,
    target: {
      type: "pickup_person",
      id: athleteId ? `${athleteId}:${userId}` : userId,
      label: null,
      athleteId,
      parent: { type: "guardian", id: userId },
    },
    changes: [
      { field: "codesCancelled", after: ended.codesCancelled, class: "internal" },
      { field: "peopleSuspended", after: ended.peopleSuspended, class: "internal" },
    ],
  });
}

/**
 * Whether a `guardian-linked` event for this child and guardian is older than (or the same as)
 * one already applied, and so must be ignored. An event without a seq (older publishers) is
 * applied as before unless an "unlinked" was recorded with a seq: a stale unversioned "linked"
 * never re-links a guardian whose link ended.
 *
 * @param em - the tenant-scoped entity manager.
 * @param athleteId - the child.
 * @param userId - the guardian.
 * @param seq - the event's seq (people's `athletes.facts_seq`), if it carries one.
 * @param kind - what the event says.
 */
export async function staleLinkEvent(
  em: Em,
  athleteId: string,
  userId: string,
  seq: number | undefined,
  kind: "linked" | "unlinked",
): Promise<boolean> {
  const cur = await em.findOne(GuardianLinkVersionRow, {
    athleteId: athleteId as never,
    userId: userId as never,
  });
  if (!cur || cur.seq == null) return false;
  if (seq === undefined) return kind === "linked" && !cur.linked;
  return seq <= cur.seq;
}

/**
 * Whether the guardian's link to the child is known to have ended (an "unlinked" was applied and
 * no later "linked"): an add-only snapshot (athlete-registered) must not add them back.
 *
 * @param em - the tenant-scoped entity manager.
 * @param athleteId - the child.
 * @param userId - the guardian.
 */
export async function linkEnded(em: Em, athleteId: string, userId: string): Promise<boolean> {
  const cur = await em.findOne(GuardianLinkVersionRow, {
    athleteId: athleteId as never,
    userId: userId as never,
  });
  return !!cur && !cur.linked;
}

/**
 * Record the guardian-linked state applied for a child and guardian. A seq never goes backwards:
 * an unversioned write keeps the stored seq.
 *
 * @param em - the tenant-scoped entity manager.
 * @param tenantId - the academy.
 * @param athleteId - the child.
 * @param userId - the guardian.
 * @param seq - the event's seq, if any.
 * @param linked - true for "linked", false for "unlinked".
 */
export async function recordLinkVersion(
  em: Em,
  tenantId: string,
  athleteId: string,
  userId: string,
  seq: number | undefined,
  linked: boolean,
): Promise<void> {
  const now = new Date();
  const cur = await em.findOne(GuardianLinkVersionRow, {
    athleteId: athleteId as never,
    userId: userId as never,
  });
  if (cur)
    Object.assign(cur, {
      seq: seq === undefined ? cur.seq : Math.max(seq, cur.seq ?? seq),
      linked,
      updatedAt: now,
    });
  else
    em.create(GuardianLinkVersionRow, {
      athleteId: athleteId as never,
      userId: userId as never,
      tenantId: tenantId as never,
      seq: seq ?? null,
      linked,
      updatedAt: now,
    });
}
