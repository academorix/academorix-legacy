import type { ErrorCode } from "@academorix/domain";

import {
  AI_RATE_DEFAULTS,
  effectiveRateLimits,
  rateVerdict,
  type RateLimits,
} from "../security/exfiltration-rules";
import { PAGE_ROWS } from "../security/tool-output";

/*
 * Rate limits, quotas and kill switches for every AI surface an outside party drives (ACA-2746,
 * threat EX and runbook R-4 / R-6 in apps/academorix/docs/src/internal/security/threat-model-ai-surface.md). Pure: no Encore
 * import, so plain Vitest runs it (`limits-rule.test.ts`, `limits-load.test.ts`). The I/O side,
 * which reads the switches and keeps the counters, is `limits.ts`.
 *
 * Kill switches, top to bottom (the first one off answers, with its fixed message, on the very
 * request it is read in: nothing here is cached):
 *
 *   1. platform   `ai.engine`, the operator's global off (read by platform/ai `ai.availability`)
 *   2. academy    the academy's own AI switch (`ai.availability`)
 *   3. channel    the academy's switch for one chat channel (`ai.channels.<channel>`)
 *   4. grant      the person's revoke of one grant or link (an outside assistant's consent, an
 *                 OAuth grant, a channel link)
 *   5. client     the operator's block list in Ops: one outside assistant app, in every academy
 *
 * Limits: a call is counted against every subject it belongs to, per UTC minute and per UTC day:
 *
 *   grant / link   60 a minute and 2,000 a day (the plan's policy defaults; the academy's policy
 *                  may only lower them, `effectiveRateLimits`)
 *   academy        600 a minute and 20,000 a day across every grant and link in the academy
 *   client         3,000 a minute and 100,000 a day for one outside assistant app across every
 *                  academy (the platform's quota per client)
 *
 * A call is admitted only when every counter has room; a refused call is taken back off every
 * counter it touched, so retries never eat next minute's allowance, and of two racing calls for
 * the last slot only one is admitted (each counter is one atomic increment). The counters failing
 * refuses the call (`unavailable`): an outside assistant never runs unmetered. Pages hold at most
 * `AI_PAGE_ROWS` (50) rows (`security/tool-output.ts` cuts every tool result to one page).
 */

/** At most this many rows per list in one tool result or page (plan §5). */
export const AI_PAGE_ROWS = PAGE_ROWS;

/** What a call is counted against. */
export type AiLimitSubject = "grant" | "link" | "academy" | "client";

/** Every subject, in the order a call is checked against them (the narrowest first). */
export const AI_LIMIT_SUBJECTS: readonly AiLimitSubject[] = ["grant", "link", "academy", "client"];

/** The platform's numbers per subject (an academy's policy may lower the grant and link ones). */
export const AI_LIMIT_DEFAULTS: Readonly<Record<AiLimitSubject, Readonly<RateLimits>>> =
  Object.freeze({
    grant: AI_RATE_DEFAULTS,
    link: AI_RATE_DEFAULTS,
    academy: Object.freeze({ perMinute: 600, perDay: 20_000 }),
    client: Object.freeze({ perMinute: 3_000, perDay: 100_000 }),
  });

/** The academy's policy numbers (tenant settings, owners / admins): lower only, per grant or link. */
export const AI_LIMIT_SETTING = {
  perMinute: "ai.limits.perMinute",
  perDay: "ai.limits.perDay",
} as const;

/**
 * The settings prefix the keys are read under (one read per request): the `ai.` module prefix,
 * because `tenantValuesInternal` refuses a longer one; {@link academyLimitOverride} picks its keys.
 */
export const AI_LIMIT_SETTING_PREFIX = "ai.";

/**
 * The validator of one policy number: a whole number from 1 up to the platform's default. A higher
 * number would loosen the plan's limit, so it is refused when it is saved (and ignored on read).
 */
export function aiLimitSettingError(kind: keyof RateLimits): (v: unknown) => string | null {
  const max = AI_RATE_DEFAULTS[kind];
  return (v) =>
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= max
      ? null
      : `Use a whole number from 1 to ${max}`;
}

/** The academy's override from its settings entries (anything unreadable is left out). */
export function academyLimitOverride(
  entries: readonly { key: string; value: unknown }[],
): Partial<RateLimits> {
  const out: Partial<RateLimits> = {};
  for (const kind of ["perMinute", "perDay"] as const) {
    const v = entries.find((e) => e.key === AI_LIMIT_SETTING[kind])?.value;
    if (typeof v === "number" && aiLimitSettingError(kind)(v) === null) out[kind] = v;
  }
  return out;
}

/** The limits one subject runs under: grant and link take the academy's lower numbers. */
export function limitsFor(
  subject: AiLimitSubject,
  override: Partial<RateLimits> | null | undefined,
): RateLimits {
  if (subject === "grant" || subject === "link") return effectiveRateLimits(override);
  return { ...AI_LIMIT_DEFAULTS[subject] };
}

// --- counting ----------------------------------------------------------------------------------

export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;

export type AiLimitWindow = "minute" | "day";

/** One counter: the subject, its id (already scoped and hashed by the caller) and the window. */
export interface AiLimitKey {
  bucket: string;
  key: string;
  window: string;
}

/** The atomic counters the limiter runs on (an Encore IntKeyspace in `limits.ts`; a map in tests). */
export interface AiLimitStore {
  /** Add one and answer the new count (atomic: two racing calls never see the same count). */
  increment(key: AiLimitKey, window: AiLimitWindow): Promise<number>;
  /** Take one back (a refused call). */
  decrement(key: AiLimitKey, window: AiLimitWindow): Promise<void>;
}

/** One subject a call counts against. */
export interface AiLimitCall {
  subject: AiLimitSubject;
  /** The subject's id, scoped by the caller (a grant id inside its academy, a client id globally). */
  id: string;
  limits: RateLimits;
}

/** The counter of one subject in one window at `now`. */
export function aiLimitKey(call: AiLimitCall, window: AiLimitWindow, now: number): AiLimitKey {
  const size = window === "minute" ? MINUTE_MS : DAY_MS;
  return {
    bucket: `${call.subject}-${window === "minute" ? "m" : "d"}`,
    key: call.id,
    window: String(Math.floor(now / size)),
  };
}

/** Seconds until the window `now` falls in ends (at least 1). */
export function secondsToWindowEnd(window: AiLimitWindow, now: number): number {
  const size = window === "minute" ? MINUTE_MS : DAY_MS;
  return Math.max(1, Math.ceil((size - (now % size)) / 1000));
}

export type AiLimitRefusal = "per_minute" | "per_day" | "unavailable";

export const AI_LIMIT_CODE: Readonly<Record<AiLimitRefusal, ErrorCode>> = {
  per_minute: "assistant_ai_limit_per_minute",
  per_day: "assistant_ai_limit_per_day",
  unavailable: "assistant_ai_limits_unavailable",
};

/** The fixed words of each refusal (clients key their own copy off the code). */
export const AI_LIMIT_MESSAGE: Readonly<Record<AiLimitRefusal, string>> = {
  per_minute: "Too many requests from this assistant. Try again in a minute.",
  per_day: "This assistant reached today's limit. It can be used again tomorrow.",
  unavailable: "Academorix AI can't take requests right now. Try again shortly.",
};

export type AiLimitVerdict =
  | { ok: true }
  | {
      ok: false;
      reason: AiLimitRefusal;
      /** The subject whose allowance ran out (null when the counters could not be read). */
      subject: AiLimitSubject | null;
      code: ErrorCode;
      message: string;
      /** Seconds before the next call could be admitted. */
      retryAfter: number;
    };

const refusal = (
  reason: AiLimitRefusal,
  subject: AiLimitSubject | null,
  retryAfter: number,
): AiLimitVerdict => ({
  ok: false,
  reason,
  subject,
  code: AI_LIMIT_CODE[reason],
  message: AI_LIMIT_MESSAGE[reason],
  retryAfter,
});

/**
 * Count one call against every subject and decide. The minute counter of a subject is taken
 * before its day counter, so a burst refused within its minute never counts toward the day (racing
 * calls over the minute are given back before they could make the day look spent); subjects in
 * `AI_LIMIT_SUBJECTS` order.
 * Over any limit: every counter this call touched is taken back and the call is refused. A
 * counter that can't be read refuses the call too (fails closed), after taking back what it can.
 */
export async function takeAiCall(
  store: AiLimitStore,
  calls: readonly AiLimitCall[],
  now: number,
): Promise<AiLimitVerdict> {
  const ordered = [...calls].sort(
    (x, y) => AI_LIMIT_SUBJECTS.indexOf(x.subject) - AI_LIMIT_SUBJECTS.indexOf(y.subject),
  );
  const taken: { key: AiLimitKey; window: AiLimitWindow }[] = [];
  const giveBack = async () => {
    for (const t of taken.reverse()) {
      try {
        await store.decrement(t.key, t.window);
      } catch {
        // Left counted: the limit is then a little stricter, never looser.
      }
    }
  };
  for (const call of ordered) {
    const used = { minute: 0, day: 0 };
    for (const window of ["minute", "day"] as const) {
      const key = aiLimitKey(call, window, now);
      let n: number;
      try {
        n = await store.increment(key, window);
      } catch {
        await giveBack();
        return refusal("unavailable", null, 1);
      }
      taken.push({ key, window });
      used[window] = n - 1;
      // `rateVerdict` asks whether one more call fits what was already used.
      const verdict = rateVerdict(
        window === "day" ? { minute: 0, day: used.day } : { minute: used.minute, day: 0 },
        call.limits,
      );
      if (!verdict.ok) {
        await giveBack();
        return refusal(verdict.reason, call.subject, secondsToWindowEnd(window, now));
      }
    }
  }
  return { ok: true };
}

/** What one call is counted against, besides the academy (always) and the client (when known). */
export interface AiCallSubject {
  kind: "grant" | "link";
  /**
   * The grant or link id with its kind in front: `c:` a connector grant, `o:` an OAuth grant, `s:`
   * the person's own session (an MCP client signed in as the person, no grant), `l:` a channel link.
   */
  id: string;
}

/**
 * The grant an MCP call counts against: the connector grant that asked, else the OAuth grant,
 * else the person's own session (each person has one allowance per academy without a grant).
 */
export function mcpLimitSubject(i: {
  connectorGrantId: string | null;
  oauthGrantId: string | null;
  userId: string;
}): AiCallSubject {
  if (i.connectorGrantId) return { kind: "grant", id: `c:${i.connectorGrantId}` };
  if (i.oauthGrantId) return { kind: "grant", id: `o:${i.oauthGrantId}` };
  return { kind: "grant", id: `s:${i.userId}` };
}

// --- kill switches -----------------------------------------------------------------------------

export type AiKillLevel = "platform" | "academy" | "channel" | "grant" | "client";

/** The five levels, top to bottom: the first one off answers. */
export const AI_KILL_LEVELS: readonly AiKillLevel[] = [
  "platform",
  "academy",
  "channel",
  "grant",
  "client",
];

export const AI_KILL_CODE: Readonly<Record<AiKillLevel, ErrorCode>> = {
  platform: "assistant_ai_platform_off",
  academy: "assistant_ai_academy_off",
  channel: "assistant_channel_off",
  grant: "assistant_ai_grant_revoked",
  client: "assistant_ai_client_blocked",
};

/**
 * The fixed words each switched-off level answers with. The first two are platform/ai's own
 * (`AI_PLATFORM_OFF`, `AI_OFF`), so an outside assistant and the in-app chat say the same thing.
 */
export const AI_KILL_MESSAGE: Readonly<Record<AiKillLevel, string>> = {
  platform: "Academorix AI is not available right now",
  academy: "Academorix AI is turned off for this academy",
  channel: "This academy hasn't switched the Assistant on for this chat channel",
  grant:
    "Connect this assistant in Academorix first (Settings → AI → Connected apps), or connect it again: the grant expired or was revoked.",
  client:
    "Academorix has blocked this assistant app. Use Academorix directly, or contact the academy for help.",
};

/** The switches as read on this request. */
export interface AiKillState {
  /** `ai.engine` (a failed read is off). */
  platformOn: boolean;
  /** The academy's AI switch (a failed read is off). */
  academyOn: boolean;
  /** The channel's switch; null when the request did not come on a chat channel. */
  channelOn: boolean | null;
  /** The grant or link is live (not revoked, not expired); null when none is in play. */
  grantLive: boolean | null;
  /** The client is on the operator's block list (a failed read is blocked). */
  clientBlocked: boolean;
}

export type AiKillVerdict =
  | { ok: true }
  | { ok: false; level: AiKillLevel; code: ErrorCode; message: string };

/** The level that answers for these switches (the first one off), or ok. */
export function aiKillVerdict(s: AiKillState): AiKillVerdict {
  const off: Record<AiKillLevel, boolean> = {
    platform: !s.platformOn,
    academy: !s.academyOn,
    channel: s.channelOn === false,
    grant: s.grantLive === false,
    client: s.clientBlocked,
  };
  const level = AI_KILL_LEVELS.find((l) => off[l]);
  return level
    ? { ok: false, level, code: AI_KILL_CODE[level], message: AI_KILL_MESSAGE[level] }
    : { ok: true };
}

/** platform/ai's answer to `ai.availability` as a kill level (null = both switches on). */
export function availabilityLevel(r: {
  on: boolean;
  reason: "platform_off" | "academy_off" | null;
}): Extract<AiKillLevel, "platform" | "academy"> | null {
  if (r.on) return null;
  // Off without a reason we know counts as the platform's off (the stricter words never matter:
  // nothing runs either way).
  return r.reason === "academy_off" ? "academy" : "platform";
}

// --- the operator's client block list ----------------------------------------------------------

/** A client id the block list accepts: 2–512 visible characters (a connector id or an OAuth id). */
const CLIENT_ID = /^[^\s\p{Cc}]{2,512}$/u;

/**
 * The form a client id is blocked and matched in: trimmed and lower-cased (a connector's id is
 * already lower case; an OAuth client id that is an https address is matched whatever its letter
 * case, so a block can only be wider, never narrower). Null when it is not a client id.
 */
export function normaliseAiClientId(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  return CLIENT_ID.test(v) ? v : null;
}

/** Whether a call from `clientId` is blocked by a list of normalised ids. */
export function clientOnBlockList(
  clientId: string | null | undefined,
  blocked: ReadonlySet<string>,
): boolean {
  const id = normaliseAiClientId(clientId);
  return id !== null && blocked.has(id);
}
