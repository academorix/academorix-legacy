import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { requirePermission } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { gate } from "../../marketing/functions/gate.function";
import {
  codeFor,
  readProgramme,
  REFERRAL_COLUMNS,
  type ReferralRowSql,
} from "../listeners/referrals.listener";
import { inTenant, me, namesOf, rootOf } from "../../campaigns/services/shared.service";
import { tid } from "../../campaigns/services/tenant-sql.service";
import type {
  MyReferralWire,
  ReferralListWire,
  ReferralWire,
} from "../../marketing/functions/wire.function";

/*
 * Referral programme endpoints (row 15.25). A family reads its own code and counts; staff with
 * `marketing.view` see the dashboard; `marketing.manage` marks a reward applied once the free
 * month was given. Tenant and user come from AuthData only.
 */

const PAGE_MAX = 100;

function toWire(r: ReferralRowSql, names: Map<string, string>): ReferralWire {
  const referrer = toPublicId("user", r.referrer_user_id);
  const referee = toPublicId("user", r.referee_user_id);
  return {
    id: toPublicId("referral", r.id),
    referrerUserId: referrer,
    referrerName: names.get(referrer) ?? "",
    refereeUserId: referee,
    refereeName: names.get(referee) ?? "",
    status: r.status,
    rewardMonths: r.reward_months,
    referrerReward: r.referrer_reward,
    refereeReward: r.referee_reward,
    createdAt: new Date(r.created_at).toISOString(),
    qualifiedAt: r.qualified_at ? new Date(r.qualified_at).toISOString() : null,
    version: r.version,
  };
}

async function load(em: EntityManager, id: string): Promise<ReferralRowSql> {
  const [row] = await em.execute<ReferralRowSql[]>(
    `SELECT ${REFERRAL_COLUMNS} FROM referrals WHERE tenant_id = ?::uuid AND id = ?::uuid`,
    [tid(em), fromPublicId("referral", id)],
  );
  if (!row) throw coded.notFound("marketing_referral_not_found", "referral not found");
  return row;
}

/** The caller's invite: code (made on first ask, only while the programme is on) and counts. */
export const myReferral = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/me/referral" },
  async (): Promise<MyReferralWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      return inTenant(a, async (em) => {
        const programme = await readProgramme(em);
        const userUuid = fromPublicId("user", a.userID);
        const t = tid(em);
        const [c] = await em.execute<
          { invited: number; qualified: number; owed: number; applied: number }[]
        >(
          `SELECT
             count(*) FILTER (WHERE referrer_user_id = ?::uuid)::int AS invited,
             count(*) FILTER (WHERE referrer_user_id = ?::uuid AND status = 'qualified')::int AS qualified,
             (count(*) FILTER (WHERE referrer_user_id = ?::uuid AND referrer_reward = 'owed')
              + count(*) FILTER (WHERE referee_user_id = ?::uuid AND referee_reward = 'owed'))::int AS owed,
             (count(*) FILTER (WHERE referrer_user_id = ?::uuid AND referrer_reward = 'applied')
              + count(*) FILTER (WHERE referee_user_id = ?::uuid AND referee_reward = 'applied'))::int AS applied
           FROM referrals WHERE tenant_id = ?::uuid
             AND (referrer_user_id = ?::uuid OR referee_user_id = ?::uuid)`,
          [userUuid, userUuid, userUuid, userUuid, userUuid, userUuid, t, userUuid, userUuid],
        );
        return {
          enabled: programme.enabled,
          code: programme.enabled ? await codeFor(em, userUuid) : null,
          rewardMonths: programme.rewardMonths,
          qualify: programme.qualify,
          invited: c?.invited ?? 0,
          qualified: c?.qualified ?? 0,
          rewardsOwed: c?.owed ?? 0,
          rewardsApplied: c?.applied ?? 0,
        };
      });
    }),
);

interface ListReferralsRequest {
  /** pending · qualified · owed (a reward still to give) */
  status?: Query<"status">;
  cursor?: Query<"cursor">;
  limit?: Query<"limit">;
}

/** The dashboard: newest first, cursor-paginated, with programme totals. `marketing.view`. */
export const referrals = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/referrals" },
  async (req: ListReferralsRequest): Promise<ReferralListWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.view", null);
      const limit = Math.min(Math.max(Number(req.limit) || 50, 1), PAGE_MAX);
      if (req.status && !["pending", "qualified", "owed"].includes(req.status))
        throw coded.invalidArgument("marketing_unknown_status", "unknown status");
      return inTenant(a, async (em) => {
        const t = tid(em);
        const where: string[] = [];
        const args: unknown[] = [t];
        if (req.status === "owed")
          where.push("(referrer_reward = 'owed' OR referee_reward = 'owed')");
        else if (req.status) {
          where.push("status = ?");
          args.push(req.status);
        }
        if (req.cursor) {
          const [at, id] = Buffer.from(req.cursor, "base64url").toString().split("|");
          if (!at || !id || Number.isNaN(Date.parse(at)))
            throw coded.invalidArgument("marketing_bad_cursor", "bad cursor");
          where.push("(created_at, id) < (?::timestamptz, ?::uuid)");
          args.push(at, id);
        }
        const rows = await em.execute<ReferralRowSql[]>(
          `SELECT ${REFERRAL_COLUMNS} FROM referrals
            WHERE tenant_id = ?::uuid ${where.map((w) => "AND " + w).join(" ")}
            ORDER BY created_at DESC, id DESC LIMIT ?`,
          [...args, limit + 1],
        );
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        const [totals] = await em.execute<
          { pending: number; qualified: number; owed: number; applied: number }[]
        >(
          `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
                  count(*) FILTER (WHERE status = 'qualified')::int AS qualified,
                  (count(*) FILTER (WHERE referrer_reward = 'owed')
                   + count(*) FILTER (WHERE referee_reward = 'owed'))::int AS owed,
                  (count(*) FILTER (WHERE referrer_reward = 'applied')
                   + count(*) FILTER (WHERE referee_reward = 'applied'))::int AS applied
             FROM referrals WHERE tenant_id = ?::uuid`,
          [t],
        );
        const names = await namesOf(
          page.flatMap((r) => [
            toPublicId("user", r.referrer_user_id),
            toPublicId("user", r.referee_user_id),
          ]),
        );
        return {
          programme: await readProgramme(em),
          items: page.map((r) => toWire(r, names)),
          nextCursor:
            rows.length > limit && last
              ? Buffer.from(`${new Date(last.created_at).toISOString()}|${last.id}`).toString(
                  "base64url",
                )
              : null,
          totals: {
            pending: totals?.pending ?? 0,
            qualified: totals?.qualified ?? 0,
            rewardsOwed: totals?.owed ?? 0,
            rewardsApplied: totals?.applied ?? 0,
          },
        };
      });
    }),
);

interface ApplyRewardRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  referralId: string;
  side: "referrer" | "referee";
  version: number;
}

/**
 * Mark one side's reward applied (staff gave the free month). Idempotent transition: applying
 * an applied reward is a no-op 200. `marketing.manage`.
 */
export const applyReferralReward = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/referrals/:referralId/reward",
  },
  async (req: ApplyRewardRequest): Promise<ReferralWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.manage", null);
      if (req.side !== "referrer" && req.side !== "referee")
        throw coded.invalidArgument(
          "marketing_side_is_referrer_or_referee",
          "side is referrer or referee",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "applyReferralReward",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const r = await load(em, req.referralId);
            const col = req.side === "referrer" ? "referrer_reward" : "referee_reward";
            const state = req.side === "referrer" ? r.referrer_reward : r.referee_reward;
            if (state === null)
              throw coded.failedPrecondition(
                "marketing_this_referral_has_not_qualified_yet",
                "This referral hasn't qualified yet",
              );
            if (state === "owed") {
              if (r.version !== req.version)
                throw coded.aborted(
                  "marketing_referral_changed_reload_and_try_again",
                  "The referral changed — reload and try again",
                );
              const res = await em.execute<{ id: string }[]>(
                `UPDATE referrals SET ${col} = 'applied', updated_at = now(), version = version + 1
                  WHERE tenant_id = ?::uuid AND id = ?::uuid AND version = ? AND ${col} = 'owed'
                  RETURNING id::text`,
                [tid(em), r.id, r.version],
              );
              if (res.length === 0)
                throw coded.aborted(
                  "marketing_referral_changed_reload_and_try_again",
                  "The referral changed — reload and try again",
                );
              await recordAudit(a, a.tenantID, {
                action: "referral.reward_applied",
                scopePath: rootOf(a),
                target: { type: "referral", id: req.referralId, label: req.referralId },
                changes: [{ field: col, before: "owed", after: "applied", class: "public" }],
                idempotencyKey: req.idempotencyKey,
              });
            }
            const after = await load(em, req.referralId);
            const names = await namesOf([
              toPublicId("user", after.referrer_user_id),
              toPublicId("user", after.referee_user_id),
            ]);
            return toWire(after, names);
          }),
      );
    }),
);
