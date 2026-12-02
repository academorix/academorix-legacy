import { fromPublicId, withTenant } from "@academorix/db";
import { aiCreditMonth, aiCreditPeriodStart, aiCreditResetsAt } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { randomUUID } from "node:crypto";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import {
  CHANNEL_COST_CURRENCY,
  CHANNEL_PRICE_VERSION,
  channelCostsView,
  channelUsageLines,
  cleanRefId,
  isAiMessageChannel,
  isMessageKind,
  MAX_MESSAGES_PER_SEND,
  messageCostMicros,
  outsideCallsView,
  outsideClientOf,
  type ChannelCostRow,
  type ChannelUsageRow,
  type OutsideCallRow,
} from "./channel-metering-rule";
import { canSeeAcademy } from "../../credits/actions/credits-api.action";
import { tokenPricedOn } from "../listeners/ledger.listener";
import { getOrm } from "../../../database/orm";

/*
 * Metering for every channel and outside assistant (ACA-2751; the rules are
 * channel-metering-rule.ts):
 *
 *   ai.countOutsideCall    internal, as the member whose grant called: one outside-assistant MCP
 *                          call counted (ran or refused) against (member, app, month). Counted,
 *                          never charged: no credit, hold, cap or platform spend.
 *   ai.recordChannelCost   internal, as the member or the academy's system caller: one send on a
 *                          chat app or email, priced from `CHANNEL_PRICES` now, stored once per
 *                          provider message id (or run id) in integer micro-US$.
 *   GET /ai/usage/channels/me        any member: this month's questions and credits per channel,
 *                                    and their own outside-assistant calls per app
 *   GET /ai/usage/channels/academy   owners / admins (`settings.tenant.edit` or
 *                                    `settings.billing.manage`, as GET /ai/credits/academy): the
 *                                    same for the whole academy with member counts, and what
 *                                    sending cost per channel and kind, in US cents
 *
 * A model call's channel is written by the engine itself (api.ts `meterRow`, from the channel the
 * calling service named on ai.generate / ai.step), through the in-app gate: the same switches,
 * credits, member and academy caps, plan allowance, top-ups and platform budget check (budget.ts).
 * Tenant and member always come from AuthData, never from a request field. Every view is numbers,
 * channel words and app names: never a message, question, tool argument or output, phone number
 * or address.
 */

type Tenant = AuthData & { tenantID: string };

const ZERO_USER = "00000000-0000-0000-0000-000000000000";

/** The usage retention and erasure jobs visit every academy with metering rows (as meterRow does). */
async function knownTenant(em: EntityManager, tenantID: string): Promise<void> {
  await em.execute(
    "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
    [fromPublicId("tenant", tenantID)],
  );
}

/** A member of an academy: an outside call is always someone's. */
function memberCaller(): Tenant {
  const a = tenantCaller();
  if (!a.userID.startsWith("usr_"))
    throw coded.invalidArgument("ai_outside_call_invalid", "an outside call needs a member");
  return a;
}

// --- internal: one outside-assistant call ----------------------------------------------------------

export interface OutsideCallRequest {
  /** The app's client id from the grant; null = the person's own pasted token. */
  clientId?: string | null;
  /** The app's public name when the grant carries one. */
  clientName?: string | null;
  /** "ok" (the tool ran) or "refused" (the call reached a tool and was refused). */
  outcome: string;
}

export interface OutsideCallResult {
  counted: boolean;
}

export const countOutsideCall = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/outside-calls" },
  async (req: OutsideCallRequest): Promise<OutsideCallResult> =>
    guard(async () => {
      const a = memberCaller();
      if (req.outcome !== "ok" && req.outcome !== "refused")
        throw coded.invalidArgument("ai_outside_call_invalid", "outcome must be ok or refused");
      const c = outsideClientOf(req.clientId, req.clientName);
      const ran = req.outcome === "ok";
      const now = new Date();
      await withTenant(await getOrm(), a, async (em) => {
        await knownTenant(em, a.tenantID);
        // One atomic upsert per call: parallel calls never lose a count.
        await em.execute(
          `INSERT INTO ai_outside_calls
             (id, tenant_id, user_id, client_id, client_name, month, calls, refused, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, user_id, client_id, month)
             WHERE user_id <> '${ZERO_USER}'
           DO UPDATE SET calls = ai_outside_calls.calls + EXCLUDED.calls,
                         refused = ai_outside_calls.refused + EXCLUDED.refused,
                         client_name = COALESCE(EXCLUDED.client_name, ai_outside_calls.client_name),
                         updated_at = EXCLUDED.updated_at`,
          [
            randomUUID(),
            fromPublicId("tenant", a.tenantID),
            fromPublicId("user", a.userID),
            c.clientId,
            c.clientName,
            aiCreditMonth(now),
            ran ? 1 : 0,
            ran ? 0 : 1,
            now,
          ],
        );
      });
      return { counted: true };
    }),
);

// --- internal: one send's cost ----------------------------------------------------------------------

export interface ChannelCostRequest {
  /** whatsapp | telegram | email | apple */
  channel: string;
  /** session | utility_template (WhatsApp); message (the others). */
  kind: string;
  /** The provider's message id, or our own run id: one row per send whatever the retries. */
  refId: string;
  /** Whole messages in this send, 1–20 (default 1). */
  messages?: number;
}

export interface ChannelCostResult {
  /** False when this send was already recorded (nothing added). */
  recorded: boolean;
  costMicros: number;
  priceVersion: string;
}

export const recordChannelCost = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/channel-costs" },
  async (req: ChannelCostRequest): Promise<ChannelCostResult> =>
    guard(async () => {
      const a = tenantCaller();
      const channel = req.channel;
      const kind = req.kind;
      if (!isAiMessageChannel(channel) || !isMessageKind(channel, kind))
        throw coded.invalidArgument(
          "ai_channel_cost_invalid",
          "channel and kind must be a channel's message kind",
        );
      const refId = cleanRefId(req.refId);
      const messages = req.messages ?? 1;
      if (!refId || !Number.isInteger(messages) || messages < 1 || messages > MAX_MESSAGES_PER_SEND)
        throw coded.invalidArgument(
          "ai_channel_cost_invalid",
          `refId must be an id and messages 1–${MAX_MESSAGES_PER_SEND}`,
        );
      const costMicros = messageCostMicros(channel, kind, messages);
      const inserted = await withTenant(await getOrm(), a, async (em) => {
        await knownTenant(em, a.tenantID);
        return em.execute<{ id: string }[]>(
          `INSERT INTO ai_channel_costs
             (id, tenant_id, channel, kind, ref_id, messages, cost_micros, price_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, now())
           ON CONFLICT (tenant_id, channel, ref_id) DO NOTHING
           RETURNING id`,
          [
            randomUUID(),
            fromPublicId("tenant", a.tenantID),
            channel,
            kind,
            refId,
            messages,
            costMicros,
            CHANNEL_PRICE_VERSION,
          ],
        );
      });
      return {
        recorded: inserted.length > 0,
        costMicros: inserted.length > 0 ? costMicros : 0,
        priceVersion: CHANNEL_PRICE_VERSION,
      };
    }),
);

// --- the views ---------------------------------------------------------------------------------------

export interface AiChannelUsageLineWire {
  /** in_app | whatsapp | telegram | email | apple | brief */
  channel: string;
  questions: number;
  credits: number;
  /** Distinct members (academy view; 0 in the person's own). */
  members: number;
}

export interface AiOutsideCallLineWire {
  clientId: string;
  /** The app's public name, else null (the id, or "personal_token" for a pasted token). */
  clientName: string | null;
  calls: number;
  refused: number;
  /** Distinct members (academy view; 0 in the person's own). */
  members: number;
}

export interface AiOutsideCallsWire {
  /** Calls that ran, every app together: counted, never charged. */
  calls: number;
  refused: number;
  byClient: AiOutsideCallLineWire[];
}

export interface MyAiChannelUsageWire {
  /** Credits are priced from tokens (ADR 0038); false = one credit per question (legacy). */
  tokenPriced: boolean;
  /** YYYY-MM (UTC). */
  month: string;
  resetsAt: string;
  /** Channels with any use this month, in a fixed order. */
  byChannel: AiChannelUsageLineWire[];
  outside: AiOutsideCallsWire;
}

export interface AiChannelCostLineWire {
  channel: string;
  kind: string;
  messages: number;
  /** Integer minor units of `currency` (US cents). */
  amountMinor: number;
}

export interface AiChannelCostsWire {
  /** "USD": the providers bill the platform in US dollars. */
  currency: string;
  totalMinor: number;
  /** The price table sends are recorded with now. */
  priceVersion: string;
  lines: AiChannelCostLineWire[];
}

export interface AcademyAiChannelUsageWire {
  tokenPriced: boolean;
  month: string;
  resetsAt: string;
  byChannel: AiChannelUsageLineWire[];
  outside: AiOutsideCallsWire;
  /** What sending on chat apps and email cost this month, per channel and kind. */
  messageCosts: AiChannelCostsWire;
}

/** This month's answered rows per (channel, member), added up in the database. */
async function usageRows(em: EntityManager, userId: string | null): Promise<ChannelUsageRow[]> {
  const rows = await em.execute<
    { channel: string; user_id: string; credits: string | number; questions: string | number }[]
  >(
    `SELECT channel, user_id::text AS user_id,
            COALESCE(SUM(credits), 0) AS credits,
            COUNT(*) FILTER (WHERE step IS NULL OR step = 1) AS questions
       FROM ai_usage
      WHERE created_at >= ? AND outcome = 'ok'
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        ${userId ? "AND user_id = ?" : ""}
      GROUP BY channel, user_id`,
    userId ? [aiCreditPeriodStart(), fromPublicId("user", userId)] : [aiCreditPeriodStart()],
  );
  return rows.map((r) => ({
    channel: r.channel,
    userId: r.user_id,
    credits: Number(r.credits),
    questions: Number(r.questions),
  }));
}

/** This month's outside-call counters (one member's, or the academy's). */
async function outsideRows(em: EntityManager, userId: string | null): Promise<OutsideCallRow[]> {
  const rows = await em.execute<
    {
      user_id: string;
      client_id: string;
      client_name: string | null;
      calls: string | number;
      refused: string | number;
    }[]
  >(
    `SELECT user_id::text AS user_id, client_id, client_name, calls, refused
       FROM ai_outside_calls
      WHERE month = ?
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        ${userId ? "AND user_id = ?" : ""}`,
    userId ? [aiCreditMonth(), fromPublicId("user", userId)] : [aiCreditMonth()],
  );
  return rows.map((r) => ({
    userId: r.user_id,
    clientId: r.client_id,
    clientName: r.client_name,
    calls: Number(r.calls),
    refused: Number(r.refused),
  }));
}

/** This month's sends per (channel, kind), added up in the database. */
async function costRows(em: EntityManager): Promise<ChannelCostRow[]> {
  const rows = await em.execute<
    { channel: string; kind: string; messages: string | number; cost: string | number }[]
  >(
    `SELECT channel, kind, COALESCE(SUM(messages), 0) AS messages,
            COALESCE(SUM(cost_micros), 0) AS cost
       FROM ai_channel_costs
      WHERE created_at >= ?
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      GROUP BY channel, kind`,
    [aiCreditPeriodStart()],
  );
  return rows.map((r) => ({
    channel: r.channel,
    kind: r.kind,
    messages: Number(r.messages),
    costMicros: Number(r.cost),
  }));
}

export const myAiChannelUsage = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/usage/channels/me" },
  async (): Promise<MyAiChannelUsageWire> =>
    guard(async () => {
      const a = tenantCaller();
      const tokenPriced = await tokenPricedOn();
      const userId = a.userID.startsWith("usr_") ? a.userID : null;
      // No member (a system caller) has no usage of their own.
      const view = userId
        ? await withTenant(await getOrm(), a, async (em) => ({
            usage: await usageRows(em, userId),
            outside: await outsideRows(em, userId),
          }))
        : { usage: [], outside: [] };
      return {
        tokenPriced,
        month: aiCreditMonth(),
        resetsAt: aiCreditResetsAt().toISOString(),
        byChannel: channelUsageLines(view.usage, { tokenPriced, countMembers: false }),
        outside: outsideCallsView(view.outside, { countMembers: false }),
      };
    }),
);

export const academyAiChannelUsage = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/usage/channels/academy" },
  async (): Promise<AcademyAiChannelUsageWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!canSeeAcademy(a))
        throw coded.permissionDenied(
          "ai_missing_permission_settings_tenant_edit",
          "missing permission settings.tenant.edit",
        );
      const tokenPriced = await tokenPricedOn();
      const view = await withTenant(await getOrm(), a, async (em) => ({
        usage: await usageRows(em, null),
        outside: await outsideRows(em, null),
        costs: await costRows(em),
      }));
      const costs = channelCostsView(view.costs);
      return {
        tokenPriced,
        month: aiCreditMonth(),
        resetsAt: aiCreditResetsAt().toISOString(),
        byChannel: channelUsageLines(view.usage, { tokenPriced, countMembers: true }),
        outside: outsideCallsView(view.outside, { countMembers: true }),
        messageCosts: {
          currency: CHANNEL_COST_CURRENCY,
          totalMinor: costs.totalMinor,
          priceVersion: CHANNEL_PRICE_VERSION,
          lines: costs.lines,
        },
      };
    }),
);
