import { routeOf, routeRefusal } from "./bedrock-route-gate.function";
import type { InferenceGeo } from "./inference-geo.function";
import {
  athleteDataMayUseAnthropic,
  carriesAthleteData,
  providerOf,
  type AiDataClass,
  type AiProviderId,
} from "../../provider/functions/provider-policy.function";

/*
 * The engine's provider fallback (AI-D9, ACA-1388), as two pure decisions tested on their own:
 * whether a failed call may be tried again on the other provider (`fallbackTrigger`), and which
 * provider that is for this academy (`fallbackProvider`). api.ts runs the fallback itself: once,
 * on the same redacted request, through the same provider checks as the first pick (feature needs,
 * the Bedrock model and Region allow-list, the price, the secret, the provider's remembered
 * status), metered and audited like any call, inside the credit the call already holds.
 *
 * Only a provider-side failure that says nothing about the request moves a call:
 *   timeout       the provider never answered in time (a `TimeoutError`, an undici timeout code)
 *   overload      the provider is overloaded (HTTP 529, the `overloaded_error` type)
 *   server_error  any other 5xx from the provider
 * Never a refusal (the model answered: no), a rate limit (429: ours, not an outage), a rejected
 * key, no credit, a model the account can't use, a malformed request (4xx), a network error
 * that is not a timeout, or a call the caller stopped. A fallback's own failure is final.
 *
 * The Bedrock MODEL fallback (ACA-2616, owner's final call 28 Nov 2026) is a second, narrower
 * move tried first: a Bedrock call moves to its tier's fallback model (bedrock-offers.ts
 * `MODEL_TIER_FALLBACK`) on the same three triggers AND on a throttle (429), because on Bedrock a
 * 429 is that model's own quota, not ours as a whole (`modelFallbackTrigger`). It stays on Bedrock,
 * in the same Region and tier, so the academy's provider choice and the place its data goes never
 * change. Only when no model fallback can run does the provider fallback above get its turn, and
 * never on a 429. Either way a call takes at most one fallback.
 *
 * The provider fallback passes what a first call passes (ACA-2616 r3, Idris's rulings 28 Nov):
 * the operator's `ai.fallback.crossProvider` switch must be on (default on; off, a call never moves
 * between Amazon Bedrock and the Claude API), the place the other provider would run in must be
 * named by the legal text in force (the AI route gate, bedrock-route-gate.ts), and the academy's AI
 * consent must hold (its switch on and the current AI notice accepted), read again for the move.
 *
 * Athlete data never falls back to the Claude API (ACA-2892, CTO 30 Nov 2026): Anthropic declined
 * zero data retention, so a call that carries athlete data (provider-policy.ts `dataClassOf`; an
 * unknown class counts) moves to the Claude API only for an academy that chose the Claude API
 * itself. A call without athlete data keeps the fallback as above.
 *
 * ACA-2554 (owner decision, 2 Dec 2026): the Claude API is the platform default and Amazon Bedrock
 * its mapped fallback route (a Claude API call that failed on Anthropic's side runs once more on
 * Bedrock, on the capability's Bedrock tier).
 *
 * ACA-2554 gate (CTO ruling, 2 Dec 2026, FIG-88): `ai.provider.anthropicAthleteData` is the master.
 * While it is off, a call with athlete data never moves to the Claude API, whatever the academy
 * chose: it fails closed (its Bedrock model fallback, or the failure stands). There is no retry
 * and no fallback to the Claude API. While it is on, only an academy that chose the Claude API
 * itself may have an athlete-data call move there (`athleteDataMayUseAnthropic`).
 */

export type FallbackTrigger = "timeout" | "overload" | "server_error" | "throttle";

/** Node's timeout codes (undici's connect / headers / body timeouts, a socket timeout). */
const TIMEOUT_CODES = new Set([
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/** How deep the error chain is read (an AI SDK RetryError → its last APICallError → its cause). */
const MAX_DEPTH = 4;

type Raised = {
  name?: unknown;
  code?: unknown;
  statusCode?: unknown;
  responseBody?: unknown;
  /** A provider's error part inside a stream (`{ type: "overloaded_error" }`): no status. */
  type?: unknown;
  lastError?: unknown;
  cause?: unknown;
  reason?: unknown;
};

/** The provider's error type from its JSON body (`{ error: { type } }`); null when none. */
function bodyType(body: unknown): string | null {
  if (typeof body !== "string") return null;
  try {
    const t = (JSON.parse(body) as { error?: { type?: unknown } }).error?.type;
    return typeof t === "string" ? t : null;
  } catch {
    return null;
  }
}

/** What one link of the error chain says: a trigger, "never" (final), or null (read on). */
function linkTrigger(e: Raised, throttleMoves: boolean): FallbackTrigger | "never" | null {
  const name = typeof e.name === "string" ? e.name : "";
  // The model declined (engine.ts ModelRefusedError): an answer, not an outage.
  if (name === "ModelRefusedError") return "never";
  // The caller stopped the call (an abort, or the SDK giving up because of one): never moved.
  if (name === "AbortError" || name === "ResponseAborted" || e.reason === "abort") return "never";
  if (name === "TimeoutError") return "timeout";
  if (typeof e.code === "string" && TIMEOUT_CODES.has(e.code)) return "timeout";
  const status = typeof e.statusCode === "number" ? e.statusCode : 0;
  const type = bodyType(e.responseBody) ?? (typeof e.type === "string" ? e.type : null);
  if (status === 529 || type === "overloaded_error") return "overload";
  if (status >= 500 && status <= 599) return "server_error";
  // A throttle (Bedrock's per-model quota): moves a Bedrock model, never a provider.
  if (status === 429 || (status === 0 && type === "ThrottlingException"))
    return throttleMoves ? "throttle" : "never";
  // Any other answer from the provider (4xx) is about the request or the account.
  if (status >= 400) return "never";
  // A stream's error part has no status: Anthropic's `api_error` is its 500.
  if (type === "api_error") return "server_error";
  return null;
}

/**
 * Whether a failed provider call may take the one fallback, and why. Reads the AI SDK's
 * RetryError through to its last attempt's error (a one-shot call without a Bedrock model
 * fallback keeps the SDK's retries of a 5xx / 529; one with it, and every ai.step call, makes
 * one attempt: api.ts `oneShotRequest`) and a wrapped error through to its cause. Never the
 * provider's text.
 */
export function fallbackTrigger(e: unknown): FallbackTrigger | null {
  return triggerOf(e, false);
}

/**
 * Whether a failed Bedrock call may move to its tier's fallback model, and why: the provider
 * fallback's triggers plus a throttle (429). Never a refusal, a rejected key, a 4xx about the
 * request or account, or a call the caller stopped.
 */
export function modelFallbackTrigger(e: unknown): FallbackTrigger | null {
  return triggerOf(e, true);
}

function triggerOf(e: unknown, throttleMoves: boolean): FallbackTrigger | null {
  let cur: unknown = e;
  for (let depth = 0; depth < MAX_DEPTH && cur && typeof cur === "object"; depth++) {
    const r = cur as Raised;
    const t = linkTrigger(r, throttleMoves);
    if (t === "never") return null;
    if (t) return t;
    cur = r.lastError ?? r.cause;
  }
  return null;
}

export interface FallbackInputs {
  /** The provider the failed call ran on. */
  primary: AiProviderId;
  /** The academy's stored choice: "default", "anthropic" or "bedrock" (null: no academy). */
  stored: string | null | undefined;
  /** `ai.provider.bedrock` on AND the current notice names Bedrock (provider-policy.ts). */
  bedrockAllowed: boolean;
  /** The operator's `ai.fallback.crossProvider` switch (read from the store; an outage is off). */
  crossProvider: boolean;
  /** The academy's AI consent as a first call reads it: AI on and the current notice accepted. */
  academyConsent: boolean;
  /** The legal version in force (bedrock-route-gate.ts `liveLegalVersion`). */
  legalVersion: string | null | undefined;
  /** `ai.bedrock.region` as stored (empty = the default Region). */
  bedrockRegion: string | null | undefined;
  /** Where the Claude API would run (`ai.anthropic.inferenceGeo` read through `inferenceGeo`). */
  inferenceGeo: InferenceGeo;
  /**
   * Whether the failed call carries athlete data (provider-policy.ts `dataClassOf`); absent or
   * null = not known, read as "athlete" (fails closed).
   */
  dataClass?: AiDataClass | null;
  /**
   * The operator gate `ai.provider.anthropicAthleteData` (store only; absent = off), ACA-2554: the
   * master for athlete data on the Claude API.
   */
  anthropicAthleteData?: boolean;
}

/**
 * The provider a failed call may fall back to, or null. There are two providers, so it is the
 * other one, and only while both may be used at all (Bedrock allowed) and the operator's
 * cross-provider switch is on. An academy that chose a provider itself never has a call moved to
 * the one it turned down: data never goes to a provider or a country the academy did not choose
 * (provider-policy.ts). An academy that follows the platform default was told about both (the
 * notice names both before Bedrock is allowed). Like a first call, the move needs the academy's AI
 * consent and a place the legal text in force names for the other provider; else null. A call that
 * carries athlete data never moves to the Claude API while the ACA-2554 gate is off, whatever the
 * academy chose, and while it is on only for an academy that chose the Claude API (ACA-2892).
 */
export function fallbackProvider(i: FallbackInputs): AiProviderId | null {
  if (!i.crossProvider || !i.bedrockAllowed || !i.academyConsent) return null;
  const other: AiProviderId = i.primary === "anthropic" ? "bedrock" : "anthropic";
  // ACA-2554 gate, checked first: athlete data never falls back to the Claude API while it is off.
  if (other === "anthropic" && carriesAthleteData(i.dataClass) && i.anthropicAthleteData !== true)
    return null;
  const chosen = providerOf(i.stored);
  if (chosen !== null && chosen !== other) return null;
  if (other === "anthropic" && !athleteDataMayUseAnthropic(i)) return null;
  const route = routeOf(other, i.bedrockRegion, i.inferenceGeo);
  if (routeRefusal(route, i.legalVersion) !== null) return null;
  return other;
}
