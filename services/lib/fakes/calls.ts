import { FakeRecorder } from "./recorder";

/*
 * Fakes for providers shaped as an object of methods (Stripe's `PaymentProvider`, the AI
 * engine, the scan provider): every method call is recorded as `{ method, args }`, can be
 * failed on demand, and can answer something other than the base fake (`respondWith`).
 * The provider's real signatures are kept (`T`), so a fake can't accept a call the real one
 * would reject at compile time.
 */

export interface Call {
  method: string;
  args: readonly unknown[];
}

/** `method` equals; `arg` is a partial of the FIRST argument (shallow equality per key). */
export interface CallMatch {
  method?: string;
  arg?: Record<string, unknown>;
}

export function matchesCall(call: Call, m: CallMatch): boolean {
  if (m.method !== undefined && call.method !== m.method) return false;
  if (m.arg === undefined) return true;
  const first = call.args[0];
  if (typeof first !== "object" || first === null) return false;
  const rec = first as Record<string, unknown>;
  return Object.entries(m.arg).every(([k, v]) => JSON.stringify(rec[k]) === JSON.stringify(v));
}

export interface ProviderFake<T extends object> {
  /** The instrumented provider to install in the registry. */
  readonly provider: T;
  readonly calls: FakeRecorder<Call, CallMatch>;
  /** Answer `method` with `fn` instead of the base fake (until the next restore / reset). */
  respondWith<K extends keyof T>(
    method: K,
    fn: T[K] extends (...a: infer A) => infer R ? (...a: A) => R : never,
  ): void;
  sent(): readonly Call[];
  failNext(reason?: string, match?: CallMatch): void;
  failWhen(match: CallMatch, reason?: string): void;
  assertSent(match: CallMatch): void;
  assertNotSent(match: CallMatch): void;
  assertSentCount(n: number, match?: CallMatch): void;
  assertNothingSent(): void;
}

/**
 * Wrap `base` so each method call is recorded. Methods listed in `sync` return synchronously
 * (a scripted failure throws); the rest are async (a scripted failure rejects). Properties that
 * aren't functions pass through.
 */
export function instrumentProvider<T extends object>(
  label: string,
  base: T,
  opts: { sync?: readonly string[]; error?: (reason: string) => Error } = {},
): ProviderFake<T> {
  const calls = new FakeRecorder<Call, CallMatch>(label, matchesCall, opts.error);
  const answers = new Map<string, (...a: unknown[]) => unknown>();
  const sync = new Set(opts.sync ?? []);
  const provider = new Proxy(base, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof prop !== "string" || typeof value !== "function") return value;
      const run = (...args: unknown[]) => {
        calls.record({ method: prop, args });
        const answer = answers.get(prop);
        return answer
          ? answer(...args)
          : (value as (...a: unknown[]) => unknown).apply(target, args);
      };
      if (sync.has(prop)) return run;
      return async (...args: unknown[]) => run(...args);
    },
  });
  return {
    provider,
    calls,
    respondWith(method, fn) {
      answers.set(String(method), fn as (...a: unknown[]) => unknown);
    },
    sent: () => calls.sent(),
    failNext: (reason, match) => calls.failNext(reason, match ?? null),
    failWhen: (match, reason) => calls.failWhen(match, reason),
    assertSent: (m) => calls.assertSent(m),
    assertNotSent: (m) => calls.assertNotSent(m),
    assertSentCount: (n, m) => calls.assertSentCount(n, m),
    assertNothingSent: () => calls.assertNothingSent(),
  };
}

/**
 * A `fetch` that records every request (`{ method, url, body }`) and can fail on demand, over a
 * recorded-fixture `inner` (Footbar, calendar providers). `failNext` makes the call reject like a
 * dropped connection.
 */
export interface FetchCall {
  method: string;
  url: string;
  body: string;
}

export interface FetchMatch {
  method?: string;
  /** Substring of the URL. */
  url?: string;
  /** Substring of the request body. */
  body?: string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function matchesFetch(c: FetchCall, m: FetchMatch): boolean {
  return (
    (m.method === undefined || c.method === m.method) &&
    (m.url === undefined || c.url.includes(m.url)) &&
    (m.body === undefined || c.body.includes(m.body))
  );
}

export function recordingFetch(label: string, inner: FetchLike) {
  const calls = new FakeRecorder<FetchCall, FetchMatch>(label, matchesFetch);
  const fetch: FetchLike = async (input, init) => {
    calls.record({
      method: init?.method ?? "GET",
      url: input,
      body: typeof init?.body === "string" ? init.body : "",
    });
    return inner(input, init);
  };
  return { fetch, calls };
}
