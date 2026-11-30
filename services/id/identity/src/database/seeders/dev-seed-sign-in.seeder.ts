import { randomBytes } from "node:crypto";

import { hashClientHint } from "@academorix/audit";
import { toPublicId } from "@academorix/db";
import { normalizeEmail } from "@academorix/identity";
import type { BetterAuthPlugin } from "better-auth";
import { APIError as AuthAPIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { appMeta } from "encore.dev";
import { info } from "encore.dev/log";
import * as z from "zod";
import { tenancy } from "~encore/clients";

import { DEMO_ACCOUNTS } from "#lib/seed/demo-accounts";
import { systemAuditMessage } from "#lib/system-audit";
import { CF_ACCESS_JWT_HEADER, testEnvOnly, type TestEnvAccess } from "#lib/test-env-only";
import {
  auditRecorded,
  type AuditRecordedV1,
} from "../../../../../platform/audit/src/infra/topics";
import { handoffHash } from "../../modules/console/services/console-handoff-redeem.service";
import { db } from "../../infra/database";
import { activeMembershipsOf } from "../../modules/identity/services/membership-store.service";
import { authSecret } from "../../modules/identity/services/secrets.service";

/*
 * `POST /auth/dev/seed-sign-in` — Dev tools "Sign in now" on a TEST environment (owner, 26 Nov):
 * a seed account of the demo world signs in without its password, in a browser that already
 * passed Cloudflare Access. It mints a normal Better Auth session through the same adapter path as
 * a code sign-in (`internalAdapter.createSession` — the session hooks run: a deleted account is
 * refused, the sign-in is recorded — then `setSessionCookie`), so the console behaves exactly as
 * after a typed code.
 *
 * Refusals, in order:
 *   - not a test environment, or (outside a local run) no valid Access token for it
 *     (`testEnvOnly`, platform/service-kit/test-env-only.ts): `not_found`, as if the path did not exist. The plugin
 *     isn't even registered where the environment is refused (better-auth.ts), production included;
 *   - an address that is not a seed account (`DEMO_ACCOUNTS`, the seed's own list): refused
 *     whoever asks — a real account can never be entered without its credential;
 *   - a seed account the seed has not created here, or that belongs to no academy: refused;
 *   - a seed account that belongs to any academy the demo seed did not create (CTO ruling 27 Nov):
 *     refused with the same 403 as a non-seed address. Every one of its academies must be a demo
 *     academy of this database (`tenancy.demoTenantIds`: a demo-world slug carrying the seed's
 *     `demoWorld` flag), so an account someone registered with a seed address, or a seed account
 *     invited into a real academy, is never entered without its credential;
 *   - the audit entry can't be published: the session is deleted and the sign-in refused.
 *
 * Every use is audited as `auth.dev_sign_in` in each academy the account belongs to, with the
 * environment and a salted hash of the Access identity (the Access email, or a service token's
 * client id) — never the email itself, never a token.
 *
 * `handoff: true` (the staging console, whose Worker forwards this route from its own origin with
 * the Access token, apps/academorix/console/src/worker/dev-tools-proxy.ts): no cookie is set on that origin. The
 * answer carries a one-time console hand-off instead (`console_handoff_tokens`, 60 s, once, only
 * its SHA-256 stored), which the SPA redeems at the API's own host through the existing
 * `POST /auth/console-handoff/redeem` (console-handoff-redeem.ts), so the session cookie is set by
 * the API host, host-only as after a typed code.
 */

/** The Better Auth path (mounted under `/auth`). */
export const SEED_SIGN_IN_PATH = "/dev/seed-sign-in";

/** How long a seed sign-in's console hand-off may be redeemed (as "Open in console"). */
export const SEED_HANDOFF_TTL_MS = 60_000;

/**
 * A one-time console hand-off for a seed session just minted (`handoff: true`): redeemed once,
 * within 60 s, by `POST /auth/console-handoff/redeem`, which makes the browser's session (a child
 * of this one) in `tenantId`. Only the token's SHA-256 is stored; the token itself is returned.
 */
export async function seedHandoff(sessionId: string, tenantId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.exec`
    INSERT INTO console_handoff_tokens (token_hash, session_id, tenant_id, expires_at)
    VALUES (${handoffHash(token)}, ${sessionId}, ${tenantId},
      ${new Date(Date.now() + SEED_HANDOFF_TTL_MS)})`;
  return token;
}

const SEED_ACCOUNTS = new Map(DEMO_ACCOUNTS.map((a) => [normalizeEmail(a.email), a]));

/** Whether `email` is one of the seed's accounts (the only addresses this sign-in accepts). */
export function isSeedAccount(email: string): boolean {
  return SEED_ACCOUNTS.has(normalizeEmail(email ?? ""));
}

/**
 * The salted hash of an Access identity for the audit entry: the same shape as the audit log's
 * other client hints (`hashClientHint`, 32 hex), salted with this environment's auth secret (a
 * fixed salt only on a local run, where there is no Access identity anyway).
 */
export function accessIdentityHash(identity: string | null): string | null {
  if (!identity) return null;
  const salt = `auth.dev_sign_in\u0000${authSecret() ?? "academorix-local-audit-salt"}`;
  return hashClientHint(identity.trim().toLowerCase(), salt);
}

export type SeedSignInRefusal =
  | "not_seed_account"
  | "not_demo_academy"
  | "not_seeded"
  | "not_recorded";

export class SeedSignInRefused extends Error {
  constructor(readonly reason: SeedSignInRefusal) {
    super(reason);
    this.name = "SeedSignInRefused";
  }
}

/** The one adapter call this needs (Better Auth's `internalAdapter`). */
export interface SessionMinter {
  createSession(userId: string): Promise<{ id: string; token: string } | null | undefined>;
}

export interface SeedSignedIn {
  sessionId: string;
  token: string;
  /** The public user id (`usr_…`). */
  userId: string;
  /** The academies whose audit log has the entry. */
  tenantIds: string[];
}

interface Actor {
  userId: string;
  personId: string | null;
  name: string;
  role: string;
}

/** `auth.dev_sign_in` for one academy: ids, the environment and the hashed Access identity. */
export function devSignInAuditMessage(
  tenantId: string,
  actor: Actor,
  access: TestEnvAccess,
  sessionId: string,
): AuditRecordedV1 {
  const msg = systemAuditMessage(tenantId, "Dev tools", {
    action: "auth.dev_sign_in",
    scopePath: "root",
    target: { type: "user", id: actor.userId },
    changes: [
      { field: "environment", after: access.kind, class: "internal" },
      {
        field: "accessIdentityHash",
        after: accessIdentityHash(access.accessIdentity),
        class: "internal",
      },
    ],
    reason: "Dev tools sign-in on a test environment",
    dedupeKey: `auth.dev_sign_in:${sessionId}:${tenantId}`,
  });
  return { ...msg, actor: { ...actor, onBehalfOf: null } };
}

/** What the sign-in asks other services (tests pass their own). */
export interface SeedSignInDeps {
  /** The demo academies of this database; [] (refuse) when the seed policy answers no. */
  demoTenantIds?: () => Promise<readonly string[]>;
}

/** The demo seed's academies here, from tenancy; none when tenancy refuses or fails (fail closed). */
async function demoTenantIdsHere(): Promise<readonly string[]> {
  try {
    return (await tenancy.demoTenantIds()).tenantIds;
  } catch {
    return [];
  }
}

/** Whether every academy in `tenantIds` (at least one) is one of `demo`. */
export function onlyDemoAcademies(tenantIds: readonly string[], demo: readonly string[]): boolean {
  const known = new Set(demo);
  return tenantIds.length > 0 && tenantIds.every((t) => known.has(t));
}

/**
 * Signs a seed account in for a caller that passed `testEnvOnly` (the `access` it returned).
 * Throws `SeedSignInRefused` for anything else (see the header).
 */
export async function seedSignIn(
  access: TestEnvAccess,
  rawEmail: string,
  sessions: SessionMinter,
  deps: SeedSignInDeps = {},
): Promise<SeedSignedIn> {
  const email = normalizeEmail(rawEmail ?? "");
  const seed = SEED_ACCOUNTS.get(email);
  if (!seed) throw new SeedSignInRefused("not_seed_account");
  const user = await db.queryRow<{ id: string; name: string; personId: string | null }>`
    SELECT id, name, "personId" FROM "user" WHERE lower(email) = ${email}`;
  if (!user) throw new SeedSignInRefused("not_seeded");
  const userId = toPublicId("user", user.id);
  const tenantIds = [...new Set((await activeMembershipsOf(userId)).map((m) => m.tenantId))];
  if (tenantIds.length === 0) throw new SeedSignInRefused("not_seeded");
  const demo = await (deps.demoTenantIds ?? demoTenantIdsHere)().catch(() => []);
  if (!onlyDemoAcademies(tenantIds, demo)) throw new SeedSignInRefused("not_demo_academy");
  const session = await sessions.createSession(user.id).catch(() => null);
  if (!session) throw new SeedSignInRefused("not_recorded");
  const actor: Actor = {
    userId,
    personId: user.personId,
    name: user.name,
    role: seed.consoleRole ?? "member",
  };
  try {
    for (const tenantId of tenantIds)
      await auditRecorded.publish(devSignInAuditMessage(tenantId, actor, access, session.id));
  } catch {
    // Never leave a session the audit log doesn't know about.
    await db.exec`DELETE FROM "session" WHERE id = ${session.id}`;
    throw new SeedSignInRefused("not_recorded");
  }
  // Value-free: which environment, how many academies.
  info("seed account signed in from Dev tools", { env: access.kind, academies: tenantIds.length });
  return { sessionId: session.id, token: session.token, userId, tenantIds };
}

const REFUSALS: Record<
  SeedSignInRefusal,
  { status: "FORBIDDEN" | "NOT_FOUND"; code: string; message: string }
> = {
  not_seed_account: {
    status: "FORBIDDEN",
    code: "NOT_A_SEED_ACCOUNT",
    message: "only seed accounts can sign in from Dev tools",
  },
  // The same answer as a non-seed address: nothing says which academies the account is in.
  not_demo_academy: {
    status: "FORBIDDEN",
    code: "NOT_A_SEED_ACCOUNT",
    message: "only seed accounts can sign in from Dev tools",
  },
  not_seeded: {
    status: "NOT_FOUND",
    code: "SEED_ACCOUNT_NOT_SEEDED",
    message: "this seed account is not in this environment's database",
  },
  not_recorded: {
    status: "FORBIDDEN",
    code: "SEED_SIGN_IN_NOT_RECORDED",
    message: "the sign-in could not be recorded",
  },
};

const refusal = (reason: SeedSignInRefusal) => {
  const r = REFUSALS[reason];
  return new AuthAPIError(r.status, { code: r.code, message: r.message });
};

/** The Better Auth plugin (registered only where `testEnvAllowed` holds, better-auth.ts). */
export function devSeedSignInPlugin() {
  return {
    id: "dev-seed-sign-in",
    endpoints: {
      devSeedSignIn: createAuthEndpoint(
        SEED_SIGN_IN_PATH,
        {
          method: "POST",
          body: z.object({ email: z.string().max(320), handoff: z.boolean().optional() }),
        },
        async (c) => {
          const access = await testEnvOnly(
            appMeta().environment,
            c.headers?.get(CF_ACCESS_JWT_HEADER) ?? null,
          );
          if (!access) throw new AuthAPIError("NOT_FOUND", { message: "not found" });
          let out: SeedSignedIn;
          try {
            out = await seedSignIn(access, c.body.email, c.context.internalAdapter);
          } catch (e) {
            if (e instanceof SeedSignInRefused) throw refusal(e.reason);
            throw e;
          }
          if (c.body.handoff === true) {
            // Through the staging console's Worker: no cookie on that origin, a hand-off instead.
            const handoff = await seedHandoff(out.sessionId, out.tenantIds[0]!).catch(async () => {
              await db.exec`DELETE FROM "session" WHERE id = ${out.sessionId}`;
              return null;
            });
            if (!handoff) throw refusal("not_recorded");
            return c.json({ ok: true, userId: out.userId, handoff });
          }
          const found = await c.context.internalAdapter.findSession(out.token);
          if (!found) throw refusal("not_recorded");
          await setSessionCookie(c, found);
          return c.json({ ok: true, userId: out.userId });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
