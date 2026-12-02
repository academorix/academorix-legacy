/**
 * The counters (ADR 0083 section 6 steps 3 and 4, A7): one Durable Object, `PublicHelpCounters`,
 * keeps
 *   - questions per visitor per hour (10) and for all visitors per hour (600), keyed on the
 *     visitor's daily hashed key (visitor.ts), dropped when the hour turns;
 *   - credits reserved per UTC day and per UTC month against the caps
 *     (`ai.publicHelp.dailyCapCredits`, `ai.publicHelp.monthlyCapCredits`), each answer
 *     reserving before the model call and settling after; old periods are dropped.
 * Numbers only: no question, no address.
 *
 * A Durable Object runs one request's storage reads and writes without another request's events
 * in between (input gates), so each read-then-write below is atomic. The object is called over
 * `fetch` (limits.ts), so this file needs nothing from `cloudflare:workers` and the tests use a
 * fake storage.
 */

/** Questions per visitor per hour. */
export const VISITOR_PER_HOUR = 10;
/** Questions for all visitors per hour. */
export const GLOBAL_PER_HOUR = 600;

/** The part of Durable Object storage the counters use. */
export interface CounterStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(keys: string[]): Promise<number>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
}

/** The outcome of taking one question from the hourly allowance. */
export type TakeResult = "ok" | "visitor_limit" | "global_limit";

/** The outcome of reserving credits. */
export type ReserveResult = "ok" | "daily_cap" | "monthly_cap";

const hourOf = (now: Date) => now.toISOString().slice(0, 13);
const dayOf = (now: Date) => now.toISOString().slice(0, 10);
const monthOf = (now: Date) => now.toISOString().slice(0, 7);

/** Delete every key under `prefix` except `keep`, in batches of 128 (the storage limit). */
async function dropPrefix(storage: CounterStorage, prefix: string, keep?: string): Promise<void> {
  const keys = [...(await storage.list<unknown>({ prefix })).keys()].filter((k) => k !== keep);
  for (let i = 0; i < keys.length; i += 128) await storage.delete(keys.slice(i, i + 128));
}

/** Take one question for `visitor` this hour, unless a limit is reached. */
export async function takeQuestion(
  storage: CounterStorage,
  visitor: string,
  now: Date,
): Promise<TakeResult> {
  const hour = hourOf(now);
  if ((await storage.get<string>("hour")) !== hour) {
    await dropPrefix(storage, "v:");
    await dropPrefix(storage, "g:");
    await storage.put("hour", hour);
  }
  const gKey = `g:${hour}`;
  const vKey = `v:${hour}:${visitor}`;
  const g = (await storage.get<number>(gKey)) ?? 0;
  if (g >= GLOBAL_PER_HOUR) return "global_limit";
  const v = (await storage.get<number>(vKey)) ?? 0;
  if (v >= VISITOR_PER_HOUR) return "visitor_limit";
  await storage.put(gKey, g + 1);
  await storage.put(vKey, v + 1);
  return "ok";
}

/** The caps, in credits (0 = no model call). */
export interface CreditCaps {
  daily: number;
  monthly: number;
}

/** Reserve `credits` against today's and this month's caps. */
export async function reserveCredits(
  storage: CounterStorage,
  credits: number,
  caps: CreditCaps,
  now: Date,
): Promise<ReserveResult> {
  const dKey = `d:${dayOf(now)}`;
  const mKey = `m:${monthOf(now)}`;
  if ((await storage.get<string>("day")) !== dKey) {
    await dropPrefix(storage, "d:", dKey);
    await storage.put("day", dKey);
  }
  if ((await storage.get<string>("month")) !== mKey) {
    await dropPrefix(storage, "m:", mKey);
    await storage.put("month", mKey);
  }
  const d = (await storage.get<number>(dKey)) ?? 0;
  const m = (await storage.get<number>(mKey)) ?? 0;
  if (caps.daily <= 0 || d + credits > caps.daily) return "daily_cap";
  if (caps.monthly <= 0 || m + credits > caps.monthly) return "monthly_cap";
  await storage.put(dKey, d + credits);
  await storage.put(mKey, m + credits);
  return "ok";
}

/** Replace a reservation with what the answer cost (never below zero). */
export async function settleCredits(
  storage: CounterStorage,
  reserved: number,
  actual: number,
  now: Date,
): Promise<void> {
  const delta = actual - reserved;
  if (delta === 0) return;
  for (const key of [`d:${dayOf(now)}`, `m:${monthOf(now)}`]) {
    const cur = (await storage.get<number>(key)) ?? 0;
    await storage.put(key, Math.max(0, cur + delta));
  }
}

/** A counters call, as limits.ts sends it. */
export type CounterCall =
  | { op: "take"; visitor: string; at: string }
  | { op: "reserve"; credits: number; caps: CreditCaps; at: string }
  | { op: "settle"; reserved: number; actual: number; at: string };

const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000;

/** Run one counters call; null when the call is malformed. */
export async function runCounterCall(
  storage: CounterStorage,
  call: unknown,
): Promise<{ result: string } | null> {
  if (!call || typeof call !== "object") return null;
  const c = call as Record<string, unknown>;
  const at = typeof c.at === "string" ? new Date(c.at) : new Date(Number.NaN);
  if (Number.isNaN(at.getTime())) return null;
  if (c.op === "take" && typeof c.visitor === "string" && /^[0-9a-f]{32}$/.test(c.visitor))
    return { result: await takeQuestion(storage, c.visitor, at) };
  if (c.op === "reserve" && isCount(c.credits) && c.caps && typeof c.caps === "object") {
    const caps = c.caps as Record<string, unknown>;
    if (!isCount(caps.daily) || !isCount(caps.monthly)) return null;
    return {
      result: await reserveCredits(
        storage,
        c.credits,
        { daily: caps.daily, monthly: caps.monthly },
        at,
      ),
    };
  }
  if (c.op === "settle" && isCount(c.reserved) && isCount(c.actual)) {
    await settleCredits(storage, c.reserved, c.actual, at);
    return { result: "ok" };
  }
  return null;
}

/** The Durable Object class (`durable_objects` in wrangler.jsonc). */
export class PublicHelpCounters {
  private readonly storage: CounterStorage;

  constructor(state: { storage: CounterStorage }, _env: unknown) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    let call: unknown;
    try {
      call = await request.json();
    } catch {
      return new Response(null, { status: 400 });
    }
    const out = await runCounterCall(this.storage, call);
    return out ? Response.json(out) : new Response(null, { status: 400 });
  }
}
