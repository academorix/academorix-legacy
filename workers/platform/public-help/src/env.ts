/**
 * The Worker's bindings (wrangler.jsonc) as narrow ports: only the calls this Worker makes, so the
 * tests pass fakes and nothing here needs `@cloudflare/workers-types`.
 *
 * No binding reaches GCP (ADR 0083 A5): flags come from the Workers KV mirror, retrieval from AI
 * Search, the model through AI Gateway, counters from a Durable Object.
 */

/** A Workers rate-limiting namespace (`ratelimits` in wrangler.jsonc). */
export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The Workers KV namespace holding the flag mirror (read only here). */
export interface KvReadBinding {
  get(key: string): Promise<string | null>;
}

/** One chunk an AI Search `search()` returns. */
export interface AiSearchChunk {
  text: string;
  score: number;
  item: { key: string; metadata?: Record<string, unknown> };
}

/** What this Worker sends to AI Search: retrieval only, the query as asked. */
export interface AiSearchRequest {
  query: string;
  ai_search_options: {
    retrieval: { max_num_results: number };
    query_rewrite: { enabled: boolean };
  };
}

/** The AI Search instance binding (`ai_search` in wrangler.jsonc); retrieval only (A1). */
export interface AiSearchBinding {
  search(request: AiSearchRequest): Promise<{ chunks: AiSearchChunk[] }>;
}

/** A Durable Object stub, called over `fetch`. */
export interface DurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

/** The Durable Object namespace of the counters. */
export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

/** The environment, as wrangler.jsonc declares it. Secrets are marked. */
export interface Env {
  /** "production" or "staging". */
  PUBLIC_HELP_ENV: string;
  /** The flag mirror (A5): one JSON value under `public-help/flags`. */
  FLAGS: KvReadBinding;
  /** The AI Search instance over the public corpus. */
  SEARCH: AiSearchBinding;
  /** Burst limit per visitor (per 60 seconds). */
  RL_VISITOR: RateLimitBinding;
  /** Burst limit for all visitors together (per 60 seconds). */
  RL_GLOBAL: RateLimitBinding;
  /** The hourly and credit counters (one Durable Object, `PublicHelpCounters`). */
  COUNTERS: DurableObjectNamespaceLike;
  /** The AI Gateway's Anthropic route, e.g. https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/anthropic */
  AI_GATEWAY_URL: string;
  /** The Claude model id. */
  CLAUDE_MODEL: string;
  /** US dollars per million input tokens of CLAUDE_MODEL (for the credit counter). */
  CLAUDE_INPUT_USD_PER_MTOK: string;
  /** US dollars per million output tokens of CLAUDE_MODEL. */
  CLAUDE_OUTPUT_USD_PER_MTOK: string;
  /** AI Gateway cache TTL in seconds; capped at 86400 (A7). */
  AI_GATEWAY_CACHE_TTL: string;
  /** Credits reserved before each model call (ADR 0083 section 6: starts at 3). */
  RESERVE_CREDITS: string;
  /** The Turnstile widget's public site key (not a secret). */
  TURNSTILE_SITE_KEY: string;
  /** Secret: the Turnstile secret key (owner). */
  TURNSTILE_SECRET_KEY: string;
  /** Secret: the authenticated AI Gateway token (the provider key lives in the gateway, BYOK). */
  AI_GATEWAY_TOKEN: string;
  /** Secret: the salt of the visitor's rate-limit key. */
  VISITOR_SALT: string;
}
