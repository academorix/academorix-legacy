/**
 * @file member-access-end.ts
 * @description Ending a person's access to one academy, people's half (ACA-2769 e1v + b1,
 * ACA-2773). identity orchestrates the removal (academy-removal.ts: the membership, grants,
 * sessions, API keys) and calls these internal endpoints for what people owns that would undo it:
 *
 *   - `endGuardianLinks` (b1, SAFEGUARDING): every guardian link the person holds in the academy
 *     ends (`ended`, with when, who and the cause category; the row is kept for the record), and a
 *     return hold opens: from now on no path (staff linking a sibling, a registration that finds the
 *     same address, an import, a handover share, a merge) can make a link of theirs active or
 *     pending confirmation (migration 32's trigger), and an invite for them waits until staff confirm
 *     the return after seeing the earlier end's date and category (invites.ts). Downstream services
 *     hear `guardian-linked` "unlinked" for each child, as for a link staff removed; safety also
 *     hears it at once (ACA-2769): the person's live pickup codes in the academy are cancelled and
 *     the people they added to a child's pickup list are suspended.
 *   - `endFamilyInvites` (e1v): every open family or own-login invite addressed to them. Accepting
 *     one claims its guardian links and calls identity.addMembership, which would make an ended
 *     membership active again and bring the guardian grants back. Every invite to them still open
 *     here (`held`, `awaiting_approval`, `awaiting_readmission`, `sent`) is revoked, its inbox entry
 *     dropped, and each revocation audited.
 *
 * Purpose: end the person's guardian links and open family invites in the caller's academy.
 * Boundary: internal only (`expose: false`), bound by the caller's AuthData for THAT academy (RLS
 * keeps every statement inside it); identity has already decided who may end whose access. The
 * person is named by id only; no address, child name or free-text reason is read, stored or
 * returned. A second call is a no-op.
 * Runtime: Encore service (people).
 * Governing contract: Linear ACA-2769, ACA-2773; AGENTS.md rule 10.
 */
import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { recordAudit } from "../../people/functions/audit-publish.function";
import {
  afterGuardianLinked,
  endGuardianPickupInSafety,
  factsSeqs,
  liveAthlete,
  lockAthletesInOrder,
  publishAthleteUpdated,
  renumber,
  retryOnDeadlock,
} from "../services/core.service";
import {
  AthleteRow,
  FamilyInviteInboxRow,
  GuardianLinkRow,
  GuardianRow,
} from "../../../database/entities/entities";
import { isGuardianEndCause, type GuardianEndCause } from "./guardian-return-rule";
import { getOrm } from "../../../database/orm";
import { keyReturnHold } from "./return-hold-address-key";

/** `POST /internal/people/family-invites/end` request. */
export interface EndFamilyInvitesRequest {
  /** The person losing access (`usr_…`). */
  subjectUserId: string;
}

/** What was revoked: a count only. */
export interface EndFamilyInvitesWire {
  invitesRevoked: number;
}

/** The statuses of an invite that can still be accepted, now or once sent or approved. */
export const OPEN_INVITE_STATUSES = [
  "held",
  "awaiting_approval",
  "awaiting_readmission",
  "sent",
] as const;

/**
 * Revoke every open family invite addressed to the person in the caller's academy. Idempotent:
 * an invite already accepted, revoked or expired is left as it is and not audited again.
 */
export const endFamilyInvites = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/people/family-invites/end",
    tags: ["writes-as-caller"],
  },
  async (req: EndFamilyInvitesRequest): Promise<EndFamilyInvitesWire> =>
    guard(async () => {
      const a = tenantCaller();
      const subjectUuid = tryFromPublicId("user", req.subjectUserId);
      if (!subjectUuid) throw coded.invalidArgument("people_invalid_argument", "a user id");
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const revoked = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.execute<{ id: string; scope_path: string | null }[]>(
          `WITH ended AS (
             UPDATE family_invites SET status = 'revoked', revoked_at = now(), updated_at = now()
              WHERE tenant_id = ?::uuid AND guardian_user_id = ?::uuid
                AND status = ANY(?::text[])
              RETURNING id, athlete_ids)
           SELECT e.id::text AS id,
                  (SELECT x.scope_path::text FROM athletes x WHERE x.id = e.athlete_ids[1])
                    AS scope_path
             FROM ended e`,
          [tenantUuid, subjectUuid, `{${OPEN_INVITE_STATUSES.join(",")}}`],
        );
        const ids = rows.map((r) => toPublicId("familyInvite", r.id));
        if (ids.length)
          await em.nativeDelete(FamilyInviteInboxRow, { inviteId: { $in: ids as never[] } });
        return rows.map((r, i) => ({ id: ids[i]!, scopePath: r.scope_path }));
      });
      for (const inv of revoked)
        await recordAudit(a, a.tenantID, {
          action: "family_invite.revoked",
          scopePath: inv.scopePath ?? a.grantedPaths[0] ?? "root",
          target: { type: "family_invite", id: inv.id, label: null },
          reason: "the person no longer has access to the academy",
          dedupeKey: `family_invite.revoked:${inv.id}`,
        });
      return { invitesRevoked: revoked.length };
    }),
);

/** `POST /internal/people/guardian-links/end` request. */
export interface EndGuardianLinksRequest {
  /** The person losing access (`usr_…`). */
  subjectUserId: string;
  /** Why their access ended: the category staff are shown later, never a detail. */
  cause: GuardianEndCause;
}

/** What ended: a count only. */
export interface EndGuardianLinksWire {
  linksEnded: number;
}

/**
 * End every guardian link the person holds in the caller's academy and hold their return
 * (ACA-2769 b1). An account deletion (`account_deleted`, ACA-2769 c1) is its own category and also
 * keys the hold by the address, so the person's new account is held too. A primary guardian stops being the primary contact: the child's next guardian by
 * contact order takes it. Idempotent: an `ended` link is left as it is, and an open hold keeps the
 * first end's time and category; a hold a confirmed return had closed opens again with this end.
 */
export const endGuardianLinks = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/people/guardian-links/end",
    tags: ["writes-as-caller"],
  },
  async (req: EndGuardianLinksRequest): Promise<EndGuardianLinksWire> =>
    guard(async () => {
      const a = tenantCaller();
      const subjectUuid = tryFromPublicId("user", req.subjectUserId);
      if (!subjectUuid || !isGuardianEndCause(req.cause))
        throw coded.invalidArgument("people_invalid_argument", "a user id and a known cause");
      const subjectId = toPublicId("user", subjectUuid);
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const actorUuid = tryFromPublicId("user", a.userID);
      const orm = await getOrm();
      const ended = await retryOnDeadlock(() =>
        withTenant(orm, a, async (em) => {
          await em.execute(
            `INSERT INTO guardian_return_holds (tenant_id, user_id, ended_at, end_cause, ended_by)
             VALUES (?::uuid, ?::uuid, now(), ?, ?::uuid)
             ON CONFLICT (tenant_id, user_id) DO UPDATE
               SET ended_at = now(), end_cause = EXCLUDED.end_cause, ended_by = EXCLUDED.ended_by,
                   cleared_at = NULL, cleared_by = NULL
             WHERE guardian_return_holds.cleared_at IS NOT NULL`,
            [tenantUuid, subjectUuid, req.cause, actorUuid],
          );
          // ACA-2769 c1 + k1: an account deletion also keys the open hold by the academy's copy of
          // the address (a keyed HMAC, live 12 months after the hold opened), so a new account made
          // later with it is held too (return-hold-address-key.ts). Kept on a hold an earlier
          // removal opened; written once, never a second end and never a later expiry.
          if (req.cause === "account_deleted") {
            const contact = await em.findOne(GuardianRow, { userId: subjectId as never });
            if (contact?.email) await keyReturnHold(em, a.tenantID, subjectUuid, contact.email);
          }
          const mine = await em.find(GuardianLinkRow, {
            userId: subjectId as never,
            status: { $ne: "ended" },
          });
          const athleteIds = [...new Set(mine.map((l) => l.athleteId as string))];
          await lockAthletesInOrder(em, athleteIds);
          const now = new Date();
          const out: { athleteId: string; before: string; seq: number | null }[] = [];
          for (const athleteId of athleteIds) {
            const links = await em.find(GuardianLinkRow, { athleteId: athleteId as never });
            const link = links.find((l) => l.userId === subjectId);
            if (!link || link.status === "ended") continue;
            out.push({ athleteId, before: link.status, seq: null });
            link.status = "ended";
            link.isPrimary = false;
            link.endedAt = now;
            link.endedBy = (a.userID ?? null) as never;
            link.endCause = req.cause;
            link.updatedAt = now;
            // The child's other links keep a primary contact and a 1..n order; ended ones go last.
            const rest = links.filter((l) => l.status !== "ended");
            if (rest.length) renumber(rest);
            let next = rest.length;
            for (const l of links) if (l.status === "ended") l.order = ++next;
          }
          await em.flush();
          // ACA-2769: each end's seq (the link write bumped facts_seq under our row lock).
          const seqs = await factsSeqs(
            em,
            out.map((e) => e.athleteId),
          );
          for (const e of out) e.seq = seqs.get(e.athleteId) ?? null;
          return out;
        }),
      );
      for (const e of ended) {
        // The snapshot (pickup, consents) and every follower (iam, scheduling, safety) drop the link,
        // exactly as when staff remove one. Publish first: the owed marker is the net.
        await publishAthleteUpdated(a.tenantID, e.athleteId);
        await afterGuardianLinked(a.tenantID, e.athleteId, subjectId, "unlinked");
        const athlete = await withTenant(orm, a, (em) =>
          em.findOne(AthleteRow, { id: e.athleteId as never }, { filters: { scope: false } }),
        );
        await recordAudit(a, a.tenantID, {
          action: "guardian_link.ended",
          scopePath: athlete?.scopePath ?? a.grantedPaths[0] ?? "root",
          target: {
            type: "guardian_link",
            id: `${e.athleteId}:${subjectId}`,
            label: null,
            athleteId: e.athleteId,
            parent: { type: "guardian", id: subjectId },
          },
          changes: [
            { field: "status", before: e.before, after: "ended", class: "public" },
            { field: "endCause", after: req.cause, class: "public" },
          ],
          reason: "the person no longer has access to the academy",
          dedupeKey: `guardian_link.ended:${e.athleteId}:${subjectId}:${req.cause}`,
        });
        if (athlete) await liveAthlete(a.tenantID, athlete);
      }
      // ACA-2769 (SAFEGUARDING): safety hears it now, not only through guardian-linked: each
      // child's guardian row goes, the person's live codes are cancelled (for these children and,
      // with the hold open, everywhere in the academy) and the people they added are suspended.
      // After the events above, so a failure here (identity retries the step) never holds them
      // back; a retry finds no link left to end but still cancels every live code of theirs.
      await endGuardianPickupInSafety(
        a.tenantID,
        subjectId,
        ended.map((e) => ({ athleteId: e.athleteId, seq: e.seq })),
      );
      return { linksEnded: ended.length };
    }),
);
