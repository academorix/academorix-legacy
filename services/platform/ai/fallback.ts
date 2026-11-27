import { providerOf, type AiProviderId } from "./provider-policy";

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
 */

export type FallbackTrigger = "timeout" | "overload" | "server_error";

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
function linkTrigger(e: Raised): FallbackTrigger | "never" | null {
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
  // Any other answer from the provider (4xx) is about the request or the account.
  if (status >= 400) return "never";
  // A stream's error part has no status: Anthropic's `api_error` is its 500.
  if (type === "api_error") return "server_error";
  return null;
}

/**
 * Whether a failed provider call may take the one fallback, and why. Reads the AI SDK's
 * RetryError through to its last attempt's error (the SDK retries a 5xx / 529 itself first) and
 * a wrapped error through to its cause. Never the provider's text.
 */
export function fallbackTrigger(e: unknown): FallbackTrigger | null {
  let cur: unknown = e;
  for (let depth = 0; depth < MAX_DEPTH && cur && typeof cur === "object"; depth++) {
    const r = cur as Raised;
    const t = linkTrigger(r);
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
}

/**
 * The provider a failed call may fall back to, or null. There are two providers, so it is the
 * other one, and only while both may be used at all (Bedrock allowed). An academy that chose a
 * provider itself never has a call moved to the one it turned down: data never goes to a provider
 * or a country the academy did not choose (provider-policy.ts). An academy that follows the
 * platform default was told about both (the notice names both before Bedrock is allowed).
 */
export function fallbackProvider(i: FallbackInputs): AiProviderId | null {
  if (!i.bedrockAllowed) return null;
  const other: AiProviderId = i.primary === "anthropic" ? "bedrock" : "anthropic";
  const chosen = providerOf(i.stored);
  if (chosen !== null && chosen !== other) return null;
  return other;
}
