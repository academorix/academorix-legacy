import {
  generateReferralCode,
  normalizeReferralCode,
  qualifiesOn,
  REFERRAL_DEFAULTS,
  referralBlocker,
  type ReferralProgramme,
  type ReferralQualify,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import { athleteRegistered } from "../../../../../../academy/people/src/infra/topics";
import { invoiceChanged } from "../../../../../../money/commerce/src/infra/topics";
import { recordSystemAudit, rootPathOf } from "../../marketing/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * Family referral programme (row 15.25, owner decision 2026-10-11 #10). A family's code is made
 * the first time it opens its invite (`codeFor`). A child placed from a registration that
 * carried a code (people's `athlete-registered.referralCode`) records one referral for the new
 * family's primary guardian — at most once per family (UNIQUE referee). It qualifies on that
 * family's first paid invoice (commerce `invoice-changed` kind `paid`), or at once when the
 * academy chose `registration`; both rewards are then `owed` until staff mark them `applied`.
 * Ids only — no names, no contact details. Every statement binds `tenant_id` (tenant-sql.ts).
 */

export interface ReferralRowSql {
  id: string;
  code: string;
  referrer_user_id: string;
  referee_user_id: string;
  athlete_id: string;
  status: "pending" | "qualified";
  reward_months: number;
  referrer_reward: "owed" | "applied" | null;
  referee_reward: "owed" | "applied" | null;
  created_at: Date;
  qualified_at: Date | null;
  version: number;
}

export const REFERRAL_COLUMNS = `id::text, code, referrer_user_id::text, referee_user_id::text,
  athlete_id, status, reward_months, referrer_reward, referee_reward, created_at, qualified_at, version`;

/** The academy's programme (Setting Values `marketing.referral*`, defaults where unset). */
export async function readProgramme(em: EntityManager): Promise<ReferralProgramme> {
  const tenantId = toPublicId("tenant", tid(em));
  const { entries } = await settings.tenantValuesInternal({
    tenantId,
    prefix: "marketing.", // the endpoint takes a module prefix; keys are matched below
  });
  const v = <T>(key: string, d: T): T => {
    const e = entries.find((x) => x.key === key);
    return e && e.value !== null && e.value !== undefined ? (e.value as T) : d;
  };
  return {
    enabled: v("marketing.referralsEnabled", REFERRAL_DEFAULTS.enabled),
    rewardMonths: v("marketing.referralRewardMonths", REFERRAL_DEFAULTS.rewardMonths),
    qualify: v<ReferralQualify>("marketing.referralQualify", REFERRAL_DEFAULTS.qualify),
  };
}

/** The user's code (uuid in), made on first ask. A clash with another code just retries. */
export async function codeFor(em: EntityManager, userUuid: string): Promise<string> {
  const t = tid(em);
  for (let i = 0; i < 5; i++) {
    const [row] = await em.execute<{ code: string }[]>(
      `SELECT code FROM referral_codes WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
      [t, userUuid],
    );
    if (row) return row.code;
    await em.execute(
      `INSERT INTO referral_codes (tenant_id, user_id, code, created_at)
       VALUES (?::uuid, ?::uuid, ?, now()) ON CONFLICT DO NOTHING`,
      [t, userUuid, generateReferralCode()],
    );
  }
  throw new Error("could not allocate a referral code");
}

/**
 * Record the referral for a placed child (inside `withTenant`). Returns the new referral's
 * id, or null when nothing was recorded (no / unknown code, programme off, self, already referred).
 */
export async function recordReferral(
  em: EntityManager,
  p: {
    referralCode: string | null | undefined;
    athleteId: string;
    guardians: readonly { userId: string; isPrimary: boolean }[];
  },
): Promise<string | null> {
  const code = normalizeReferralCode(p.referralCode);
  if (!code) return null;
  const t = tid(em);
  const guardians = p.guardians.filter((g) => g.userId.startsWith("usr_"));
  const referee = guardians.find((g) => g.isPrimary) ?? guardians[0];
  if (!referee) return null;
  const refereeIds = guardians.map((g) => fromPublicId("user", g.userId));
  const refereeUuid = fromPublicId("user", referee.userId);
  const programme = await readProgramme(em);
  const [owner] = await em.execute<{ user_id: string }[]>(
    `SELECT user_id::text FROM referral_codes WHERE tenant_id = ?::uuid AND code = ?`,
    [t, code],
  );
  const [existing] = await em.execute<{ id: string }[]>(
    `SELECT id::text FROM referrals WHERE tenant_id = ?::uuid AND referee_user_id = ?::uuid`,
    [t, refereeUuid],
  );
  const why = referralBlocker({
    programme,
    referrerUserId: owner?.user_id ?? null,
    refereeUserIds: refereeIds,
    alreadyReferred: !!existing,
  });
  if (why) return null;
  const id = fromPublicId("referral", newPublicId("referral"));
  const rows = await em.execute<{ id: string }[]>(
    `INSERT INTO referrals
       (id, tenant_id, code, referrer_user_id, referee_user_id, athlete_id, status,
        reward_months, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?, ?::uuid, ?::uuid, ?, 'pending', ?, now(), now())
     ON CONFLICT (tenant_id, referee_user_id) DO NOTHING
     RETURNING id::text`,
    [id, t, code, owner!.user_id, refereeUuid, p.athleteId, programme.rewardMonths],
  );
  if (rows.length === 0) return null;
  if (qualifiesOn(programme.qualify, "registration")) await qualify(em, refereeUuid, p.athleteId);
  return toPublicId("referral", id);
}

/** Qualify the family's pending referral: both rewards become owed. Idempotent. */
export async function qualify(
  em: EntityManager,
  refereeUuid: string,
  sourceId: string,
): Promise<string | null> {
  const t = tid(em);
  const [row] = await em.execute<{ id: string; reward_months: number }[]>(
    `UPDATE referrals SET status = 'qualified', qualified_at = now(), updated_at = now(),
            referrer_reward = 'owed', referee_reward = 'owed', qualifying_source_id = ?,
            version = version + 1
      WHERE tenant_id = ?::uuid AND referee_user_id = ?::uuid AND status = 'pending'
      RETURNING id::text, reward_months`,
    [sourceId, t, refereeUuid],
  );
  if (!row) return null;
  const id = toPublicId("referral", row.id);
  await recordSystemAudit(
    toPublicId("tenant", t),
    {
      action: "referral.qualified",
      target: { type: "referral", id, label: id },
      changes: [
        { field: "status", before: "pending", after: "qualified", class: "public" },
        { field: "rewardMonths", after: row.reward_months, class: "public" },
      ],
      dedupeKey: `referral.qualified:${id}`,
    },
    await rootPathOf(em),
  );
  return id;
}

export const _referralRegistered = new Subscription(
  athleteRegistered,
  "marketing-referral-registered",
  {
    handler: async (msg) => {
      if (!msg.referralCode) return;
      await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
        recordReferral(em, {
          referralCode: msg.referralCode,
          athleteId: msg.athleteId,
          guardians: msg.guardians,
        }),
      );
    },
  },
);

export const _referralPaid = new Subscription(invoiceChanged, "marketing-referral-payment", {
  handler: async (msg) => {
    if (msg.kind !== "paid" || !msg.payerUserId?.startsWith("usr_")) return;
    await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
      qualify(em, fromPublicId("user", msg.payerUserId), msg.invoiceId),
    );
  },
});
