import { createHash } from "node:crypto";

import { withGlobal } from "@academorix/db";
import { error as logError } from "encore.dev/log";
import { ai, config, settings } from "~encore/clients";

import type { AuditInput } from "../../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { aiLimitDay, aiLimitMinute } from "../../../infra/cache";
import { CHANNEL_FLAG } from "./consent-channels-rule";
import { AssistantAiClientBlockRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  aiClientBlockMatch,
  aiClientCounterParts,
  aiClientRefusedAudit,
  cleanClientOrigins,
  namedAiClient,
  type AiClientBlockEntry,
  type AiClientIdentity,
  type AiClientRef,
  type AiClientRefusal,
} from "./policy/client-identity-rule";
import {
  AI_LIMIT_SETTING_PREFIX,
  academyLimitOverride,
  aiKillVerdict,
  availabilityLevel,
  limitsFor,
  takeAiCall,
  type AiCallSubject,
  type AiKillVerdict,
  type AiLimitCall,
  type AiLimitStore,
  type AiLimitVerdict,
} from "./policy/limits-rule";
import type { AssistantChannel } from "./security/channel-rules";

/*
 * ACA-2746, the I/O side of `policy/limits-rule.ts`: the five kill switches read on every request
 * (never cached, so a switch turned off answers on the next request), the counters per grant or
 * link, per academy and per client (Encore cache, one atomic increment per counter), and the
 * operator's client block list (`assistant_ai_client_blocks`, written in Ops through
 * `policy/client-blocks.ts`).
 *
 * Callers:
 *   mcp.ts               every message: the platform and academy switches (`ai.availability`), the
 *                        grant, then `aiClientBlock` (ACA-2895: the registered client and its
 *                        origins, `policy/client-identity-rule.ts`); every tools/call: `takeAiLimit`
 *                        for the grant
 *                        (a connector grant, an OAuth grant or the person's own session), the academy
 *                        and the client
 *   consent-channels.ts  every message to or from a person on a chat channel: the gate (platform,
 *                        academy, channel, link), then `takeAiLimit` for the link and the academy
 *                        (a reply to a message already counted passes `reply: true`)
 *
 * Every read that fails refuses: the switches read as off, the block list as blocked, the counters
 * as unavailable. The academy's lower policy numbers (`ai.limits.*`) that can't be read leave the
 * platform's defaults, which are the most any academy gets.
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** What a failed `ai.availability` read counts as: the platform's off (fails closed). */
const AVAILABILITY_UNREAD: { on: false; reason: "platform_off"; message: null } = {
  on: false,
  reason: "platform_off",
  message: null,
};

/** The cache behind the counters: minute counters live 3 minutes, day counters 25 hours. */
const liveStore: AiLimitStore = {
  increment: (key, window) =>
    window === "minute" ? aiLimitMinute.increment(key, 1) : aiLimitDay.increment(key, 1),
  decrement: async (key, window) => {
    await (window === "minute" ? aiLimitMinute.decrement(key, 1) : aiLimitDay.decrement(key, 1));
  },
};

/**
 * The reads, behind one object so an Encore test can stand in for one (`vi.spyOn(limitsDeps,
 * "now")` pins the clock); production code never replaces them.
 */
export const limitsDeps = {
  /** platform/ai: the platform kill switch and the academy's switch. */
  availability: (a: AuthData) => ai.availability({ authData: a }),
  /** The academy's switch for one chat channel. */
  channelOn: async (a: AuthData, channel: AssistantChannel): Promise<boolean> =>
    (await config.capabilityFlag({ key: CHANNEL_FLAG[channel] }, { authData: a })).on,
  /** The academy's lower numbers per grant or link (its AI policy), or none. */
  academyOverride: async (a: Caller) => {
    try {
      const { entries } = await settings.tenantValuesInternal({
        tenantId: a.tenantID,
        prefix: AI_LIMIT_SETTING_PREFIX,
      });
      return academyLimitOverride(entries);
    } catch {
      return {};
    }
  },
  /**
   * The operator's block rows that could cover this client (global table): a row for its id, or
   * (ACA-2895) a row holding one of its registration's origins. The pure rule decides.
   */
  blocksFor: async (client: AiClientIdentity): Promise<AiClientBlockEntry[]> =>
    withGlobal(await getOrm(), async (em) => {
      const rows = await em.find(
        AssistantAiClientBlockRow,
        client.origins.length > 0
          ? {
              $or: [{ clientId: client.clientId }, { origins: { $overlap: [...client.origins] } }],
            }
          : { clientId: client.clientId },
      );
      return rows.map((r) => ({ clientId: r.clientId, origins: cleanClientOrigins(r.origins) }));
    }),
  /** One audit line in the caller's academy (`recordAudit`). */
  audit: (a: AuthData & { tenantID: string }, input: AuditInput): Promise<void> =>
    recordAudit(a, a.tenantID, input),
  store: liveStore,
  now: (): number => Date.now(),
};

/** A counter id: hashed, so no grant, link or client id (an https address) sits in a cache key. */
const counterId = (...parts: string[]): string =>
  createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 40);

export type { AiClientRefusal };

/**
 * Whether calls from this client are blocked by an operator (level 5), and how: its registered id,
 * one of its registration's origins (a new registration from the same place, ACA-2895), an id no
 * list could hold, or a list that can't be read (fails closed). No client in play is never blocked.
 */
export async function aiClientBlock(client: AiClientRef): Promise<AiClientRefusal | null> {
  if (client === null) return null;
  // A credential whose client id the list could never hold is refused, not let through.
  if (client === "invalid") return "invalid";
  try {
    return aiClientBlockMatch(client, await limitsDeps.blocksFor(client));
  } catch (e) {
    logError("assistant: the AI client block list could not be read, call refused", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return "unreadable";
  }
}

/**
 * Whether calls from a named client id are blocked (level 5, exact id only). Kept for callers that
 * hold only an id (`aiKillRefusal`); the MCP paths call {@link aiClientBlock} with the client the
 * credential resolved to.
 */
export async function aiClientBlocked(clientId: string | null | undefined): Promise<boolean> {
  if (clientId === null || clientId === undefined) return false;
  return (await aiClientBlock(namedAiClient(clientId))) !== null;
}

/**
 * ACA-2895: a blocked app tried again (a new registration from a blocked origin, or its old id):
 * one audit line in the caller's academy (the tenant from AuthData, never a request), with ids and
 * counts only: the grant or client id, how the block matched, where, and how many origins the
 * client has. A failure is logged, never thrown (the refusal stands either way).
 */
export async function recordAiClientRefused(
  a: AuthData & { tenantID: string },
  input: Parameters<typeof aiClientRefusedAudit>[1],
  audit: (
    a: AuthData & { tenantID: string },
    input: AuditInput,
  ) => Promise<void> = limitsDeps.audit,
): Promise<void> {
  try {
    await audit(a, aiClientRefusedAudit(a.grantedPaths[0]?.split(".")[0] ?? "academy", input));
  } catch (e) {
    logError("assistant: a refused blocked app is not in the audit log", {
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

/**
 * The five kill switches for one request, top to bottom (`aiKillVerdict`): the platform and the
 * academy (`ai.availability`), the channel's switch when the request came on a chat channel, the
 * grant or link's liveness when one is in play, the client's block. Each read that fails is off.
 */
export async function aiKillRefusal(
  a: AuthData,
  input: {
    channel?: AssistantChannel | null;
    grantLive?: boolean | null;
    clientId?: string | null;
  } = {},
): Promise<AiKillVerdict> {
  const [availability, channelOn, clientBlocked] = await Promise.all([
    limitsDeps.availability(a).catch(() => AVAILABILITY_UNREAD),
    input.channel
      ? limitsDeps.channelOn(a, input.channel).catch(() => false)
      : Promise.resolve(null),
    aiClientBlocked(input.clientId),
  ]);
  const level = availabilityLevel(availability);
  return aiKillVerdict({
    platformOn: level !== "platform",
    academyOn: level !== "academy",
    channelOn,
    grantLive: input.grantLive ?? null,
    clientBlocked,
  });
}

/**
 * Count one call for the caller's academy: the grant or link (the academy's policy numbers, at most
 * 60 a minute and 2,000 a day), the academy (600 / 20,000) and the client when one is in play
 * (3,000 / 100,000: across academies for a registered client, inside this academy for a named one,
 * ACA-2895). Refused when any allowance is spent, or when the counters can't be read; a refused
 * call is not counted.
 */
export async function takeAiLimit(
  a: Caller,
  input: { subject: AiCallSubject; client?: AiClientRef },
): Promise<AiLimitVerdict> {
  const override = await limitsDeps.academyOverride(a);
  const calls: AiLimitCall[] = [
    {
      subject: input.subject.kind,
      id: counterId(a.tenantID, input.subject.kind, input.subject.id),
      limits: limitsFor(input.subject.kind, override),
    },
    { subject: "academy", id: counterId(a.tenantID), limits: limitsFor("academy", null) },
  ];
  const client = input.client;
  if (client && client !== "invalid")
    calls.push({
      subject: "client",
      id: counterId(...aiClientCounterParts(client, a.tenantID)),
      limits: limitsFor("client", null),
    });
  const verdict = await takeAiCall(limitsDeps.store, calls, limitsDeps.now());
  if (!verdict.ok && verdict.reason === "unavailable")
    logError("assistant: the AI call counters could not be read, call refused", {
      subject: input.subject.kind,
    });
  return verdict;
}
