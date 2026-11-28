import { createHash, timingSafeEqual } from "node:crypto";
import type { ServerResponse } from "node:http";

import { ERROR_CODE_FIELD } from "@academorix/domain";
import { appMeta, currentRequest } from "encore.dev";
import { APIError, HandlerResponse, middleware } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";

import { withCode } from "./errors";
import { assertFakesAllowed } from "./provider-mode";
import { attemptOnce, type Attempt } from "./rate-attempt";
import { decideWindow, secondsToWindowEnd, windowSpent } from "./rate-window";

/*
 * Window rate limits for public (no sign-in) endpoints, over a service's own IntKeyspace
 * (declared in that service's cache.ts, key pattern `…/:bucket/:key/:window`). The raw IP or
 * email is never stored: only a salted SHA-256 of it. Best effort: when the cache is down the
 * request goes through.
 *
 * Fixed windows by default, which admit up to 2 × max across a window boundary; a rule with
 * `sliding: true` also weighs the previous window in (two-window check, `rate-window.ts`), so no
 * span of `windowMs` admits that burst (ACA-2136). The keyspace's expiry must then outlive two
 * windows, so the previous window's count is still there to read.
 */

export interface RateLimitKey {
  bucket: string;
  key: string;
  window: string;
}

export interface RateLimitRule {
  /** Names the counter (e.g. `signup-ip`). */
  bucket: string;
  max: number;
  windowMs: number;
  /**
   * Count the previous window too, weighted by how much of it is still inside the last `windowMs`
   * (`rate-window.ts`): no burst of 2 × max across a boundary. Only admitted hits are counted.
   */
  sliding?: boolean;
}

/** The one message every public limit answers with (clients key their copy off the code). */
export const RATE_LIMITED = "too many attempts; try again later";

/** The details a 429 body carries: the stable code `rate_limited` (backlog K1), as `withCode` adds it. */
export const RATE_LIMITED_DETAILS = {
  fields: [{ field: ERROR_CODE_FIELD, message: "rate_limited" }],
};

type HeaderBag = Record<string, string | string[] | undefined>;

/**
 * The address Cloudflare puts in `CF-Connecting-IP` for ANY Worker's subrequest (ours or a
 * stranger's): it names no visitor. A forwarded client IP is honoured behind it only with proof.
 */
const WORKER_SUBREQUEST_IP = "2a06:98c0:3600::103";

/**
 * Interim while `EdgeWorkerSharedSecret` is unset (or a Worker has no binding): every request
 * from every Worker shares ONE per-IP counter (the egress address above), so a per-visitor
 * allowance would refuse real visitors after a handful of requests. A counter whose value is
 * that address therefore gets `max × WORKER_EGRESS_FACTOR`: high enough that real traffic through
 * our Workers does not trip it, low enough to still cap a stranger's Worker. Per-tenant, per-email
 * and global counters are untouched. With the secret and the Workers' bindings set, our Workers
 * are identified by proof and carry the visitor's own address, so this bucket sees only strangers.
 */
export const WORKER_EGRESS_FACTOR = 50;

/** An IPv6 address in one canonical form (lower case, `::` expanded, no leading zeros), else null. */
function normaliseIpv6(raw: string): string | null {
  const a = raw.trim().toLowerCase();
  if (!a.includes(":") || !/^[0-9a-f:]+$/.test(a) || a.split("::").length > 2) return null;
  const [head = "", tail] = a.split("::");
  const h = head ? head.split(":") : [];
  const t = tail === undefined ? [] : tail ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  if (fill < (tail === undefined ? 0 : 1)) return null;
  const groups = [...h, ...Array<string>(fill).fill("0"), ...t];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

const EGRESS_NORMALISED = normaliseIpv6(WORKER_SUBREQUEST_IP);

/**
 * The network a limit counts a caller by: an IPv4-mapped IPv6 address (`::ffff:203.0.113.9`) is the IPv4 address it
 * wraps, and any other IPv6 address is its /64 (a client holds a whole /64 and rotates inside it, so counting the
 * full address would give it a fresh allowance per request). The Workers' egress address stays whole (its own
 * allowance rule above compares it whole); an IPv4 address or anything else is returned as given.
 */
export function limitNetworkOf(ip: string): string {
  const raw = ip.trim().toLowerCase();
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(raw);
  if (dotted) return dotted[1]!;
  const n = normaliseIpv6(raw);
  if (!n) return ip;
  const g = n.split(":");
  if (g.slice(0, 5).every((x) => x === "0") && g[5] === "ffff") {
    const hi = parseInt(g[6]!, 16);
    const lo = parseInt(g[7]!, 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  if (n === EGRESS_NORMALISED) return n;
  return `${g.slice(0, 4).join(":")}::/64`;
}

/**
 * Whether a counter value IS the Worker egress address: the address alone, `<tenant>:<address>`,
 * or Better Auth's `<address>|<path>` — compared whole after normalising IPv6, never by suffix,
 * so a caller-chosen value cannot borrow the higher allowance.
 */
const isWorkerEgress = (value: string) => {
  const part = value.split("|")[0] ?? "";
  const prefixed = part.slice(part.indexOf(":") + 1);
  return [part, prefixed].some((c) => normaliseIpv6(c) === EGRESS_NORMALISED);
};

/**
 * `rule` with its allowance scaled up when `value` is the shared Worker egress address AND no
 * valid edge-proof secret is configured. With a valid secret our Workers carry the visitor's own
 * address, the egress address is only strangers, and it gets the normal allowance.
 */
const effectiveRule = (rule: RateLimitRule, value: string): RateLimitRule =>
  isWorkerEgress(value) && !usableProof(edgeProofSecret())
    ? { ...rule, max: rule.max * WORKER_EGRESS_FACTOR }
    : rule;

/**
 * The proof our own Workers (landing, academy sites, console custom-host) add to a request that
 * forwards a visitor's IP: this header, carrying the value of the Encore secret `EdgeWorkerSharedSecret`.
 * Anyone can run a Worker, so the Worker address alone proves nothing.
 */
export const EDGE_PROOF_HEADER = "x-academorix-edge-proof";

let edgeProofReader: () => string | undefined = () => undefined;

/**
 * Each service that serves a public endpoint declares the secret `EdgeWorkerSharedSecret` in its
 * `encore.service.ts` (Encore allows a secret only inside a service, not in lib/) and registers
 * a reader here: `registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret))`. Nothing
 * registered, or the secret unset (local, tests) = no forwarded header is trusted. The value must
 * be empty (unset) or 32+ random characters: a shorter value counts as unset (never a placeholder).
 */
export function registerEdgeProof(reader: () => string | undefined): void {
  edgeProofReader = reader;
}

/** The shortest expected proof we accept; anything shorter is a placeholder, read as UNSET. */
export const EDGE_PROOF_MIN_LENGTH = 32;

/**
 * The expected proof, trimmed (the received one is too), or undefined when it is empty or shorter
 * than `EDGE_PROOF_MIN_LENGTH`: a short or placeholder value (`changeme`, `__unset__`) is public
 * knowledge, so trusting it would let any stranger's Worker choose its own bucket again.
 */
const usableProof = (v: string | undefined): string | undefined => {
  const t = v?.trim();
  return t && t.length >= EDGE_PROOF_MIN_LENGTH ? t : undefined;
};

const edgeProofSecret = () => edgeProofReader();

/** Constant-time equality of two strings of any length (hashed first so lengths do not leak). */
function sameSecret(a: string, b: string): boolean {
  const h = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(h(a), h(b));
}

/**
 * The client IP in a header bag, or "unknown". For `api.raw` handlers, which hold the Node
 * request's headers.
 *
 * Trust rule (security review): the connecting address is `CF-Connecting-IP`, which Cloudflare
 * sets for the direct connection and a client cannot (Encore Cloud's ingress is itself a
 * Cloudflare Worker, so every deployed request carries one). A forwarded client IP
 * (`X-Forwarded-For`'s first hop, else `X-Real-IP`) is used only when the request proves it
 * comes from OUR Worker: `EDGE_PROOF_HEADER` equals `EdgeWorkerSharedSecret` (constant-time).
 * A Worker subrequest without that proof, a wrong proof, or an unset secret all fall back to the
 * connecting address, never to a header a stranger chose (a Worker's shared egress address then
 * counts under the higher interim allowance, `WORKER_EGRESS_FACTOR`). With no connecting address at all
 * (`encore run`, tests) the answer is "unknown". `expectedProof` is for tests.
 */
export function clientIpFrom(
  headers: HeaderBag,
  expectedProof: string | undefined = edgeProofSecret(),
): string {
  return edgeClientFrom(headers, expectedProof).ip;
}

/**
 * `clientIpFrom`'s answer plus whether the request carried OUR Workers' edge proof
 * (`trusted`: `EDGE_PROOF_HEADER` equals a usable `EdgeWorkerSharedSecret`, constant-time). An
 * endpoint that accepts something only from our own landing (marketing's CRM hand-off) checks
 * `trusted`; an unset or placeholder secret is never trusted.
 */
export function edgeClientFrom(
  headers: HeaderBag,
  expectedProof: string | undefined = edgeProofSecret(),
): { ip: string; trusted: boolean } {
  const pick = (name: string) => {
    const v = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(v) ? v[0] : v;
  };
  const cf = pick("cf-connecting-ip")?.trim();
  const proof = pick(EDGE_PROOF_HEADER)?.trim();
  const expected = usableProof(expectedProof);
  const trusted = !!expected && !!proof && sameSecret(proof, expected);
  if (trusted && (!cf || cf === WORKER_SUBREQUEST_IP)) {
    const fwd = pick("x-forwarded-for")?.split(",")[0]?.trim();
    const forwarded = fwd || pick("x-real-ip")?.trim();
    if (forwarded) return { ip: forwarded, trusted };
  }
  return { ip: cf || "unknown", trusted };
}

/**
 * Whether the edge's own per-visitor headers (`CF-IPCountry`) describe the VISITOR, by the same
 * trust rule as `clientIpFrom`: only a connecting address that Cloudflare set (`CF-Connecting-IP`;
 * none in `encore run` and tests = no) that is not the shared Worker egress address (a Worker's
 * subrequest carries the Worker's own country, ours or a stranger's, never the visitor's, with or
 * without the edge proof). A forwarded `X-Forwarded-For` is never a reason to trust a country.
 */
export function edgeVisitorHeadersTrusted(headers: HeaderBag): boolean {
  const v = headers["cf-connecting-ip"] ?? headers["CF-Connecting-IP"];
  const cf = (Array.isArray(v) ? v[0] : v)?.trim();
  return !!cf && !isWorkerEgress(cf);
}

/** The caller's IP (`clientIpFrom`'s order), or "unknown". */
export function clientIp(): string {
  return edgeClient().ip;
}

/** The caller's IP and whether the request carried our Workers' edge proof (`edgeClientFrom`). */
export function edgeClient(): { ip: string; trusted: boolean } {
  const req = currentRequest();
  return edgeClientFrom(req && req.type === "api-call" ? req.headers : {});
}

/**
 * Whether a limit keyed on `ip` should be skipped: in `encore test` calls carry no client
 * address ("unknown" for every test), so IP counters are skipped there — each rule is tested
 * with an explicit address instead.
 */
export const skipIp = (ip: string) => ip === "unknown" && appMeta().environment.type === "test";

export const hashed = (bucket: string, value: string) =>
  createHash("sha256").update(`${bucket}:${value}`).digest("hex").slice(0, 32);

let clockOverride: (() => number) | null = null;

/** The time a rate-limit window is counted at: the real clock, or the one a test set. */
export const rateLimitNow = (): number => (clockOverride ? clockOverride() : Date.now());

/**
 * Tests only (`encore test`, previews): count windows at `now()`; null restores the real clock.
 * Refused anywhere else, so no running environment's limits can be moved. A fixed-window limit
 * read from the wall clock is flaky by construction when a test's calls straddle a boundary
 * (ACA-2172), and mocking `Date` does not reliably reach a handler: the test pins this instead.
 */
export function overrideRateLimitClock(now: (() => number) | null): void {
  if (now) assertFakesAllowed("overrideRateLimitClock");
  clockOverride = now;
}

/** The counter key `value` is counted under for `rule` at `now` (exported for tests). */
export function rateLimitKey(rule: RateLimitRule, value: string, now = Date.now()): RateLimitKey {
  return {
    bucket: rule.bucket,
    key: hashed(rule.bucket, value),
    window: String(Math.floor(now / rule.windowMs)),
  };
}

export interface RateLimitDecision {
  allowed: boolean;
  /** Seconds until the current window ends (0 when allowed). */
  retryAfter: number;
}

/**
 * Count one hit on `value` under `rule` and decide. Fails open when the cache errors (a Redis
 * outage must not lock everyone out of sign-up), but says so in the log: a silently skipped
 * hit is otherwise indistinguishable from "under the limit". A sliding rule also reads the
 * previous window's count, and takes a refused hit back off (it counts admitted hits only).
 */
export async function consume(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
  /** An endpoint that must not run unmetered (a family-facing search) refuses while the cache is down. */
  failClosed = false,
): Promise<RateLimitDecision> {
  const limit = effectiveRule(rule, value);
  const key = rateLimitKey(rule, value, now);
  let n: number;
  let previous = 0;
  try {
    n = await counter.increment(key, 1);
    if (rule.sliding)
      previous = (await counter.get(rateLimitKey(rule, value, now - rule.windowMs))) ?? 0;
  } catch (err) {
    warn(`rate limit: cache unavailable, request ${failClosed ? "refused" : "let through"}`, {
      bucket: rule.bucket,
      error: err instanceof Error ? err.message : String(err),
    });
    return failClosed
      ? { allowed: false, retryAfter: secondsLeft(rule, now) }
      : { allowed: true, retryAfter: 0 };
  }
  const decision = decideWindow(limit, n, previous, now);
  if (!decision.allowed && rule.sliding) {
    try {
      await counter.decrement(key, 1);
    } catch {
      // Left counted: the limit is then a little stricter, never looser.
    }
  }
  return decision;
}

/** Seconds until `rule`'s current window ends (at least 1). */
export function secondsLeft(rule: RateLimitRule, now = Date.now()): number {
  return secondsToWindowEnd(now, rule.windowMs);
}

/**
 * The error every public limit throws: `resource_exhausted` with the stable message, the stable
 * code `rate_limited` and the seconds to wait in `details.retryAfter`, which `retryAfterHeader`
 * turns into a 429 + `Retry-After` for the HTTP caller.
 */
export const rateLimited = (retryAfter: number) =>
  withCode(APIError.resourceExhausted(RATE_LIMITED).withDetails({ retryAfter }), "rate_limited");

/** The `Retry-After` seconds a rate-limit error carries, or null for any other error. */
export function retryAfterOf(e: unknown): number | null {
  if (!(e instanceof APIError) || e.code !== "resource_exhausted") return null;
  const s = (e.details as { retryAfter?: unknown } | undefined)?.retryAfter;
  return typeof s === "number" && s > 0 ? Math.ceil(s) : null;
}

/** Count one hit on `value` under `rule`; `resource_exhausted` over the limit (fails open). */
export async function hit(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
  failClosed = false,
): Promise<void> {
  const d = await consume(counter, rule, value, now, failClosed);
  if (!d.allowed) throw rateLimited(d.retryAfter);
}

/**
 * The HTTP answer for a rate-limit error, or null to rethrow: 429 + `Retry-After`. Encore drops
 * a body that doesn't fit the endpoint's response type, so clients key off the 429 status (the
 * API client maps it to `resource_exhausted`).
 */
export function rateLimitedResponse(e: unknown): HandlerResponse | null {
  const s = retryAfterOf(e);
  if (s === null) return null;
  const r = new HandlerResponse({
    code: "resource_exhausted",
    message: RATE_LIMITED,
    details: RATE_LIMITED_DETAILS,
  });
  r.status = 429;
  r.header.set("Retry-After", String(s));
  return r;
}

/**
 * Service middleware: a typed endpoint's rate-limit error goes out as 429 + `Retry-After`
 * (an APIError alone can't carry a header). Under `encore test` the error is rethrown so direct
 * calls still reject; `rateLimitedResponse` is unit-tested instead.
 */
export const retryAfterHeader = middleware(async (req, next) => {
  try {
    return await next(req);
  } catch (e) {
    const r = appMeta().environment.type === "test" ? null : rateLimitedResponse(e);
    if (r) return r;
    throw e;
  }
});

/**
 * For an `api.raw` handler: count one hit for the request's address under `rule` and, over the
 * limit, answer 429 (`writeRateLimited`) and return true — the handler then stops.
 */
export async function refusedRaw(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  headers: HeaderBag,
  resp: ServerResponse,
  now = Date.now(),
): Promise<boolean> {
  const ip = clientIpFrom(headers);
  if (skipIp(ip)) return false;
  const d = await consume(counter, rule, ip, now);
  if (d.allowed) return false;
  writeRateLimited(resp, d.retryAfter);
  return true;
}

/** 429 + `Retry-After` + the error JSON, on a raw endpoint's response. */
export function writeRateLimited(resp: ServerResponse, retryAfter: number): void {
  resp.statusCode = 429;
  resp.setHeader("Retry-After", String(Math.max(1, Math.ceil(retryAfter))));
  resp.setHeader("Content-Type", "application/json");
  resp.setHeader("Cache-Control", "no-store");
  resp.end(
    JSON.stringify({
      code: "resource_exhausted",
      message: RATE_LIMITED,
      details: RATE_LIMITED_DETAILS,
    }),
  );
}

/**
 * Whether `value` has already spent `rule`'s allowance this window, without counting a hit.
 * For miss-only limits: a token lookup counts only its misses, so a guesser is slowed while
 * valid links fetched through a shared egress (the landing Worker, a calendar provider's
 * fetchers) are not. A cache error reads as "not spent" (best effort, like `hit`).
 */
export async function spent(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<boolean> {
  try {
    const current = (await counter.get(rateLimitKey(rule, value, now))) ?? 0;
    const previous = rule.sliding
      ? ((await counter.get(rateLimitKey(rule, value, now - rule.windowMs))) ?? 0)
      : 0;
    return windowSpent(effectiveRule(rule, value), current, previous, now);
  } catch {
    return false;
  }
}

/** Count one miss on `value` under `rule` (see `spent`). Never throws. */
export async function countMiss(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<void> {
  await consume(counter, rule, value, now);
}

/**
 * Count one hit for the caller's IP (skipped for the address-less calls of `encore test`).
 * `failClosed`: refuse while the cache is down (a password form), instead of letting it through.
 */
export async function hitIp(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  now = Date.now(),
  failClosed = false,
): Promise<void> {
  const ip = clientIp();
  if (skipIp(ip)) return;
  await hit(counter, rule, ip, now, failClosed);
}

/**
 * One attempt on `value` under a miss-only `rule`, counted ATOMICALLY (`rate-attempt.ts`): a single
 * increment decides, so concurrent attempts can not all read the same count and pass (`spent` +
 * `countMiss` is a read then a write). A refused attempt is taken back; `refund()` takes back an
 * allowed one that turned out right, so only misses stay counted. FAILS CLOSED: a cache error
 * refuses (and is logged). For a guessable secret, such as a site's shared password.
 */
export async function takeAttempt(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<Attempt> {
  return attemptOnce(
    counter,
    effectiveRule(rule, value),
    rateLimitKey(rule, value, now),
    rule.sliding ? rateLimitKey(rule, value, now - rule.windowMs) : null,
    now,
    (err) =>
      warn("rate limit: cache unavailable, attempt refused", {
        bucket: rule.bucket,
        error: err instanceof Error ? err.message : String(err),
      }),
  );
}
