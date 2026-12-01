import { settings } from "~encore/clients";

import type { AiProvider } from "../services/config.service";

/*
 * The academy's own AI key (AI-D11, ACA-1390; owner decision 19 Nov: "the academy can bring
 * your own key", stored like the SMS credentials). The pure part and the per-call read; the
 * admin endpoints are academy-key.ts.
 *
 * - Sealed like the SMS credentials: a settings `secret` key per provider (`ai.academyKey.<p>`,
 *   settings-definitions.ts), AES-256-GCM under the academy data key, readable in plaintext by
 *   this module only (`settings.readSecret` with `caller: "ai"`), never returned, logged, audited
 *   or put in an event. The console shows "set on <date> by <name>".
 * - Billed by its provider: a call that runs on it spends no Academorix credit (no hold, no plan
 *   allowance, no top-up, no academy or member cap: those count Academorix credits), its
 *   `ai_usage` row says `source = 'academy_key'` with `credits = 0` and `cost_micros = 0`, and it
 *   never counts toward the platform's spend (the platform cap sums the platform's own keys).
 * - Guards unchanged: the platform kill switch, the academy's switch and accepted notice, the
 *   capability switches, consent, minors and special-category rules, PII redaction, the provider
 *   policy (which provider, model, Region and inference location), the per-member and
 *   per-academy rate limits and the audit all apply exactly as on the platform's keys. The key
 *   only replaces WHOSE account the provider bills.
 * - No fallback: a call on the academy's key that fails is never retried on the platform's keys
 *   (that would bill Academorix for the academy's call), and a failure on it never marks the
 *   platform's model as failing.
 *
 * The Claude API only for now: Amazon Bedrock runs on the platform's account in one Region
 * (bedrock-policy.ts), and an academy's own AWS account is not offered.
 */

// A literal union (not `typeof …[number]`): it is part of the API's wire types.
export type AcademyKeyProvider = "anthropic";
export const ACADEMY_KEY_PROVIDERS: readonly AcademyKeyProvider[] = ["anthropic"];

export const isAcademyKeyProvider = (v: unknown): v is AcademyKeyProvider =>
  ACADEMY_KEY_PROVIDERS.some((p) => p === v);

/** The Setting Key holding the academy's key for `provider`. */
export const academyKeySetting = (provider: AcademyKeyProvider) =>
  `ai.academyKey.${provider}` as const;

/** The usage row's `source` for a call billed by the academy's own provider account. */
export const ACADEMY_KEY_SOURCE = "academy_key";

/**
 * Why a pasted key can't be one (null = it looks like one). Checked before it is stored; the
 * provider's answer (academy-key.ts "Test") is what proves it works. Never echoes the value.
 */
export function academyKeyShapeError(provider: AcademyKeyProvider, key: unknown): string | null {
  if (typeof key !== "string" || !key.trim()) return "Paste your API key";
  const k = key.trim();
  if (k.length < 20 || k.length > 400 || /\s/.test(k))
    return "That doesn't look like an API key: paste it again";
  if (provider === "anthropic" && !k.startsWith("sk-ant-"))
    return "A Claude API key starts with sk-ant-";
  return null;
}

/*
 * The key for one call travels next to the admitted call, never inside it: the admitted object
 * is spread, logged by nothing today and passed around, so the plaintext is kept here, keyed by
 * the caller's AuthData object of this request (dropped with it), and read back only where the
 * engine is built.
 */
const callKeys = new WeakMap<object, { provider: AiProvider; key: string }>();

/** The academy's keys for the caller's academy (inside its request); a settings failure = none. */
export async function academyKeysOf(): Promise<Partial<Record<AiProvider, string>>> {
  const out: Partial<Record<AiProvider, string>> = {};
  for (const p of ACADEMY_KEY_PROVIDERS) {
    try {
      const { value } = await settings.readSecret({ caller: "ai", key: academyKeySetting(p) });
      if (value && value.trim()) out[p] = value.trim();
    } catch {
      // Unreadable = not set: the call runs on the platform's keys, under the credit gate.
    }
  }
  return out;
}

/** Remember the academy's key for this request's call on `provider`. */
export function holdCallKey(a: object, provider: AiProvider, key: string): void {
  callKeys.set(a, { provider, key });
}

/**
 * The academy's key for an admitted call, or undefined (the platform's key). A call admitted on
 * the academy's key never silently runs on the platform's: a lost key fails the call.
 */
export function callKeyOf(x: {
  a: object;
  provider: AiProvider;
  keySource?: "platform" | "academy";
}): string | undefined {
  if (x.keySource !== "academy") return undefined;
  const k = callKeys.get(x.a);
  if (!k || k.provider !== x.provider)
    throw new Error("the academy's AI key is not held for this call");
  return k.key;
}
