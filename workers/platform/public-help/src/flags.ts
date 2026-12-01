/**
 * The flags gate (ADR 0083 R2, section 6 step 1, A5). The Worker reads its flags from a Workers KV
 * mirror that the config service writes on every change (an operator may set it by hand in an
 * emergency), never from GCP at request time.
 *
 * A signed-out answer runs only when `ai.publicHelp` AND `ai.publicHelp.turnstile` are both on, and
 * `ai.widget.publicSearch` picks this path over the Encore fallback. Anything missing, malformed or
 * unreadable is off: the gate fails closed.
 */

import type { KvReadBinding } from "./env.ts";

/** The KV key of the flag mirror. */
export const FLAG_MIRROR_KEY = "public-help/flags";

/** The flag keys the mirror carries (the config service's keys, unchanged). */
export const FLAG_KEYS = {
  publicHelp: "ai.publicHelp",
  turnstile: "ai.publicHelp.turnstile",
  publicSearch: "ai.widget.publicSearch",
  dailyCapCredits: "ai.publicHelp.dailyCapCredits",
  monthlyCapCredits: "ai.publicHelp.monthlyCapCredits",
} as const;

/** The flags as the Worker uses them. */
export interface PublicHelpFlags {
  publicHelp: boolean;
  turnstile: boolean;
  publicSearch: boolean;
  /** Credits a day for all visitors; 0 means no model call. */
  dailyCapCredits: number;
  /** Credits a month for all visitors; 0 means no model call. */
  monthlyCapCredits: number;
}

/** Everything off: what any doubt reads as. */
export const FLAGS_OFF: PublicHelpFlags = {
  publicHelp: false,
  turnstile: false,
  publicSearch: false,
  dailyCapCredits: 0,
  monthlyCapCredits: 0,
};

const on = (v: unknown): boolean => v === true;
const credits = (v: unknown): number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 10_000_000 ? v : 0;

/** The mirror's JSON value as flags; null, bad JSON or a non-object reads as all off. */
export function parseFlagMirror(raw: string | null | undefined): PublicHelpFlags {
  if (typeof raw !== "string" || raw.length > 4096) return FLAGS_OFF;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return FLAGS_OFF;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return FLAGS_OFF;
  const m = value as Record<string, unknown>;
  return {
    publicHelp: on(m[FLAG_KEYS.publicHelp]),
    turnstile: on(m[FLAG_KEYS.turnstile]),
    publicSearch: on(m[FLAG_KEYS.publicSearch]),
    dailyCapCredits: credits(m[FLAG_KEYS.dailyCapCredits]),
    monthlyCapCredits: credits(m[FLAG_KEYS.monthlyCapCredits]),
  };
}

/** The flags from the mirror; a read error is all off. */
export async function readFlags(kv: KvReadBinding): Promise<PublicHelpFlags> {
  try {
    return parseFlagMirror(await kv.get(FLAG_MIRROR_KEY));
  } catch {
    return FLAGS_OFF;
  }
}

/**
 * Whether this Worker may answer a signed-out question at all (R2): both public-help flags on,
 * and this path chosen. Caps are checked later (section 6 step 4).
 */
export function publicAnswersOn(flags: PublicHelpFlags): boolean {
  return flags.publicHelp && flags.turnstile && flags.publicSearch;
}
