import { appMeta } from "encore.dev";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { info } from "encore.dev/log";

import { envConfig } from "../../lib/env-config";
import { fakesAllowed, type FakeEnvironment } from "../../lib/fakes";
import { hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { seedKeyMatches } from "../../lib/seed/seed-key";
import { opsTestCounters } from "./cache";
import {
  REPLAY_FIXTURES,
  replayFixture,
  ReplayParamError,
  type ReplayParams,
  type ReplayParamSpec,
  type ReplayRequest,
} from "./preview-replay";
import {
  clearOutbox,
  listOutbox,
  OUTBOX_CHANNELS,
  type OutboxChannel,
  type OutboxRecord,
} from "./test-outbox";

/*
 * The test-only endpoints of a PR preview (docs/plans/provider-fakes.md, ADR 0028) — the
 * Mailpit-style window onto the `fake` providers, for Playwright and for a human:
 *
 *   GET  /ops/test/inbox            the recorded messages (email / sms / whatsapp / push), newest first
 *   POST /ops/test/inbox/clear      forget them
 *   GET  /ops/test/replay           the replayable provider callbacks and their parameters
 *   POST /ops/test/replay           post one recorded callback, signed with the preview's test
 *                                   secret, to the REAL public webhook route
 *
 * Guarded exactly like `/ops/seed-demo` (a preview has no operator session to use), every refusal
 * answering `not_found` as if the path did not exist, in this order:
 *   1. fakes may run here at all — `encore test` and PR previews only (lib/fakes/env.ts); in
 *      staging, development and production these routes do not exist;
 *   2. a per-IP rate limit, counted before the key is looked at;
 *   3. `X-Seed-Key`, compared in constant time with this environment's `SeedKey` secret.
 * The inbox holds the demo world's fictional people and the fake providers' output only; nothing
 * here returns a secret (the signing secrets are fixed public test values and never leave).
 */

const OPS_RULE: RateLimitRule = { bucket: "ops-test-ip", max: 120, windowMs: 15 * 60_000 };

const seedKeySecret = secret("SeedKey");

/** The key, or undefined when unset or too short to be a real key (then nothing matches). */
function seedKey(): string | undefined {
  try {
    const v = seedKeySecret();
    return v && v.length >= 24 ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a call may reach these endpoints: fakes may run in `env` AND the presented key matches.
 * Pure, so the staging / production refusal is proven in tests with a valid key.
 */
export function testOpsAdmitted(
  env: FakeEnvironment,
  presented: string | undefined,
  expected: string | undefined,
): boolean {
  return fakesAllowed(env) && seedKeyMatches(presented, expected);
}

async function admit(presented: string | undefined): Promise<void> {
  const env = appMeta().environment;
  if (!fakesAllowed(env)) throw APIError.notFound("not found");
  await hitIp(opsTestCounters, OPS_RULE);
  if (!testOpsAdmitted(env, presented, seedKey())) throw APIError.notFound("not found");
}

const isChannel = (v: string | undefined): v is OutboxChannel =>
  v !== undefined && (OUTBOX_CHANNELS as readonly string[]).includes(v);

interface KeyHeader {
  seedKey?: Header<"X-Seed-Key">;
}

interface InboxQuery extends KeyHeader {
  /** `email`, `sms`, `whatsapp` or `push`; omitted = all. */
  channel?: Query<string>;
  /** Exact recipient (address or E.164 number), e.g. to read the code a number was sent. */
  to?: Query<string>;
  /** One academy (`ten_…`); omitted = every academy plus mail sent before any academy. */
  tenantId?: Query<string>;
  limit?: Query<number>;
}

export const testInbox = api(
  { expose: true, auth: false, method: "GET", path: "/ops/test/inbox", sensitive: true },
  async (req: InboxQuery): Promise<{ messages: OutboxRecord[] }> => {
    await admit(req.seedKey);
    if (req.channel !== undefined && !isChannel(req.channel))
      throw APIError.invalidArgument(`channel is one of ${OUTBOX_CHANNELS.join(", ")}`);
    return {
      messages: await listOutbox({
        ...(req.channel ? { channel: req.channel as OutboxChannel } : {}),
        ...(req.to ? { to: req.to } : {}),
        ...(req.tenantId ? { tenantId: req.tenantId } : {}),
        ...(req.limit ? { limit: req.limit } : {}),
      }).catch((e) => {
        if (e instanceof Error && e.name === "InvalidIdError")
          throw APIError.invalidArgument("tenantId is not a tenant id");
        throw e;
      }),
    };
  },
);

interface ClearRequest extends KeyHeader {
  /** One academy (`ten_…`); omitted = everything. */
  tenantId?: string;
}

export const clearTestInbox = api(
  { expose: true, auth: false, method: "POST", path: "/ops/test/inbox/clear", sensitive: true },
  async (req: ClearRequest): Promise<{ cleared: number }> => {
    await admit(req.seedKey);
    return { cleared: await clearOutbox(req.tenantId ?? null) };
  },
);

export interface ReplayFixtureWire {
  id: string;
  summary: string;
  params: readonly ReplayParamSpec[];
}

export const testReplayFixtures = api(
  { expose: true, auth: false, method: "GET", path: "/ops/test/replay", sensitive: true },
  async (req: KeyHeader): Promise<{ fixtures: ReplayFixtureWire[] }> => {
    await admit(req.seedKey);
    return {
      fixtures: REPLAY_FIXTURES.map((f) => ({ id: f.id, summary: f.summary, params: f.params })),
    };
  },
);

interface ReplayRequestBody extends KeyHeader {
  fixture: string;
  params?: Record<string, string | number>;
}

export interface ReplayResult {
  fixture: string;
  /** The webhook route the callback was posted to. */
  path: string;
  /** What the real route answered. */
  status: number;
  body: string;
}

/** Build and sign the fixture's request (pure but for the clock; exported for tests). */
export function buildReplay(
  fixtureId: string,
  params: ReplayParams,
  ctx: { apiBaseUrl: string; now: Date },
): ReplayRequest {
  const f = replayFixture(fixtureId);
  if (!f) throw APIError.invalidArgument(`unknown fixture "${fixtureId}"`);
  try {
    return f.build(params, ctx);
  } catch (e) {
    if (e instanceof ReplayParamError) throw APIError.invalidArgument(e.message);
    throw e;
  }
}

export const testReplay = api(
  { expose: true, auth: false, method: "POST", path: "/ops/test/replay", sensitive: true },
  async (req: ReplayRequestBody): Promise<ReplayResult> => {
    await admit(req.seedKey);
    const apiBaseUrl = envConfig().apiBaseUrl;
    const built = buildReplay(req.fixture, req.params ?? {}, { apiBaseUrl, now: new Date() });
    // The REAL public route, over HTTP: its own signature check, parsing and handling run.
    let res: Response;
    try {
      res = await fetch(`${apiBaseUrl}${built.path}`, {
        method: "POST",
        headers: built.headers,
        body: built.body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw APIError.unavailable("the webhook route did not answer");
    }
    info("preview webhook replayed", { fixture: req.fixture, status: res.status });
    return {
      fixture: req.fixture,
      path: built.path,
      status: res.status,
      body: (await res.text()).slice(0, 2000),
    };
  },
);
