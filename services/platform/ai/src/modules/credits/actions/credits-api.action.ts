import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  aiCreditAllowance,
  aiCreditMonth,
  aiCreditPeriodStart,
  aiCreditResetsAt,
  aiMemberNearCap,
  aiRemainingOf,
  MAX_AI_MEMBER_CAP,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { randomUUID } from "node:crypto";
import { getAuthData } from "~encore/auth";
import { identity, tenancy } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import type { AuthData } from "#lib/auth-data";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { legacyOf } from "../../ai/actions/api.action";
import { recordAudit } from "../../ai/functions/audit-publish.function";
import { platformBudgetReading } from "../../ai/services/budget.service";
import { idempotencyStore } from "../../../infra/cache";
import { AiMemberCapRow, AiSettingsRow, AiUsageRow } from "../../../database/entities/entities";
import {
  academyMemberCap,
  creditsThisMonth,
  memberCapOf,
  sidekickAllowance,
  tokenPricedOn,
} from "../../ai/listeners/ledger.listener";
import { getOrm } from "../../../database/orm";
import type {
  AiSpendBreakdownWire,
  AiSpendMonthWire,
  AiSpendRowWire,
  AiSpendWire,
} from "../functions/credits-wire.function";
import { aiConfig } from "../../ai/actions/settings-read.action";
import { ACADEMY_KEY_SOURCE } from "../../ai/functions/academy-keys.function";
import { CREDIT_ROWS } from "../../ai/functions/usage-fold.function";

export type {
  AiPlatformBudgetWire,
  AiSpendBreakdownWire,
  AiSpendMonthWire,
  AiSpendRowWire,
  AiSpendWire,
} from "../functions/credits-wire.function";

/*
 * Credits views and the member caps (ADR 0038 §4, §6, §11). Every figure is derived from the
 * append-only `ai_usage` rows (and tenancy's top-up grants) — never a stored balance — and comes
 * from the ledger, never from model text.
 *
 *   GET  /ai/credits/me                     the caller's month: used, remaining, cap, allowance
 *   GET  /ai/credits/academy                owners / admins: by capability, by member, limits
 *   PUT  /ai/credits/member-caps/:userId    an owner sets one member's cap (idempotent, audited)
 *   ai.turnCredits                          internal: a question's credits for the reply line
 *   ai.aiOperatorSpend                      internal, operators only (support serves it as
 *                                           GET /support/operator/ai/spend): credits + provider
 *                                           cost per academy per month, month totals with the cost
 *                                           of one credit, and usage by provider / model /
 *                                           capability across academies (ACA-2268)
 *   ai.callPriceVersions                    internal: the price table each call was charged with
 *   ai.opsAcademyCredits                    internal: one academy's month in figures, for the ops
 *                                           console's academy page (ACA-2634; support calls it)
 *
 * With `ai.credits.tokenPriced` off the views answer in the legacy unit (one credit per
 * question; `tokenPriced: false`, no member cap), member caps can't be set and `turnCredits`
 * answers nulls, so the chat's `done` frame carries nothing new.
 */

type Tenant = AuthData & { tenantID: string };

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

export const MEMBER_CAPS_NEED_TOKEN_PRICING =
  "Member AI credit caps are not available yet: credits are still counted per answer";

async function topUpsLeft(tokenPriced: boolean): Promise<number> {
  try {
    return (await tenancy.aiTopUpBalance(tokenPriced ? { tokenPriced } : {})).remaining;
  } catch {
    return 0;
  }
}

async function planOf(): Promise<string | null> {
  try {
    return (await tenancy.planLimits()).plan;
  } catch {
    return null;
  }
}

/** The academy's limits this month, in the unit that applies. */
export interface Limits {
  tokenPriced: boolean;
  allowance: number | null;
  academyCap: number | null;
  topUpsLeft: number;
}

export async function limitsOf(a: Tenant): Promise<Limits> {
  const tokenPriced = await tokenPricedOn();
  // The academy's cap from the Settings Service (`ai.monthlyCap`; the former row as a fallback).
  const legacy = await withTenant(await getOrm(), a, async (em) =>
    legacyOf(await em.findOne(AiSettingsRow, {})),
  );
  const cfg = await aiConfig(a.tenantID, legacy);
  let allowance: number | null;
  if (tokenPriced) allowance = await sidekickAllowance();
  else {
    const plan = await planOf();
    allowance = plan === null ? null : aiCreditAllowance(plan);
  }
  return {
    tokenPriced,
    allowance,
    academyCap: cfg.monthlyCap,
    topUpsLeft: await topUpsLeft(tokenPriced),
  };
}

/** Credits used this month in the unit that applies: summed credits, or counted questions. */
async function used(em: EntityManager, userId: string | null, tokenPriced: boolean) {
  if (tokenPriced) return creditsThisMonth(em, userId);
  const since = aiCreditPeriodStart();
  // A call on the academy's own key (AI-D11) is billed by its provider: never a credit.
  const base = {
    createdAt: { $gte: since },
    outcome: "ok",
    source: { $ne: ACADEMY_KEY_SOURCE },
    ...CREDIT_ROWS,
  };
  return {
    member: userId ? await em.count(AiUsageRow, { ...base, userId }) : 0,
    academy: await em.count(AiUsageRow, base),
  };
}

/** What the academy has left: plan left + top-ups, never above its own cap's room. */
export function academyRemaining(usedCredits: number, l: Omit<Limits, "tokenPriced">) {
  const fromPlan =
    l.allowance === null ? null : Math.max(0, l.allowance - usedCredits) + l.topUpsLeft;
  const fromCap = l.academyCap === null ? null : Math.max(0, l.academyCap - usedCredits);
  if (fromPlan === null) return fromCap;
  return fromCap === null ? fromPlan : Math.min(fromPlan, fromCap);
}

// --- GET /ai/credits/me --------------------------------------------------------------------

export interface MyAiCreditsWire {
  /** Credits are priced from tokens (ADR 0038); false = one credit per answer (legacy). */
  tokenPriced: boolean;
  /** The caller's credits this month. */
  used: number;
  /** What the reply line shows: the smaller of the member's and the academy's remaining. */
  remaining: number | null;
  /** The caller's monthly cap (null = none). */
  cap: number | null;
  /** What `remaining` is "of": the member cap when it binds, else the academy's allowance. */
  allowance: number | null;
  /** The caller is at 80% (or more) of their own cap. */
  nearCap: boolean;
  /** When the credits reset (00:00 UTC on the 1st). */
  resetsAt: string;
}

async function myCredits(a: Tenant): Promise<MyAiCreditsWire> {
  const l = await limitsOf(a);
  const academyCapDefault = l.tokenPriced ? await academyMemberCap(a.tenantID) : 0;
  return withTenant(await getOrm(), a, async (em) => {
    const u = await used(em, a.userID, l.tokenPriced);
    const cap = l.tokenPriced ? await memberCapOf(em, a.userID, academyCapDefault) : null;
    const r = aiRemainingOf({
      memberRemaining: cap === null ? null : Math.max(0, cap - u.member),
      memberCap: cap,
      academyRemaining: academyRemaining(u.academy, l),
      academyAllowance: l.allowance,
    });
    return {
      tokenPriced: l.tokenPriced,
      used: u.member,
      remaining: r.remaining,
      cap,
      allowance: r.allowance,
      nearCap: aiMemberNearCap(u.member, cap),
      resetsAt: aiCreditResetsAt().toISOString(),
    };
  });
}

export const myAiCredits = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/credits/me" },
  async (): Promise<MyAiCreditsWire> => guard(() => myCredits(tenantCaller())),
);

// --- internal: a question's credits (the reply line) -------------------------------------------

export interface TurnCreditsRequest {
  /** The product tool loop's question (ai.step turnId). */
  turnId?: string | null;
  /** …or one-shot calls (`aic_…`, ai.generate ids), e.g. a run and its one regeneration. */
  callIds?: string[];
}

export interface TurnCreditsWire {
  tokenPriced: boolean;
  /** The question's credits; null while token pricing is off. */
  credits: number | null;
  remaining: number | null;
  allowance: number | null;
  /** The caller is at 80% of their own cap: the app shows a line under the reply. */
  nearCap: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const turnCredits = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/turn-credits" },
  async (req: TurnCreditsRequest): Promise<TurnCreditsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await tokenPricedOn()))
        return {
          tokenPriced: false,
          credits: null,
          remaining: null,
          allowance: null,
          nearCap: false,
        };
      const callIds = (req.callIds ?? []).filter((id) => id.startsWith("aic_")).slice(0, 10);
      const turnId = req.turnId && UUID.test(req.turnId) ? req.turnId : null;
      const credits =
        turnId || callIds.length
          ? await withTenant(await getOrm(), a, async (em) => {
              // The caller's own rows only: someone else's turn or call id adds nothing.
              const rows = await em.find(AiUsageRow, {
                userId: a.userID,
                ...(turnId ? { turnId } : { id: { $in: callIds } }),
              });
              return rows.reduce((n, r) => n + r.credits, 0);
            })
          : 0;
      const me = await myCredits(a);
      return {
        tokenPriced: true,
        credits,
        remaining: me.remaining,
        allowance: me.allowance,
        nearCap: me.nearCap,
      };
    }),
);

// --- GET /ai/credits/academy -----------------------------------------------------------------

export interface AcademyAiCreditsWire {
  tokenPriced: boolean;
  month: string;
  resetsAt: string;
  /** The academy's credits this month. */
  used: number;
  /** The plan allowance (null = no plan limit). */
  allowance: number | null;
  /** The academy's own monthly cap (null = none). */
  academyCap: number | null;
  /** Purchased credits left. */
  topUpsLeft: number;
  /** Plan left + top-ups, never above the academy cap's room (null = no limit). */
  remaining: number | null;
  /** `ai.credits.memberCap` (0 = none); null while token pricing is off. */
  memberCap: number | null;
  /** This month's credits per capability, most used first. */
  byCapability: { capability: string; credits: number }[];
  /**
   * Members who used AI this month or have their own cap: names read from identity per request
   * (never stored here), credits, their cap and whether it is their own override.
   */
  byMember: {
    userId: string;
    name: string;
    credits: number;
    cap: number | null;
    override: boolean;
  }[];
}

export function canSeeAcademy(a: Tenant): boolean {
  const root = rootOf(a);
  return can(a, "settings.tenant.edit", root) || can(a, "settings.billing.manage", root);
}

export const academyAiCredits = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/credits/academy" },
  async (): Promise<AcademyAiCreditsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!canSeeAcademy(a))
        throw coded.permissionDenied(
          "ai_missing_permission_settings_tenant_edit",
          "missing permission settings.tenant.edit",
        );
      const l = await limitsOf(a);
      const memberCapDefault = l.tokenPriced ? await academyMemberCap(a.tenantID) : null;
      const since = aiCreditPeriodStart();
      const view = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(AiUsageRow, { createdAt: { $gte: since }, outcome: "ok" });
        const charged = l.tokenPriced
          ? rows.map((r) => ({ capability: r.capability, userId: r.userId, credits: r.credits }))
          : rows
              .filter((r) => r.step === null || r.step === 1)
              .map((r) => ({ capability: r.capability, userId: r.userId, credits: 1 }));
        const byCap = new Map<string, number>();
        const byUser = new Map<string, number>();
        for (const r of charged) {
          byCap.set(r.capability, (byCap.get(r.capability) ?? 0) + r.credits);
          byUser.set(r.userId, (byUser.get(r.userId) ?? 0) + r.credits);
        }
        const overrides = l.tokenPriced ? await em.find(AiMemberCapRow, {}) : [];
        return { charged, byCap, byUser, overrides };
      });
      const usedTotal = view.charged.reduce((n, r) => n + r.credits, 0);
      const ids = [...new Set([...view.byUser.keys(), ...view.overrides.map((o) => o.userId)])];
      // Names for owners / admins only, read per request and never stored (identity).
      const names = new Map<string, string>();
      if (ids.length) {
        const { users } = await identity
          .userDirectory({ userIds: ids.slice(0, 500) })
          .catch(() => ({ users: [] as { userId: string; name: string }[] }));
        for (const u of users) names.set(u.userId, u.name);
      }
      const override = new Map(view.overrides.map((o) => [o.userId, o.cap]));
      return {
        tokenPriced: l.tokenPriced,
        month: aiCreditMonth(),
        resetsAt: aiCreditResetsAt().toISOString(),
        used: usedTotal,
        allowance: l.allowance,
        academyCap: l.academyCap,
        topUpsLeft: l.topUpsLeft,
        remaining: academyRemaining(usedTotal, l),
        memberCap: memberCapDefault,
        byCapability: [...view.byCap]
          .map(([capability, credits]) => ({ capability, credits }))
          .sort((x, y) => y.credits - x.credits || x.capability.localeCompare(y.capability)),
        byMember: ids
          .map((userId) => {
            const own = override.get(userId);
            const cap = own ?? memberCapDefault;
            return {
              userId,
              name: names.get(userId) ?? "",
              credits: view.byUser.get(userId) ?? 0,
              cap: cap && cap > 0 ? cap : null,
              override: own !== undefined,
            };
          })
          .sort((x, y) => y.credits - x.credits || x.name.localeCompare(y.name)),
      };
    }),
);

// --- PUT /ai/credits/member-caps/:userId -----------------------------------------------------

interface SetMemberCapRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  userId: string;
  /** Credits per month for this member; 0 = no cap; null = back to the academy's cap. */
  cap: number | null;
}

export interface MemberCapWire {
  userId: string;
  /** The member's own cap (null = the academy's applies). */
  cap: number | null;
}

export const setMemberAiCap = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/ai/credits/member-caps/:userId",
  },
  async (req: SetMemberCapRequest): Promise<MemberCapWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.tenant.edit", rootOf(a)))
        throw coded.permissionDenied(
          "ai_missing_permission_settings_tenant_edit",
          "missing permission settings.tenant.edit",
        );
      if (!(await tokenPricedOn()))
        throw coded.failedPrecondition(
          "ai_member_caps_need_token_pricing",
          MEMBER_CAPS_NEED_TOKEN_PRICING,
        );
      if (typeof req.userId !== "string" || !/^usr_[A-Za-z0-9]+$/.test(req.userId))
        throw coded.invalidArgument("ai_userid_must_be_member_id", "userId must be a member id");
      try {
        fromPublicId("user", req.userId);
      } catch {
        throw coded.invalidArgument("ai_userid_must_be_member_id", "userId must be a member id");
      }
      const cap = req.cap;
      if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > MAX_AI_MEMBER_CAP))
        throw coded.invalidArgument(
          "ai_cap_must_be_whole_number_from_0",
          `cap must be a whole number from 0 to ${MAX_AI_MEMBER_CAP}`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `setMemberAiCap:${req.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const before = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(AiMemberCapRow, { userId: req.userId });
            const prev = row?.cap ?? null;
            if (cap === null) {
              if (row) em.remove(row);
            } else if (row) {
              Object.assign(row, { cap, updatedBy: a.userID, updatedAt: new Date() });
            } else {
              em.create(AiMemberCapRow, {
                id: randomUUID(),
                tenantId: a.tenantID,
                userId: req.userId,
                cap,
                updatedBy: a.userID,
                updatedAt: new Date(),
              });
            }
            await em.flush();
            return prev;
          });
          // Ids and numbers only.
          await recordAudit(a, a.tenantID, {
            action: "ai_member_cap.changed",
            scopePath: rootOf(a),
            target: { type: "ai_settings", id: req.userId, label: "Member AI credit cap" },
            changes: [{ field: "cap", before, after: cap, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { userId: req.userId, cap };
        },
      );
    }),
);

// --- GET /ai/operator/spend ------------------------------------------------------------------

/** Platform operators only: the roster flag and a second factor, never inside a support session. */
export function operatorOnly(): void {
  const a = getAuthData() as AuthData | null;
  if (!a?.operator || a.actingFor)
    throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("ai_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
}

/** A summed group of usage rows, as Postgres answers it (numbers as text). */
interface UsageSum {
  month: string;
  provider: string;
  model: string | null;
  capability: string;
  credits: string;
  cost: string;
  calls: string;
  input: string;
  output: string;
}

/** Adds one summed group into the cross-academy breakdown (ACA-2268, A1 piece 5). */
function addToBreakdown(
  into: Map<string, AiSpendBreakdownWire>,
  bucket: string,
  r: UsageSum,
): void {
  const key = JSON.stringify([r.month, bucket, r.provider, r.model, r.capability]);
  const line = into.get(key) ?? {
    month: r.month,
    bucket,
    provider: r.provider,
    model: r.model,
    capability: r.capability,
    calls: 0,
    credits: 0,
    costMicros: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
  line.calls += Number(r.calls);
  line.credits += Number(r.credits);
  line.costMicros += Number(r.cost);
  line.inputTokens += Number(r.input);
  line.outputTokens += Number(r.output);
  into.set(key, line);
}

/** The platform's own calls for no academy (Ops assist, public help; counts only). */
async function platformUsageSince(oldest: Date): Promise<(UsageSum & { bucket: string })[]> {
  const orm = await getOrm();
  // guard-queries: global the usage rows of the platform's own calls have no academy (counts only).
  return orm.em
    .fork()
    .getConnection()
    .execute<(UsageSum & { bucket: string })[]>(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
              bucket, provider, model, capability,
              '0' AS credits,
              COALESCE(SUM(cost_micros), 0)::text AS cost,
              COUNT(*)::text AS calls,
              COALESCE(SUM(input_tokens), 0)::text AS input,
              COALESCE(SUM(output_tokens), 0)::text AS output
         FROM ai_platform_usage WHERE created_at >= ? GROUP BY 1, 2, 3, 4, 5`,
      [oldest],
    );
}

/** Month totals across academies, with the cost of one credit (ACA-2268, A1 piece 5). */
export function spendTotals(
  months: readonly string[],
  breakdown: readonly AiSpendBreakdownWire[],
): AiSpendMonthWire[] {
  return months.map((month) => {
    let calls = 0;
    let credits = 0;
    let costMicros = 0;
    let platformCostMicros = 0;
    for (const b of breakdown) {
      if (b.month !== month) continue;
      if (b.bucket === "academy") {
        calls += b.calls;
        credits += b.credits;
        costMicros += b.costMicros;
      } else platformCostMicros += b.costMicros;
    }
    return {
      month,
      calls,
      credits,
      costMicros,
      costPerCreditMicros: credits > 0 ? Math.round(costMicros / credits) : null,
      platformCostMicros,
    };
  });
}

const monthsBack = (n: number, now = new Date()) =>
  Array.from({ length: n }, (_, i) =>
    aiCreditMonth(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))),
  );

/**
 * Internal; operators only (spec 046 roster flag + a second factor; never inside a support
 * session). Exposed to the operator app by support (`GET /support/operator/ai/spend`), because a
 * tenant-data service answers an operator `not_found` (impersonationGuard, criterion 3.5):
 * credits and provider cost per academy per month, from the detail rows and the folded monthly
 * totals; the month totals with the cost of one credit; and the usage across academies (plus the
 * platform's own calls for no academy) by provider, model and capability (ACA-2268, A1 piece 5);
 * and the platform block (ACA-1400, AI-D15): the owner's monthly ceiling read now against this
 * month's spend, the alerts sent, and the public help chat's daily cap (budget.ts).
 * Counts and money only: no member, question or name of a person.
 */
export const aiOperatorSpend = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/operator-spend" },
  async (req: { months?: number }): Promise<AiSpendWire> =>
    guard(async () => {
      operatorOnly();
      const n = Math.min(13, Math.max(1, Math.trunc(Number(req.months ?? 3)) || 3));
      const months = monthsBack(n);
      const oldest = new Date(`${months.at(-1)}-01T00:00:00.000Z`);
      const orm = await getOrm();
      // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
      const tenants = await orm.em
        .fork()
        .getConnection()
        .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
      const rows: AiSpendRowWire[] = [];
      const breakdown = new Map<string, AiSpendBreakdownWire>();
      for (const t of tenants) {
        const tenantId = toPublicId("tenant", t.tenant_id);
        const got = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const detail = await em.execute<UsageSum[]>(
            `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
                    provider, model, capability,
                    COALESCE(SUM(credits), 0)::text AS credits,
                    COALESCE(SUM(cost_micros), 0)::text AS cost,
                    COUNT(*)::text AS calls,
                    COALESCE(SUM(input_tokens), 0)::text AS input,
                    COALESCE(SUM(output_tokens), 0)::text AS output
               FROM ai_usage WHERE created_at >= ? GROUP BY 1, 2, 3, 4`,
            [oldest],
          );
          // The fold keeps no model (DPIA C7): its lines carry model null.
          const folded = await em.execute<UsageSum[]>(
            `SELECT month, provider, NULL::text AS model, capability,
                    COALESCE(SUM(credits), 0)::text AS credits,
                    COALESCE(SUM(cost_micros), 0)::text AS cost,
                    COALESCE(SUM(calls), 0)::text AS calls,
                    COALESCE(SUM(input_tokens), 0)::text AS input,
                    COALESCE(SUM(output_tokens), 0)::text AS output
               FROM ai_usage_monthly WHERE month >= ? GROUP BY 1, 2, 4`,
            [months.at(-1)],
          );
          return [...detail, ...folded];
        });
        const byMonth = new Map<string, AiSpendRowWire>();
        for (const r of got) {
          addToBreakdown(breakdown, "academy", r);
          const row = byMonth.get(r.month) ?? {
            tenantId,
            name: "",
            month: r.month,
            credits: 0,
            costMicros: 0,
            calls: 0,
          };
          row.credits += Number(r.credits);
          row.costMicros += Number(r.cost);
          row.calls += Number(r.calls);
          byMonth.set(r.month, row);
        }
        rows.push(...byMonth.values());
      }
      for (const r of await platformUsageSince(oldest)) addToBreakdown(breakdown, r.bucket, r);
      const lines = [...breakdown.values()].sort(
        (x, y) =>
          y.month.localeCompare(x.month) ||
          y.costMicros - x.costMicros ||
          x.bucket.localeCompare(y.bucket) ||
          x.provider.localeCompare(y.provider) ||
          (x.model ?? "").localeCompare(y.model ?? "") ||
          x.capability.localeCompare(y.capability),
      );
      const ids = [...new Set(rows.map((r) => r.tenantId))];
      const names = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { tenants: got } = await tenancy
          .tenantSummaries({ ids: ids.slice(i, i + 200) })
          .catch(() => ({ tenants: [] as { id: string; name: string }[] }));
        for (const s of got) names.set(s.id, s.name);
      }
      for (const r of rows) r.name = names.get(r.tenantId) ?? "";
      rows.sort(
        (x, y) =>
          y.month.localeCompare(x.month) ||
          y.costMicros - x.costMicros ||
          x.name.localeCompare(y.name),
      );
      return {
        months,
        rows,
        totals: spendTotals(months, lines),
        breakdown: lines,
        platform: await platformBudgetReading(),
      };
    }),
);

// --- internal: one academy's credits for the ops console (ACA-2634) ---------------------------

/** One academy's AI credits this month, as the ops console's academy page shows them. Counts only. */
export interface OpsAcademyCreditsWire {
  /** Credits are priced from tokens; false = one credit per answer (legacy). */
  tokenPriced: boolean;
  /** The month the figures are for (`YYYY-MM`, UTC). */
  month: string;
  /** Credits the academy used this month. */
  used: number;
  /** The plan's monthly allowance (null = unlimited or no plan record). */
  allowance: number | null;
  /** What the academy has left: plan left + top-ups, never above its own cap's room. */
  remaining: number | null;
  /** When the credits reset (00:00 UTC on the 1st). */
  resetsAt: string;
}

/**
 * Internal (ACA-2634, board OpsAcademy "AI credits used"): the academy's credits this month in the
 * unit that applies, for the Support Service, which checks the Operator Flag and the second factor
 * first and calls as the academy (synthetic auth, tenant from the server). The same figures as the
 * owners' `GET /ai/credits/academy`, without any member, capability or name.
 */
export const opsAcademyCredits = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/ops-academy-credits" },
  async (): Promise<OpsAcademyCreditsWire> =>
    guard(async () => {
      const a = tenantCaller();
      const l = await limitsOf(a);
      const u = await withTenant(await getOrm(), a, (em) => used(em, null, l.tokenPriced));
      return {
        tokenPriced: l.tokenPriced,
        month: aiCreditMonth(),
        used: u.academy,
        allowance: l.allowance,
        remaining: academyRemaining(u.academy, l),
        resetsAt: aiCreditResetsAt().toISOString(),
      };
    }),
);

// --- internal: price versions of calls (operator feedback review) ------------------------------

/**
 * Internal (assistant's operator feedback review): which price table each metered call was
 * charged with and its model, for one academy. A platform operator (second factor, outside a
 * session) may ask for any academy; inside a support session only for the session's academy.
 * Ids and version strings only.
 */
export const callPriceVersions = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/call-price-versions" },
  async (req: {
    tenantId: string;
    callIds: string[];
  }): Promise<{ calls: { id: string; priceVersion: string | null; model: string }[] }> =>
    guard(async () => {
      const a = getAuthData() as AuthData | null;
      const sessionHere = !!a?.actingFor && a.tenantID === req.tenantId;
      if (!sessionHere) operatorOnly();
      const ids = (req.callIds ?? []).filter((id) => /^aic_[A-Za-z0-9]+$/.test(id)).slice(0, 1000);
      if (!ids.length) return { calls: [] };
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.find(AiUsageRow, { id: { $in: ids } }),
      );
      return {
        calls: rows.map((r) => ({
          id: r.id,
          priceVersion: r.priceVersion ?? null,
          model: r.model,
        })),
      };
    }),
);
