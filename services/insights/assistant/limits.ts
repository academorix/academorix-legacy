import { createHash } from "node:crypto";

import { withGlobal } from "@academorix/db";
import { error as logError } from "encore.dev/log";
import { ai, config, settings } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { aiLimitDay, aiLimitMinute } from "./cache";
import { CHANNEL_FLAG } from "./consent-channels-rule";
import { AssistantAiClientBlockRow } from "./entities";
import { getOrm } from "./orm";
import {
  AI_LIMIT_SETTING_PREFIX,
  academyLimitOverride,
  aiKillVerdict,
  availabilityLevel,
  limitsFor,
  normaliseAiClientId,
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
 *                        grant, then `aiClientBlocked`; every tools/call: `takeAiLimit` for the grant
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
  /** Whether one normalised client id is on the operator's block list (global table). */
  clientBlocked: async (clientId: string): Promise<boolean> =>
    withGlobal(
      await getOrm(),
      async (em) => (await em.count(AssistantAiClientBlockRow, { clientId })) > 0,
    ),
  store: liveStore,
  now: (): number => Date.now(),
};

/** A counter id: hashed, so no grant, link or client id (an https address) sits in a cache key. */
const counterId = (...parts: string[]): string =>
  createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 40);

/**
 * Whether calls from this client are blocked by an operator (level 5). No client in play is never
 * blocked; a block list that can't be read blocks (fails closed).
 */
export async function aiClientBlocked(clientId: string | null | undefined): Promise<boolean> {
  if (clientId === null || clientId === undefined) return false;
  const id = normaliseAiClientId(clientId);
  // A credential whose client id the list could never hold is refused, not let through.
  if (id === null) return true;
  try {
    return await limitsDeps.clientBlocked(id);
  } catch (e) {
    logError("assistant: the AI client block list could not be read, call refused", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return true;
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
 * (3,000 / 100,000 across academies). Refused when any allowance is spent, or when the counters
 * can't be read; a refused call is not counted.
 */
export async function takeAiLimit(
  a: Caller,
  input: { subject: AiCallSubject; clientId?: string | null },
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
  const client = normaliseAiClientId(input.clientId);
  if (client !== null)
    calls.push({
      subject: "client",
      id: counterId("client", client),
      limits: limitsFor("client", null),
    });
  const verdict = await takeAiCall(limitsDeps.store, calls, limitsDeps.now());
  if (!verdict.ok && verdict.reason === "unavailable")
    logError("assistant: the AI call counters could not be read, call refused", {
      subject: input.subject.kind,
    });
  return verdict;
}
