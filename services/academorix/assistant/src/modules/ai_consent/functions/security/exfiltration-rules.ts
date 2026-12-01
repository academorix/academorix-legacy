import { splitByConsent } from "../ai-consent-rule.function";

/*
 * Threat EX (exfiltration), apps/academorix/docs/src/internal/security/threat-model-ai-surface.md: assume every tool result
 * leaves, because an outside assistant may hold web and email tools of its own. Pure policy the
 * limits (ACA-2746), the MCP server and the channel adapters enforce:
 *
 * - rate limits per grant or channel link: 60 calls a minute and 2,000 a day (policy defaults an
 *   academy may only lower); a page holds at most 50 rows (tool-output.ts PAGE_ROWS);
 * - no exports (safety-lines.ts refuses every export row as a tool);
 * - children minimised: a child with no AI "yes" is only counted; a child with one is named by
 *   first name only, never with a date of birth or a contact detail.
 */

export interface RateLimits {
  perMinute: number;
  perDay: number;
}

/** Policy defaults per grant or channel link (plan §5; ACA-2746 stores per-academy overrides). */
export const AI_RATE_DEFAULTS: Readonly<RateLimits> = Object.freeze({
  perMinute: 60,
  perDay: 2000,
});

/**
 * An academy's limits: its own numbers only where they are lower than the defaults. A higher,
 * zero, negative or non-integer number keeps the default (a policy can tighten, never loosen).
 */
export function effectiveRateLimits(override: Partial<RateLimits> | null | undefined): RateLimits {
  const pick = (v: number | undefined, d: number) =>
    typeof v === "number" && Number.isInteger(v) && v > 0 && v < d ? v : d;
  return {
    perMinute: pick(override?.perMinute, AI_RATE_DEFAULTS.perMinute),
    perDay: pick(override?.perDay, AI_RATE_DEFAULTS.perDay),
  };
}

export type RateVerdict = { ok: true } | { ok: false; reason: "per_minute" | "per_day" };

/**
 * Whether one more call may run, given the calls already counted for this grant or link in the
 * current minute and day. The day limit is checked first (it outlasts the minute).
 */
export function rateVerdict(
  used: { minute: number; day: number },
  limits: RateLimits = AI_RATE_DEFAULTS,
): RateVerdict {
  if (used.day >= limits.perDay) return { ok: false, reason: "per_day" };
  if (used.minute >= limits.perMinute) return { ok: false, reason: "per_minute" };
  return { ok: true };
}

/** The first given name only: "Maya Al Noor" → "Maya". */
export function firstNameOnly(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** What a channel or an outside assistant may know about one child. */
export interface MinimisedChild {
  handle: string;
  firstName: string;
}

/**
 * Children as a channel message or an outside assistant may carry them: AI-consented children by
 * handle and first name only (every other field dropped: surname, date of birth, phone, email,
 * address, guardian contacts), the rest counted.
 */
export function minimiseChildren<T>(
  children: readonly T[],
  view: { id: (c: T) => string; name: (c: T) => string; handle: (c: T) => string },
  aiAllowed: ReadonlySet<string>,
): { children: MinimisedChild[]; childrenWithoutAiConsent?: number } {
  const split = splitByConsent(children, view.id, aiAllowed);
  const kept = split.kept.map((c) => ({
    handle: view.handle(c),
    firstName: firstNameOnly(view.name(c)),
  }));
  return split.withheld
    ? { children: kept, childrenWithoutAiConsent: split.withheld }
    : { children: kept };
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
/** Seven or more digits, allowing spaces, dots, dashes and brackets between them (a phone number). */
const PHONE = /(?:\+|00)?\d(?:[\s().-]?\d){6,}/;

/**
 * Contact details in text bound for a channel message: an email address or a phone number. The
 * adapters refuse to send such text (names are minimised; contact details never travel).
 */
export function contactDetailsIn(text: string): ("email" | "phone")[] {
  const out: ("email" | "phone")[] = [];
  if (EMAIL.test(text)) out.push("email");
  if (PHONE.test(text)) out.push("phone");
  return out;
}
