import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { recordSystemAudit } from "../../people/functions/audit-publish.function";
import {
  AthleteRow,
  FamilyInviteInboxRow,
  FamilyInviteRow,
  type FamilyInviteEntity,
} from "../../../database/entities/entities";
import { holdWhileNotLive } from "../services/held-rule.service";
import { DAY, deliver, hash, liveInvite, newToken, TTL_DAYS } from "./invites.action";
import { getOrm } from "../../../database/orm";
import { gate } from "../../people/functions/gate.function";

/*
 * V6: held family invites — how many wait (the go-live page), and the release on Mark live.
 * `POST /people/invites/send-held` (the "Send invites now" action) lives in `invites.ts`, as on
 * the history-import branch. Tenant and caller come from AuthData; only ids and counts are logged.
 */

/** Held invites released per round; a release runs rounds until none are left (or the cap). */
export const RELEASE_BATCH = 100;
/** Rounds per release call: 50 × 100 = 5000 invites, then the rest stays held and is reported. */
export const RELEASE_MAX_ROUNDS = 50;

export interface HeldInviteCountWire {
  /** Held invites for children the caller manages guardians of. */
  held: number;
  /** The caller may send them (`guardians.manage`); the server's answer, never recomputed. */
  canSend: boolean;
  /** The academy is live: new invites are sent at once; false: they are held until Mark live. */
  live: boolean;
}

/** Held rows whose children are all within `a`'s `guardians.manage` reach (the send-held rule). */
async function heldFor(em: EntityManager, a: AuthData): Promise<FamilyInviteEntity[]> {
  const rows = await em.find(
    FamilyInviteRow,
    { status: "held" },
    { orderBy: { createdAt: "asc" }, limit: 5000 },
  );
  if (!rows.length) return [];
  const athletes = await em.find(
    AthleteRow,
    {
      id: {
        $in: [...new Set(rows.flatMap((r) => r.athleteIds))].map((u) =>
          toPublicId("athlete", u),
        ) as never[],
      },
    },
    { filters: { scope: false } },
  );
  const scope = new Map(
    athletes.map((x) => [fromPublicId("athlete", x.id) as string, x.scopePath]),
  );
  return rows.filter(
    (r) =>
      r.athleteIds.length > 0 &&
      r.athleteIds.every((u) => {
        const p = scope.get(u);
        return p !== undefined && can(a, "guardians.manage", p);
      }),
  );
}

/** `GET /people/invites/held-count` — how many invites wait, and whether the caller may send them. */
export const heldInviteCount = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/invites/held-count" },
  async (): Promise<HeldInviteCountWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const canSend = a.grantedPaths.some((p) => can(a, "guardians.manage", p));
      const held = canSend
        ? (await withTenant(await getOrm(), a, (em) => heldFor(em, a))).length
        : 0;
      return { held, canSend, live: !(await holdWhileNotLive(a.tenantID)) };
    }),
);

export interface ReleaseHeldResultWire {
  sent: number;
  /** Still held after this call (a failed round or the round cap); -1 when it couldn't be read. */
  remaining: number;
}

/** Releases up to one batch of every held invite of the academy, whoever's children. */
async function releaseRound(tenantId: string): Promise<{ sent: number; left: number }> {
  const orm = await getOrm();
  const system = authAs({ tenantID: tenantId, name: "Go live" });
  const now = new Date();
  const batch = await withTenant(orm, system, async (em) => {
    const rows = await em.find(
      FamilyInviteRow,
      { status: "held" },
      { orderBy: { createdAt: "asc" }, limit: RELEASE_BATCH + 1 },
    );
    const take = rows.slice(0, RELEASE_BATCH);
    const athletes = take.length
      ? await em.find(
          AthleteRow,
          {
            id: {
              $in: [...new Set(take.flatMap((r) => r.athleteIds))].map((u) =>
                toPublicId("athlete", u),
              ) as never[],
            },
          },
          { filters: { scope: false } },
        )
      : [];
    const scope = new Map(
      athletes.map((x) => [fromPublicId("athlete", x.id) as string, x.scopePath]),
    );
    const out: { inv: FamilyInviteEntity; token: string; scopePath: string }[] = [];
    for (const inv of take) {
      const token = newToken(tenantId);
      inv.tokenHash = hash(token);
      inv.expiresAt = new Date(now.getTime() + TTL_DAYS * DAY);
      inv.status = "sent";
      inv.channel = "email";
      inv.updatedAt = now;
      const has = await em.count(FamilyInviteInboxRow, { inviteId: inv.id as never });
      if (!has)
        em.create(FamilyInviteInboxRow, {
          inviteId: inv.id,
          tenantId: tenantId as never,
          userId: inv.guardianUserId,
        });
      out.push({ inv, token, scopePath: scope.get(inv.athleteIds[0] ?? "") ?? "" });
    }
    await em.flush();
    return { out, more: rows.length > take.length };
  });
  for (const m of batch.out) {
    await deliver(tenantId, m.inv, m.token);
    await recordSystemAudit(tenantId, "Go live", {
      action: "family_invite.sent",
      scopePath: m.scopePath,
      target: { type: "family_invite", id: m.inv.id, label: null },
      changes: [{ field: "released_from_hold", after: true, class: "internal" }],
      idempotencyKey: `release-held:${m.inv.id}`,
    });
    await liveInvite(tenantId, m.scopePath, m.inv.id);
  }
  return { sent: batch.out.length, left: batch.more ? 1 : 0 };
}

async function stillHeld(tenantId: string): Promise<number> {
  try {
    return await withTenant(await getOrm(), authAs({ tenantID: tenantId, name: "Go live" }), (em) =>
      em.count(FamilyInviteRow, { status: "held" }),
    );
  } catch {
    return -1; // unknown: the count endpoint is the source of truth
  }
}

/**
 * Sends every held invite of the academy (Mark live). Idempotent: a released invite is `sent`, so
 * a second call finds nothing. A failed round stops the release and is reported, not thrown, so
 * Mark live never fails because of it; what stays held shows in `held-count` for "Send invites now".
 */
export async function releaseHeldForTenant(tenantId: string): Promise<ReleaseHeldResultWire> {
  let sent = 0;
  try {
    for (let i = 0; i < RELEASE_MAX_ROUNDS; i++) {
      const r = await releaseRound(tenantId);
      sent += r.sent;
      if (r.left === 0) return { sent, remaining: 0 };
    }
    return { sent, remaining: await stillHeld(tenantId) };
  } catch (e) {
    warn("held family invites not all released", {
      sent,
      error: e instanceof Error ? e.message : String(e),
    });
    return { sent, remaining: await stillHeld(tenantId) };
  }
}

/**
 * Internal: tenancy calls this when an academy goes live (the owner's Go live, or an operator's
 * Mark live). Not exposed; the tenant is the one tenancy just flipped.
 */
export const releaseHeldInvites = api(
  { expose: false, method: "POST", path: "/internal/people/release-held-invites" },
  async (req: { tenantId: string }): Promise<ReleaseHeldResultWire> =>
    guard(async () => releaseHeldForTenant(req.tenantId)),
);
