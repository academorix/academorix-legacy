import { fromPublicId, withTenant } from "@academorix/db";
import {
  aiCreditMonth,
  aiCreditPeriodStart,
  aiCreditResetsAt,
  aiCreditThresholdReached,
  aiTokenCreditAllowance,
  capabilitySwitchedOff,
  CREDIT_CAP_SETTING,
  DEFAULT_AI_MEMBER_CAP,
  parseCapabilitySwitches,
  videoAnalysisAllowance,
  withContractAllowance,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { randomUUID } from "node:crypto";
import { iam, settings, tenancy } from "~encore/clients";
import { flags } from "../functions/flag-reads";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs } from "../../../../../../lib/synthetic-auth";
import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../../../../../lib/settings-client";
import { settingsChanged } from "../../../../../settings/src/infra/topics";
import { creditGate, pauseMessage, type CreditStop } from "../../credits/functions/credits";
import { AiCreditAlertRow, AiMemberCapRow } from "../../../database/entities/entities";
import { aiCreditAlert } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { MEMBER_CAP_KEY, memberCapError } from "../functions/settings-definitions";
import { coded } from "../../../../../../lib/errors";

/*
 * The credits ledger's Encore side (ADR 0038): the flags, the member cap, the gate under the
 * (tenant, month) lock with its 1-credit holds, and the 80% / 100% alerts. The arithmetic is pure
 * (credits.ts, prices.ts); the rows are `ai_usage` (append-only; remaining is always derived).
 *
 * While `ai.credits.tokenPriced` is off (the default everywhere) none of this gates anything: the
 * legacy one-credit-per-question count in api.ts `admit` stays the gate, no hold is taken, no
 * member cap is read and no alert is sent. `meter` still writes each row's cost and credits.
 */

type Tenant = AuthData & { tenantID: string };

/** Token-priced credits (ADR 0038 §12): the operator's global `ai.credits.tokenPriced`. */
export async function tokenPricedOn(): Promise<boolean> {
  return (await flags.capabilityFlag({ key: "ai.credits.tokenPriced" })).on;
}

// --- allowances (owner decision 2026-11-12) ------------------------------------------------------

/**
 * The caller's plan, its status and the running subscription's pinned price-book version (M5:
 * a subscription pinned before version 4 keeps that version's allowances); a tenancy failure
 * reads as no plan record (Pro's figures).
 */
export async function planState(): Promise<{
  plan: string | null;
  status: string | null;
  pinnedVersion: number | null;
}> {
  try {
    return await tenancy.planLimits();
  } catch {
    return { plan: null, status: null, pinnedVersion: null };
  }
}

/** An operator's contract figure for the caller's academy (a number flag; 0 or unreadable = none). */
async function contractFigure(
  key: "ai.credits.contractAllowance" | "ai.video.contractAllowance",
): Promise<number> {
  try {
    return key === "ai.credits.contractAllowance"
      ? (await flags.capabilityNumber({ key: "ai.credits.contractAllowance" })).value
      : (await flags.capabilityNumber({ key: "ai.video.contractAllowance" })).value;
  } catch {
    return 0;
  }
}

/**
 * The academy's Sidekick credits this month (token-priced): the plan's (a trial 300, Starter 500,
 * Pro 1,000, Business 2,000, Enterprise 6,000; a subscription pinned before price-book version 4
 * keeps 3,000 / 10,000), raised by an operator's contract figure.
 */
export async function sidekickAllowance(): Promise<number | null> {
  const p = await planState();
  return withContractAllowance(
    aiTokenCreditAllowance(p.plan, p.status, p.pinnedVersion),
    await contractFigure("ai.credits.contractAllowance"),
  );
}

/**
 * The academy's Video Analytics videos this month: the plan's (a trial 1, Starter 1, Pro 2,
 * Business 4, Enterprise 12; pinned before version 4: 6 / 20), raised by a contract figure.
 */
export async function videoAllowance(): Promise<number> {
  const p = await planState();
  return (
    withContractAllowance(
      videoAnalysisAllowance(p.plan, p.status, p.pinnedVersion),
      await contractFigure("ai.video.contractAllowance"),
    ) ?? 0
  );
}

/**
 * The operator's per-capability switch (`ai.capabilities.off`, a comma list; an academy may add
 * to it through its tenant override). Read as the caller, so the tenant layer applies. Fails
 * closed like the kill switch: if the flag can't be read the call is refused.
 */
export async function capabilityOff(capability: string): Promise<boolean> {
  const list = parseCapabilitySwitches(
    (await flags.capabilityText({ key: "ai.capabilities.off" })).value,
  );
  return capabilitySwitchedOff(list, capability);
}

// --- member cap ------------------------------------------------------------------------------

let settingsClient: Promise<SettingsClient> | null = null;
const getSettings = () =>
  (settingsClient ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _aiSettingsCache = new Subscription(settingsChanged, "ai-settings-cache", {
  handler: async (e) => (await getSettings()).invalidate(e.tenantId),
});

/** The academy's `ai.credits.memberCap` (default 150; a bad value falls back to the default). */
export async function academyMemberCap(tenantId: string): Promise<number> {
  const v = await (await getSettings()).value(tenantId, MEMBER_CAP_KEY);
  return memberCapError(v) === null ? (v as number) : DEFAULT_AI_MEMBER_CAP;
}

/**
 * The academy's own cap on the Video Analytics pool (`billing.credits.video.academyCap`, set by a
 * billing manager; organization pools share like credits). 0, unset or a bad value = no cap.
 */
export async function academyVideoCap(tenantId: string): Promise<number | null> {
  try {
    const v = await (await getSettings()).value(tenantId, CREDIT_CAP_SETTING.video);
    return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** A member's cap: the owner's override for them, else the academy's (0 = no cap → null). */
export async function memberCapOf(
  em: EntityManager,
  userId: string,
  academyCap: number,
): Promise<number | null> {
  const o = await em.findOne(AiMemberCapRow, { userId });
  const cap = o ? o.cap : academyCap;
  return cap > 0 ? cap : null;
}

// --- sums ------------------------------------------------------------------------------------

const lockKey = (tenantId: string, month: string) => `ai-credits:${tenantId}:${month}`;

/** Serialise every credit decision of one academy in one month (a transaction-scoped lock). */
export const lockPeriod = (em: EntityManager, tenantId: string, at = new Date()) =>
  em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
    lockKey(tenantId, aiCreditMonth(at)),
  ]);

export interface PeriodSums {
  member: number;
  academy: number;
}

/** Credits charged this month: the member's and the academy's (ok rows; others are 0 anyway). */
export async function creditsThisMonth(
  em: EntityManager,
  userId: string | null,
  at = new Date(),
): Promise<PeriodSums> {
  const rows = await em.execute<{ member: string | number | null; academy: string | number }[]>(
    `SELECT COALESCE(SUM(credits) FILTER (WHERE user_id = ?), 0) AS member,
            COALESCE(SUM(credits), 0) AS academy
       FROM ai_usage WHERE created_at >= ? AND outcome = 'ok'`,
    [userId ? fromPublicId("user", userId) : null, aiCreditPeriodStart(at)],
  );
  return { member: Number(rows[0]?.member ?? 0), academy: Number(rows[0]?.academy ?? 0) };
}

interface HoldSums {
  member: number;
  academy: number;
  topUp: number;
}

async function openHolds(em: EntityManager, userId: string): Promise<HoldSums> {
  await em.execute("DELETE FROM ai_credit_holds WHERE expires_at < now()");
  const rows = await em.execute<{ member: string; academy: string; top_up: string }[]>(
    `SELECT COUNT(*) FILTER (WHERE user_id = ?)::text AS member,
            COUNT(*)::text AS academy,
            COUNT(*) FILTER (WHERE source = 'top_up')::text AS top_up
       FROM ai_credit_holds`,
    [fromPublicId("user", userId)],
  );
  return {
    member: Number(rows[0]?.member ?? 0),
    academy: Number(rows[0]?.academy ?? 0),
    topUp: Number(rows[0]?.top_up ?? 0),
  };
}

// --- the gate --------------------------------------------------------------------------------

/** How long a turn's hold lasts if its first step is never metered (a crashed turn). */
export const HOLD_MS = 10 * 60_000;

export interface HoldInput {
  /** The academy's own cap (`ai_settings.monthly_cap`, credits); null = none. */
  academyCap: number | null;
  /** The plan's token-priced allowance; null = no plan limit. */
  allowance: number | null;
  /** Purchased credits left (tenancy; read before the transaction). */
  topUpsLeft: number;
  /** The academy's `ai.credits.memberCap` (read before the transaction). */
  academyMemberCap: number;
  /** The product tool loop's question; null for a one-shot call. */
  turnId: string | null;
}

export interface Hold {
  id: string;
  fromTopUp: boolean;
}

/**
 * Check before (ADR 0038 §7): under the (tenant, month) lock, the member and the academy each
 * need at least 1 credit left at every level that applies, counting other turns' open holds; then
 * this turn holds 1 credit until its first step is metered. A stop answers `resource_exhausted`
 * with the pause line (who can add credits, when they reset).
 */
export async function holdCredit(
  a: Tenant,
  o: HoldInput,
  /** Only ask: the same checks and the same stop, but no hold is taken (the id is empty). */
  checkOnly = false,
): Promise<Hold> {
  const now = new Date();
  return withTenant(await getOrm(), a, async (em) => {
    await lockPeriod(em, a.tenantID, now);
    const used = await creditsThisMonth(em, a.userID, now);
    const held = await openHolds(em, a.userID);
    const memberCap = await memberCapOf(em, a.userID, o.academyMemberCap);
    const g = creditGate({
      memberUsed: used.member + held.member,
      memberCap,
      academyUsed: used.academy + held.academy,
      academyCap: o.academyCap,
      allowance: o.allowance,
      topUpsLeft: o.topUpsLeft - held.topUp,
    });
    if (g.stop)
      throw coded.resourceExhausted("ai_credits_paused", pause(g.stop, memberCap, o, now));
    if (checkOnly) return { id: "", fromTopUp: g.fromTopUp };
    const id = randomUUID();
    await em.execute(
      `INSERT INTO ai_credit_holds (id, tenant_id, user_id, turn_id, source, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        fromPublicId("tenant", a.tenantID),
        fromPublicId("user", a.userID),
        o.turnId,
        g.fromTopUp ? "top_up" : "plan",
        now,
        new Date(now.getTime() + HOLD_MS),
      ],
    );
    return { id, fromTopUp: g.fromTopUp };
  });
}

function pause(
  stop: Exclude<CreditStop, null>,
  memberCap: number | null,
  o: HoldInput,
  now: Date,
): string {
  return pauseMessage(
    stop,
    stop === "member_cap" ? memberCap : stop === "academy_cap" ? o.academyCap : o.allowance,
    aiCreditResetsAt(now),
  );
}

/** Release a turn's hold once its first step is metered (inside meter's transaction). */
export async function releaseHold(
  em: EntityManager,
  hold: { holdId: string | null; turnId: string | null },
): Promise<void> {
  if (hold.holdId) await em.execute("DELETE FROM ai_credit_holds WHERE id = ?", [hold.holdId]);
  if (hold.turnId) await em.execute("DELETE FROM ai_credit_holds WHERE turn_id = ?", [hold.turnId]);
}

// --- alerts ----------------------------------------------------------------------------------

/**
 * After a charged row (token pricing on): when the academy crosses 80% or 100% of its credits
 * this month — the smaller of its own cap and the plan allowance — owners / admins who can edit
 * academy settings or billing get one in-app notification and one email. The key (tenant, month,
 * pool, threshold) makes each alert go out once (`ai_credit_alerts`, unique). Numbers only. Best
 * effort: never fails the call that triggered it.
 */
export async function maybeAlert(
  a: Tenant,
  limits: { academyCap: number | null; allowance: number | null },
): Promise<void> {
  const limit =
    limits.academyCap === null
      ? limits.allowance
      : limits.allowance === null
        ? limits.academyCap
        : Math.min(limits.academyCap, limits.allowance);
  await alertPool(
    a,
    "credits",
    limit,
    async (em, now) => (await creditsThisMonth(em, null, now)).academy,
  );
}

/** Which allowance an alert is about: the Sidekick credits or the Video Analytics videos. */
export type AlertPool = "credits" | "video";

/**
 * The 80% / 100% alerts for one pool (each allowance alerts on its own): `usedNow` reads this
 * month's use inside the tenant transaction. Every threshold reached and not yet sent this month
 * is sent once, in order. Best effort: a failure is logged, never thrown.
 */
export async function alertPool(
  a: Tenant,
  pool: AlertPool,
  limit: number | null,
  usedNow: (em: EntityManager, now: Date) => Promise<number>,
): Promise<void> {
  try {
    if (limit === null || limit <= 0) return;
    const now = new Date();
    const month = aiCreditMonth(now);
    const due = await withTenant(await getOrm(), a, async (em) => {
      const used = await usedNow(em, now);
      const reached = aiCreditThresholdReached(used, limit);
      if (reached === null) return null;
      // Every threshold reached and not yet sent (a jump from 70% to 100% sends both, in order).
      const sent = new Set(
        (await em.find(AiCreditAlertRow, { month, pool })).map((r) => r.threshold as number),
      );
      const out: { threshold: 80 | 100; used: number }[] = [];
      for (const t of [80, 100] as const) {
        if (t > reached || sent.has(t)) continue;
        const ins = await em.execute<{ id: string }[]>(
          `INSERT INTO ai_credit_alerts (id, tenant_id, month, pool, threshold, sent_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, month, pool, threshold) DO NOTHING RETURNING id`,
          [randomUUID(), fromPublicId("tenant", a.tenantID), month, pool, t, now],
        );
        if (ins.length) out.push({ threshold: t, used });
      }
      return out;
    });
    if (!due?.length) return;
    const recipients = await alertRecipients(a.tenantID);
    for (const d of due)
      await aiCreditAlert.publish({
        version: 1,
        tenantId: a.tenantID,
        month,
        threshold: d.threshold,
        used: d.used,
        limit,
        resetsAt: aiCreditResetsAt(now).toISOString(),
        recipientUserIds: recipients,
        occurredAt: now.toISOString(),
        ...(pool === "video" ? { pool } : {}),
      });
  } catch (e) {
    warn("ai allowance alert not sent", {
      pool,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/** Owners / admins who can edit academy settings or billing (ids only), as the academy. */
async function alertRecipients(tenantId: string): Promise<string[]> {
  const as = { authData: authAs({ tenantID: tenantId, name: "AI credit alerts" }) };
  const out = new Set<string>();
  for (const permission of ["settings.tenant.edit", "settings.billing.manage"]) {
    const { holders } = await iam.permissionHolders({ permission }, as);
    for (const h of holders) out.add(h.userId);
  }
  return [...out];
}
