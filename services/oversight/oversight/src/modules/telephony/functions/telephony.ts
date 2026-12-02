import { createHash, timingSafeEqual } from "node:crypto";

/*
 * The call desk's telephony port (row 21.12b, ACA-890). Built to the CTO decision of 26 Nov:
 *
 *   - the vendor is Unifonic, with Twilio as the second adapter, both behind this one neutral port: the
 *     call desk's state machine (spec section 10.1: ringing -> open -> wrapping -> ended, or missed) never
 *     sees a vendor's words, only `ProviderCallEvent`s and `CallInstruction`s;
 *   - the owner opens the vendor account only when real calls go live: until a vendor's webhook
 *     credential is set, that vendor is not chosen; with none set the desk's provider is `down` (it
 *     delivers nothing new and `answerCall` refuses `provider_down`), never a silent fake in a cloud
 *     environment. The fake adapter (telephony-fake.ts) serves local runs and tests only.
 *
 * What a vendor hands us is a caller's number and an opaque call id. The number is masked here, at the
 * edge (`maskCallerNumber`, the spec's `+971 50 ••• 0047`), and the number as received is never stored,
 * logged or returned; the desk keeps the mask and a keyed hash for repeat-caller counts only.
 *
 * Pure: the neutral types, the vendor choice, the provider status, the caller mask. The adapters are
 * telephony-unifonic.ts, telephony-twilio.ts and telephony-fake.ts.
 */

/** The vendors, in the order the CTO decision sets: Unifonic first, Twilio second. `fake` is local only. */
export type TelephonyVendor = "unifonic" | "twilio" | "fake";
export const REAL_TELEPHONY_VENDORS: readonly Exclude<TelephonyVendor, "fake">[] = [
  "unifonic",
  "twilio",
];

/** A call as a vendor reports it, in neutral words. The desk maps these onto its own states. */
export type ProviderCallState = "ringing" | "answered" | "completed" | "missed" | "failed";
export const PROVIDER_CALL_STATES: readonly ProviderCallState[] = [
  "ringing",
  "answered",
  "completed",
  "missed",
  "failed",
];

/** The desk state a vendor event moves a call to (spec 10.1); `completed` starts the wrap-up. */
export const DESK_STATE_OF: Readonly<
  Record<ProviderCallState, "ringing" | "open" | "wrapping" | "missed">
> = {
  ringing: "ringing",
  answered: "open",
  completed: "wrapping",
  missed: "missed",
  failed: "missed",
};

export interface ProviderCallEvent {
  vendor: TelephonyVendor;
  /** The vendor's own call id: code-like, at most 128 characters; never shown to an official. */
  providerCallId: string;
  state: ProviderCallState;
  /** The caller's number masked at the edge, or null when the caller withheld it. */
  callerMasked: string | null;
  /** When the vendor says it happened (ms since the epoch); the receive time when it says nothing usable. */
  at: number;
}

/** One webhook as the wire layer hands it over: the exact public URL, lower-cased headers, the raw body. */
export interface WebhookInput {
  url: string;
  headers: Readonly<Record<string, string | undefined>>;
  rawBody: string;
  /** The receive time, ms since the epoch. */
  now: number;
}

export type WebhookOutcome =
  | { ok: true; events: ProviderCallEvent[] }
  | { ok: false; reason: "unauthenticated" | "malformed" };

/** What the desk tells the vendor to do with a call. */
export type CallInstruction =
  /** Keep the caller waiting; ask again after `holdSeconds` at `redirectUrl` (this service's own webhook). */
  | { kind: "queue"; holdSeconds: number; redirectUrl: string }
  /** Put the caller through to the agent's softphone (`agentRef`: the desk's own code-like id, never a name). */
  | { kind: "connect"; agentRef: string }
  | { kind: "hangup" };

/** The reply to the vendor's webhook. */
export interface InstructionReply {
  contentType: string;
  body: string;
}

/** The credential each real vendor needs to have its webhooks believed; unset means the vendor is off. */
export interface TelephonyCredentials {
  /** Unifonic: the random value set on the Flow Studio HTTP widget (Bearer or HMAC-SHA256 key). */
  unifonicWebhookSecret?: string | null;
  /** Twilio: the account's auth token (the `X-Twilio-Signature` key). */
  twilioAuthToken?: string | null;
}

export interface TelephonyAdapter {
  vendor: TelephonyVendor;
  /** Believe and read one webhook, or refuse it. Never throws on input. */
  parseWebhook(input: WebhookInput, credentials: TelephonyCredentials): WebhookOutcome;
  /**
   * The reply that carries `instruction` back to the vendor. An instruction that fails
   * `instructionProblem` is a bug of the desk, not of the caller: it throws rather than hang up.
   */
  reply(instruction: CallInstruction): InstructionReply;
}

/** A vendor call id: letters, digits, `-`, `_`, `.`, `:`; 1 to 128 characters. */
export const PROVIDER_CALL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
/** An agent reference the desk hands a vendor: code-like, no space, no markup. */
export const AGENT_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** The longest hold before the desk is asked again. */
export const MAX_HOLD_SECONDS = 30;

/**
 * The vendor the desk uses: the first of `REAL_TELEPHONY_VENDORS` whose credential is set, else `fake`
 * where fakes are allowed (local runs and tests), else none (the provider is `down`).
 */
export function pickTelephonyVendor(input: {
  credentials: TelephonyCredentials;
  allowFake: boolean;
}): TelephonyVendor | null {
  for (const v of REAL_TELEPHONY_VENDORS) if (credentialOf(v, input.credentials)) return v;
  return input.allowFake ? "fake" : null;
}

export function credentialOf(vendor: TelephonyVendor, c: TelephonyCredentials): string | null {
  const v =
    vendor === "unifonic"
      ? c.unifonicWebhookSecret
      : vendor === "twilio"
        ? c.twilioAuthToken
        : null;
  return typeof v === "string" && v.length > 0 ? v : null;
}

/** A webhook failure the vendor reported or we refused counts against the provider's status. */
export const DEGRADED_FAILURES = 3;
/** Failures and silence are judged over this window. */
export const STATUS_WINDOW_MS = 5 * 60_000;

export type ProviderStatus = "up" | "degraded" | "down";

/**
 * The desk's `provider.status`: `down` with no vendor; `degraded` after `DEGRADED_FAILURES` refused or
 * failed webhooks inside the window; otherwise `up` (a quiet line is not a broken one).
 */
export function providerStatusOf(input: {
  vendor: TelephonyVendor | null;
  failureTimes: readonly number[];
  now: number;
}): ProviderStatus {
  if (!input.vendor) return "down";
  const recent = input.failureTimes.filter(
    (t) => t <= input.now && input.now - t < STATUS_WINDOW_MS,
  );
  return recent.length >= DEGRADED_FAILURES ? "degraded" : "up";
}

/** E.164: a plus and 8 to 15 digits, the first not zero. */
export const E164 = /^\+[1-9]\d{7,14}$/;

/** Country codes the mask knows, longest first wins. Others keep their first digit as the code. */
const COUNTRY_CODES = [
  "971", // United Arab Emirates
  "966", // Saudi Arabia
  "974", // Qatar
  "973", // Bahrain
  "968", // Oman
  "965", // Kuwait
  "962", // Jordan
  "961", // Lebanon
  "20", // Egypt
  "44", // United Kingdom
  "7", // Russia, Kazakhstan
  "1", // North America
] as const;

/**
 * The caller's number as an official may see it: the country code, the first two digits after it, three
 * dots and the last four (`+971 50 ••• 0047`). Null for a withheld or unreadable number, never the number.
 */
export function maskCallerNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const n = raw.replace(/[\s().-]/g, "");
  if (!E164.test(n)) return null;
  const digits = n.slice(1);
  const cc =
    COUNTRY_CODES.filter((c) => digits.startsWith(c)).sort((a, b) => b.length - a.length)[0] ??
    digits.slice(0, 1);
  const national = digits.slice(cc.length);
  if (national.length < 7) return null;
  return `+${cc} ${national.slice(0, 2)} ••• ${national.slice(-4)}`;
}

/** Constant-time comparison of two strings (false when the lengths differ). */
export function sameSecret(a: string, b: string): boolean {
  const x = createHash("sha256").update(a, "utf8").digest();
  const y = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(x, y) && a.length === b.length;
}

/** A vendor timestamp as ms, or `fallback` when it is missing, unreadable or more than a day off. */
export function eventTime(value: unknown, fallback: number): number {
  let t = Number.NaN;
  if (typeof value === "number" && Number.isFinite(value)) t = value < 1e12 ? value * 1000 : value;
  else if (typeof value === "string" && value.length > 0 && value.length <= 64) {
    t = /^\d{9,13}$/.test(value)
      ? Number(value) < 1e12
        ? Number(value) * 1000
        : Number(value)
      : Date.parse(value);
  }
  if (!Number.isFinite(t) || Math.abs(t - fallback) > 24 * 60 * 60_000) return fallback;
  return t;
}

/** The instruction made safe: a hold between 1 and `MAX_HOLD_SECONDS`, an https redirect, a code-like agent. */
export function instructionProblem(i: CallInstruction): string | null {
  if (i.kind === "queue") {
    if (!Number.isInteger(i.holdSeconds) || i.holdSeconds < 1 || i.holdSeconds > MAX_HOLD_SECONDS)
      return "holdSeconds";
    try {
      if (new URL(i.redirectUrl).protocol !== "https:") return "redirectUrl";
    } catch {
      return "redirectUrl";
    }
  }
  if (i.kind === "connect" && !AGENT_REF.test(i.agentRef)) return "agentRef";
  return null;
}
