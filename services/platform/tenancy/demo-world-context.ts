import { ACADEMORIX_ROLES } from "@academorix/access";

import type { AuthData } from "../../lib/auth-data";
import { DEMO_ACCOUNTS } from "../../lib/seed/demo-accounts";
import { buildDemoWorld } from "../../lib/seed/demo-world";
import { REVIEW_ACCOUNTS, REVIEW_MAIL_DOMAIN } from "../../lib/seed/review-world";
import { authAs, grant } from "../../lib/synthetic-auth";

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
}

export function demoSeedContext(opts: {
  tenantId: string;
  slug: string;
  rootPath: string;
  users: readonly { email: string; userId: string }[];
  now?: Date;
}): DemoSeedContext {
  const byEmail = new Map(opts.users.map((u) => [u.email.toLowerCase(), u.userId]));
  // Display names as the people are called in the demo world ("Sara Al Mansoori"), so what a
  // demo person writes is signed with their name (services remember the caller's name).
  const names = new Map<string, string>(
    [...DEMO_ACCOUNTS, ...REVIEW_ACCOUNTS].map((d) => [d.email.toLowerCase(), d.name] as const),
  );
  for (const u of buildDemoWorld(opts.now).users) {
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
    now: opts.now ?? new Date(),
  };
}

/** An area's seed: returns a one-line summary (counts), throws on a hard failure. */
export type DemoAreaSeed = (ctx: DemoSeedContext) => Promise<string>;
