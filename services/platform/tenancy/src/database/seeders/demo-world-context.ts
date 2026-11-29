import { ACADEMORIX_ROLES } from "@academorix/iam";
import { info, warn } from "encore.dev/log";

import type { AuthData } from "../../../../../lib/auth-data";
import { DEMO_ACCOUNTS } from "../../../../../lib/seed/demo-accounts";
import { breathe } from "../../../../../lib/seed/breathe";
import { buildDemoWorld, type DemoWorld } from "../../../../../lib/seed/demo-world";
import { REVIEW_ACCOUNTS, REVIEW_MAIL_DOMAIN } from "../../../../../lib/seed/review-world";
import { authAs, grant } from "../../../../../lib/synthetic-auth";

/*
 * What each demo-world area seed (tenancy/demo-world-*.ts) gets from the run
 * (tenancy/demo-run.ts). The area seeds call the owning services through `~encore/clients` only —
 * never another service's internals — as the callers built here (server-built AuthData, never
 * request input), with stable idempotency keys and an "already there?" check before each block,
 * so a second run creates no duplicates even after the 24h idempotency cache expired.
 */

export interface DemoSeedContext {
  tenantId: string;
  slug: string;
  /** The academy root's ltree path (`elite`, `ace`). */
  rootPath: string;
  /** The bootstrap caller: every role at the root (restricted roles included — medical, dsl). */
  owner: { authData: AuthData };
  /** A caller acting as a demo person (by sign-in email) holding `grants` ([role, scopePath]). */
  as(
    email: string,
    grants: readonly (readonly [role: string, scopePath: string])[],
  ): {
    authData: AuthData;
  };
  /** A demo person's user id (`usr_…`) by email, as the seed created it. */
  userId(email: string): string | undefined;
  /** A stable Idempotency-Key for `parts` in this tenant (≤128 characters). */
  key(...parts: string[]): string;
  /** The run's clock. */
  now: Date;
  /** The demo world built once for this step at `now` (building it is the heavy part). */
  world: DemoWorld;
  /** Beat the run's heartbeat (a no-op outside a chain step); `blockRunner` calls it per block. */
  beat(): Promise<void>;
}

export function demoSeedContext(opts: {
  tenantId: string;
  slug: string;
  rootPath: string;
  users: readonly { email: string; userId: string }[];
  now?: Date;
  /** The world built at `now`, shared by the step; built here when absent. */
  world?: DemoWorld;
  /** Beats the run's heartbeat (tenancy/demo-run-store.ts touchRun). */
  beat?: () => Promise<void>;
}): DemoSeedContext {
  const now = opts.now ?? new Date();
  const world = opts.world ?? buildDemoWorld(now);
  const byEmail = new Map(opts.users.map((u) => [u.email.toLowerCase(), u.userId]));
  // Display names as the people are called in the demo world ("Sara Al Mansoori"), so what a
  // demo person writes is signed with their name (services remember the caller's name).
  const names = new Map<string, string>(
    [...DEMO_ACCOUNTS, ...REVIEW_ACCOUNTS].map((d) => [d.email.toLowerCase(), d.name] as const),
  );
  for (const u of world.users) {
    const name = `${u.firstName} ${u.lastName}`;
    // The review academy (lib/seed/review-world.ts) keeps the local part under its own domain.
    for (const email of [u.email, `${u.email.split("@")[0]}@${REVIEW_MAIL_DOMAIN}`])
      if (!names.has(email.toLowerCase())) names.set(email.toLowerCase(), name);
  }
  return {
    tenantId: opts.tenantId,
    slug: opts.slug,
    rootPath: opts.rootPath,
    owner: {
      authData: authAs({
        tenantID: opts.tenantId,
        grants: Object.keys(ACADEMORIX_ROLES).map((r) => grant(r, opts.rootPath)),
        name: "Demo seed",
      }),
    },
    as(email, grants) {
      return {
        authData: authAs({
          tenantID: opts.tenantId,
          userID: byEmail.get(email.toLowerCase()),
          name: names.get(email.toLowerCase()) ?? email.split("@")[0] ?? "Demo user",
          grants: grants.map(([role, path]) => grant(role, path)),
        }),
      };
    },
    userId: (email) => byEmail.get(email.toLowerCase()),
    // Idempotency-Key charset is [A-Za-z0-9_.:-]: anything else (an email's "@") becomes "_".
    key: (...parts) =>
      `demo-${opts.tenantId.slice(4, 30)}-${parts.join("-")}`
        .replace(/[^A-Za-z0-9_.:-]/g, "_")
        .slice(0, 128),
    now,
    world,
    beat: opts.beat ?? (async () => {}),
  };
}

/** An area's seed: returns a one-line summary (counts), throws on a hard failure. */
export type DemoAreaSeed = (ctx: DemoSeedContext) => Promise<string>;

/** The longest one block may take; a stuck RPC then fails the block, not the whole step. */
export const BLOCK_TIMEOUT_MS = 120_000;

/**
 * The shared shape of an area seed's `block(name, fn)`: each block is timed and logged, beats
 * the run's heartbeat (so a long step is never read as a dead chain), is cut off after
 * BLOCK_TIMEOUT_MS ("<block>: timed out", recorded as a failure — the work behind it is not
 * cancelled, only no longer waited for) and is followed by `breathe()` (drain events, collect
 * garbage: the review seed's pacing). A failure is recorded and the area goes on.
 */
export function blockRunner(
  ctx: DemoSeedContext,
  area: string,
  opts: { format?: (name: string, result: string) => string; timeoutMs?: number } = {},
) {
  const failures: string[] = [];
  const done: string[] = [];
  const timeoutMs = opts.timeoutMs ?? BLOCK_TIMEOUT_MS;
  const block = async (name: string, fn: () => Promise<string | null>): Promise<void> => {
    const t0 = Date.now();
    let ok = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await ctx.beat().catch(() => {});
    try {
      const r = await Promise.race([
        fn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("timed out")), timeoutMs);
        }),
      ]);
      if (r) done.push(opts.format ? opts.format(name, r) : r);
    } catch (e) {
      ok = false;
      failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearTimeout(timer);
    }
    const ms = Date.now() - t0;
    (ok ? info : warn)("demo-world block", { area, block: name, ms, ok });
    await ctx.beat().catch(() => {});
    await breathe();
  };
  return { block, done, failures };
}
