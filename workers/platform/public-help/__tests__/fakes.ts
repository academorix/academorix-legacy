/**
 * Fakes for the public help Worker's tests: every binding in memory, the network a recorder. No
 * test reaches Cloudflare or Claude.
 */

import { PublicHelpCounters, type CounterStorage } from "../src/counters.ts";
import type { AiSearchChunk, AiSearchRequest, Env } from "../src/env.ts";
import { FLAG_MIRROR_KEY } from "../src/flags.ts";
import type { Deps, IncomingRequest } from "../src/handler.ts";
import { SITEVERIFY_URL } from "../src/turnstile.ts";

/** Durable Object storage in a Map. */
export class MemoryStorage implements CounterStorage {
  readonly data = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    return this.data.get(key) as T | undefined;
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.data.set(key, value);
  }
  async delete(keys: string[]): Promise<number> {
    let n = 0;
    for (const k of keys) if (this.data.delete(k)) n++;
    return n;
  }
  async list<T>(options: { prefix: string }): Promise<Map<string, T>> {
    const out = new Map<string, T>();
    for (const [k, v] of this.data) if (k.startsWith(options.prefix)) out.set(k, v as T);
    return out;
  }
}

/** The flags all on, with room under the caps. */
export const ALL_ON = {
  "ai.publicHelp": true,
  "ai.publicHelp.turnstile": true,
  "ai.widget.publicSearch": true,
  "ai.publicHelp.dailyCapCredits": 200,
  "ai.publicHelp.monthlyCapCredits": 6000,
};

/** One recorded outgoing call. */
export interface Call {
  url: string;
  init: RequestInit;
}

/** A configurable world: flags, search results, siteverify and model replies, and a call log. */
export interface World {
  deps: Deps;
  env: Env;
  calls: Call[];
  searches: AiSearchRequest[];
  storage: MemoryStorage;
  burst: { visitor: boolean; global: boolean };
  /** Every header name the handler read. */
  headerReads: string[];
}

export interface WorldOptions {
  flags?: Record<string, unknown> | string | null;
  flagsThrow?: boolean;
  chunks?: AiSearchChunk[];
  turnstile?: { success: boolean; action?: string };
  model?: { text: string; stop_reason?: string; usage?: Record<string, number> };
  modelStatus?: number;
  now?: Date;
}

/** A chunk from a Help Centre article. */
export const HELP_CHUNK: AiSearchChunk = {
  text: "Owners invite staff from Settings, then Staff, then Invite.",
  score: 0.82,
  item: {
    key: "en/help.academorix.com/en/getting-started/owners.md",
    metadata: { title: "Getting started for owners" },
  },
};

export function makeWorld(o: WorldOptions = {}): World {
  const storage = new MemoryStorage();
  const counters = new PublicHelpCounters({ storage }, {});
  const calls: Call[] = [];
  const searches: AiSearchRequest[] = [];
  const burst = { visitor: true, global: true };
  const flags = o.flags === undefined ? ALL_ON : o.flags;
  const env: Env = {
    PUBLIC_HELP_ENV: "staging",
    FLAGS: {
      get: async (key) => {
        if (o.flagsThrow) throw new Error("kv down");
        if (key !== FLAG_MIRROR_KEY || flags === null) return null;
        return typeof flags === "string" ? flags : JSON.stringify(flags);
      },
    },
    SEARCH: {
      search: async (req) => {
        searches.push(req);
        return { chunks: o.chunks ?? [HELP_CHUNK] };
      },
    },
    RL_VISITOR: { limit: async () => ({ success: burst.visitor }) },
    RL_GLOBAL: { limit: async () => ({ success: burst.global }) },
    COUNTERS: {
      idFromName: (name) => name,
      get: () => ({ fetch: (req: Request) => counters.fetch(req) }),
    },
    AI_GATEWAY_URL: "https://gateway.example/v1/acct/gw/anthropic",
    CLAUDE_MODEL: "claude-test-model",
    CLAUDE_INPUT_USD_PER_MTOK: "4",
    CLAUDE_OUTPUT_USD_PER_MTOK: "20",
    AI_GATEWAY_CACHE_TTL: "3600",
    RESERVE_CREDITS: "3",
    TURNSTILE_SITE_KEY: "0x-site-key",
    TURNSTILE_SECRET_KEY: "test-turnstile-secret",
    AI_GATEWAY_TOKEN: "test-gateway-token",
    VISITOR_SALT: "test-salt",
  };
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    if (url === SITEVERIFY_URL)
      return Response.json(o.turnstile ?? { success: true, action: "public-help" });
    if (o.modelStatus) return new Response("{}", { status: o.modelStatus });
    const m = o.model ?? { text: "Invite staff from Settings, then Staff." };
    return Response.json({
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: m.text },
      ],
      stop_reason: m.stop_reason ?? "end_turn",
      usage: m.usage ?? { input_tokens: 1500, output_tokens: 200 },
    });
  };
  const world: World = {
    env,
    calls,
    searches,
    storage,
    burst,
    headerReads: [],
    deps: { env, fetch: fetchFn, now: () => o.now ?? new Date("2026-12-01T10:15:00Z") },
  };
  return world;
}

/** A request whose header reads are recorded (to prove no auth header or cookie is read). */
export function request(
  world: World,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
  method = body === undefined ? "GET" : "POST",
): IncomingRequest {
  const all = new Headers({
    "cf-connecting-ip": "203.0.113.7",
    authorization: "Bearer member-session-token",
    cookie: "session=member-cookie",
    ...headers,
  });
  return {
    method,
    url: `https://public-help.internal${path}`,
    headers: {
      get(name: string) {
        world.headerReads.push(name.toLowerCase());
        return all.get(name);
      },
    },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body ?? null)),
  };
}

/** A valid answer body. */
export const ASK = {
  question: "How do I invite my staff?",
  locale: "en",
  turnstileToken: "turnstile-token",
  context: { v: 1, app: "help", route: "help.getting-started" },
};
