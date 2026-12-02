/**
 * The public help Worker's requests (ADR 0083 section 6 and the S4 addendum), reached only
 * through a service binding from the landing's `/api/help` route and the Help Centre (no route,
 * no workers.dev):
 *
 *   GET  /status   whether answers are on, and the Turnstile site key while they are
 *   POST /answer   one signed-out question
 *
 * Before any answer, in this order, and any failure answers before a model is called:
 *   1. the flags: `ai.publicHelp` AND `ai.publicHelp.turnstile` AND `ai.widget.publicSearch`
 *      (R2; off when unreadable: `not_found`, nothing else runs);
 *   2. the body, parsed strictly (no user, member, academy or tenant id, no record);
 *   3. Turnstile, with no `remoteip`;
 *   4. the burst limits, then the hourly counters (10 per visitor, 600 for all);
 *   5. a health or safeguarding question gets the fixed line, no model call;
 *   6. the credit caps (daily, monthly), reserving before the call;
 * then the question is scrubbed of emails, phones and prefixed ids, retrieved against the public
 * corpus and answered by Claude through AI Gateway; the reservation is settled with the cost.
 *
 * No personal data (A6): the only request header read is `cf-connecting-ip`, hashed with a daily
 * salt into the rate-limit key (visitor.ts). No `Authorization`, no cookie, no session. Nothing is
 * logged: errors answer with a value-free code.
 */

import { specialTerms } from "../../../../services/platform/service-kit/special-terms.ts";
import { askClaude, creditsFor, gatewayHeaders, messagesBody } from "./answer.ts";
import type { Env } from "./env.ts";
import { publicAnswersOn, readFlags } from "./flags.ts";
import { burstLimit, reserve, settle, takeHourly } from "./limits.ts";
import { localLine, type LocalCode } from "./lines.ts";
import type { PublicLocale } from "./locales.ts";
import { parseAnswerBody } from "./request.ts";
import { retrieve } from "./retrieve.ts";
import { scrubQuestion } from "./scrub.ts";
import { localizeSources, type SourceLink } from "./sources.ts";
import { verifyTurnstile, type FetchLike } from "./turnstile.ts";
import { visitorKey } from "./visitor.ts";

/** What the handler needs besides the request. */
export interface Deps {
  env: Env;
  fetch: FetchLike;
  now: () => Date;
}

/** The part of a Request the handler reads. */
export interface IncomingRequest {
  method: string;
  url: string;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

/** An answer as the widget reads it. */
export interface AnswerWire {
  answer: string;
  sources: SourceLink[];
  /** True when answered here without a model. */
  local: boolean;
  /** Why it was answered locally. */
  code?: LocalCode;
  aiGenerated: boolean;
}

/** The value-free error codes. */
export type ErrorCode =
  | "not_found"
  | "method_not_allowed"
  | "bad_request"
  | "bot_check_failed"
  | "rate_limited"
  | "cap_reached"
  | "unavailable";

const STATUS: Readonly<Record<ErrorCode, number>> = {
  not_found: 404,
  method_not_allowed: 405,
  bad_request: 400,
  bot_check_failed: 403,
  rate_limited: 429,
  cap_reached: 429,
  unavailable: 503,
};

const NO_STORE = { "cache-control": "no-store" } as const;

const json = (body: unknown, httpStatus = 200): Response =>
  Response.json(body, { status: httpStatus, headers: NO_STORE });

const fail = (code: ErrorCode): Response => json({ code }, STATUS[code]);

const local = (code: LocalCode, locale: PublicLocale): Response =>
  json({
    answer: localLine(code, locale),
    sources: [],
    local: true,
    code,
    aiGenerated: false,
  } satisfies AnswerWire);

const num = (v: string, fallback: number): number => {
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 ? x : fallback;
};

/** Route one request. */
export async function handle(request: IncomingRequest, deps: Deps): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/status") {
    if (request.method !== "GET") return fail("method_not_allowed");
    return status(deps);
  }
  if (path === "/answer") {
    if (request.method !== "POST") return fail("method_not_allowed");
    return answer(request, deps);
  }
  return fail("not_found");
}

/** `GET /status`: on or off; the site key only while on. */
async function status({ env }: Deps): Promise<Response> {
  const enabled = publicAnswersOn(await readFlags(env.FLAGS));
  return json(enabled ? { enabled, turnstileSiteKey: env.TURNSTILE_SITE_KEY } : { enabled });
}

/** `POST /answer`. */
async function answer(request: IncomingRequest, deps: Deps): Promise<Response> {
  const { env } = deps;
  // 1. Both public-help flags on, and this path chosen (R2). Fail closed.
  const flags = await readFlags(env.FLAGS);
  if (!publicAnswersOn(flags)) return fail("not_found");

  // 2. The body, strictly: nothing that names a person, an academy or a tenant.
  let text: string;
  try {
    text = await request.text();
  } catch {
    return fail("bad_request");
  }
  const parsed = parseAnswerBody(text);
  if (!parsed.ok) return json({ code: "bad_request", reason: parsed.code }, 400);
  const { question, locale, turnstileToken } = parsed.value;

  // 3. A person, not a script: siteverify with the secret and the token only.
  if (!(await verifyTurnstile(turnstileToken, env.TURNSTILE_SECRET_KEY, deps.fetch)))
    return fail("bot_check_failed");

  // 4. The edge limits on a salted daily hash of the address (the address is never kept).
  if (!env.VISITOR_SALT) return fail("unavailable");
  const now = deps.now();
  const visitor = await visitorKey(request.headers.get("cf-connecting-ip"), env.VISITOR_SALT, now);
  const burst = await burstLimit(env, visitor);
  if (burst === "unavailable") return fail("unavailable");
  if (burst !== "ok") return fail("rate_limited");
  const hourly = await takeHourly(env, visitor, now);
  if (hourly === null) return fail("unavailable");
  if (hourly !== "ok") return fail("rate_limited");

  // 5. Health or safeguarding: the fixed line, no retrieval, no model, no cache.
  if (specialTerms(question).length) return local("cant_help", locale);

  // 6. The caps: reserve before the call, settle after.
  const reserved = Math.max(1, Math.floor(num(env.RESERVE_CREDITS, 3)));
  const caps = { daily: flags.dailyCapCredits, monthly: flags.monthlyCapCredits };
  const held = await reserve(env, reserved, caps, now);
  if (held === null) return fail("unavailable");
  if (held !== "ok") return fail("cap_reached");

  const scrubbed = scrubQuestion(question);
  let found;
  try {
    found = await retrieve(env.SEARCH, scrubbed);
  } catch {
    await settle(env, reserved, 0, now);
    return fail("unavailable");
  }
  if (!found.chunks.length) {
    await settle(env, reserved, 0, now);
    return local("no_answer", locale);
  }

  let reply;
  try {
    reply = await askClaude(
      deps.fetch,
      env.AI_GATEWAY_URL,
      gatewayHeaders(env.AI_GATEWAY_TOKEN, env.AI_GATEWAY_CACHE_TTL),
      messagesBody(env.CLAUDE_MODEL, locale, scrubbed, found.chunks),
    );
  } catch {
    // The call may have run: the reservation stays counted.
    return fail("unavailable");
  }
  const cost = creditsFor(
    reply,
    num(env.CLAUDE_INPUT_USD_PER_MTOK, 0),
    num(env.CLAUDE_OUTPUT_USD_PER_MTOK, 0),
  );
  await settle(env, reserved, cost, now);

  // An answer that brings in health or safeguarding words the pages did not hold, a refusal or an
  // empty reply is replaced by a fixed line.
  const sent = found.chunks.map((c) => c.text).join("\n");
  const allowed = new Set(specialTerms(sent));
  if (specialTerms(reply.text).some((t) => !allowed.has(t))) return local("cant_help", locale);
  if (reply.refused || !reply.text) return local("no_answer", locale);
  return json({
    answer: reply.text,
    sources: localizeSources(found.sources, locale),
    local: false,
    aiGenerated: true,
  } satisfies AnswerWire);
}
