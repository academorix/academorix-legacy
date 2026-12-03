import { normalizeEmail } from "@academorix/identity";
import { toPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import { info } from "encore.dev/log";

import { getAuth } from "../services/better-auth.service";
import { DEMO_ACCOUNTS } from "#lib/seed/demo-accounts";
import { db } from "../../../infra/database";
import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { requestAccessJwt, testEnvOnly } from "#lib/test-env-only";
import { coded } from "#lib/errors";

/*
 * `POST /dev/sign-in` — a Better Auth session for a seeded account without its password, for
 * the local smoke test (`pnpm --filter @academorix/api smoke:http`) and local tooling when
 * ACADEMORIX_DEMO_PASSWORD isn't in the shell (demo accounts are then passwordless).
 *
 * LOCAL ONLY. `devSignInAllowed` admits exactly Encore's local cloud running a development
 * (`encore run`) or test (`encore test`) environment; every other environment — production,
 * a cloud dev env, an ephemeral preview — answers `not_found`, as if the path didn't exist.
 * The guard is a pure function with its own test (`dev-sign-in.test.ts`).
 *
 * The session is a normal Better Auth session (bearer token), so everything downstream — the
 * authHandler, switch-tenant, grants — runs exactly as after a password sign-in.
 */

export type { EncoreEnvironment } from "@academorix/backend-kit/dev-only";

/** Whether this environment may mint dev sessions: local cloud + development / test only. */
export const devSignInAllowed = localDevOnly;

/*
 * Test world for row 20.7 (money moments need an enrolled second factor, platform/service-kit/step-up.ts): the
 * seeded staff have no passkey or authenticator, so a local tool that exports or reads payouts
 * asks for a session that counts as signed in with one (`secondFactor: true`). The session is
 * stamped `secondFactor = "totp"` only — never `secondFactorAt`, so the fresh step-up a
 * destructive action needs (`requireFreshSecondFactor`) is still asked for. Outside Encore's
 * local cloud (development / test) this answers null and the endpoint itself is `not_found`;
 * the production rule is untouched.
 */
export function devSessionFactor(
  env: { cloud: string; type: string },
  asked: boolean | undefined,
): "totp" | null {
  return asked === true && devSignInAllowed(env) ? "totp" : null;
}

/*
 * Local test world for the Operator Console's step-up writes (the website words, templates and
 * policy templates need "a second factor proved in the last few minutes"): the seeded operators
 * have no authenticator to prove it with, so a local tool may ask for a session whose factor was
 * just proved (`freshSecondFactor: true`, which also implies `secondFactor`). Off unless asked, and
 * `null` outside Encore's local cloud, where the endpoint itself is `not_found`. The default
 * session is unchanged: it still has no `secondFactorAt`, so a step-up is still demanded.
 */
export function devSessionFreshFactor(
  env: { cloud: string; type: string },
  asked: boolean | undefined,
): boolean {
  return asked === true && devSignInAllowed(env);
}

interface DevSignInRequest {
  email: string;
  /** Local only: the session counts as signed in with a second factor (see devSessionFactor). */
  secondFactor?: boolean;
  /** Local only: the second factor was proved just now, so a step-up passes (see devSessionFreshFactor). */
  freshSecondFactor?: boolean;
  /**
   * Local only: the session counts as made with this method (sign-in by realm: an authority host
   * accepts `passkey` or `sso` only), so end-to-end tests reach a realm host without a real
   * passkey ceremony or identity provider. `passkey` also stamps a passkey second factor.
   */
  method?: "passkey" | "sso";
}

interface DevSignInResult {
  /** The Better Auth session token — use it as `Authorization: Bearer <token>`. */
  token: string;
  userId: string;
}

export const devSignIn = api(
  // Public on purpose: it is how a local tool gets a session. Outside local it is a 404.
  { expose: true, auth: false, method: "POST", path: "/dev/sign-in", sensitive: true },
  async (req: DevSignInRequest): Promise<DevSignInResult> => {
    const env = appMeta().environment;
    if (!devSignInAllowed(env)) throw coded.notFound("identity_not_found", "not found");
    const email = normalizeEmail(req.email ?? "");
    const user = await db.queryRow<{ id: string }>`
      SELECT id FROM "user" WHERE lower(email) = ${email}`;
    if (!user)
      throw coded.notFound("identity_no_account_with_that_email", "no account with that email");
    const ctx = await getAuth().$context;
    const session = await ctx.internalAdapter.createSession(user.id);
    if (!session) throw APIError.internal("could not create a session");
    const fresh = devSessionFreshFactor(env, req.freshSecondFactor);
    const factor = devSessionFactor(env, req.secondFactor || fresh);
    // After the create hook, which stamps the factor of the endpoint that made the session (none).
    if (factor)
      await db.exec`UPDATE session SET "secondFactor" = ${factor} WHERE id = ${session.id}`;
    if (fresh) await db.exec`UPDATE session SET "secondFactorAt" = now() WHERE id = ${session.id}`;
    // Sign-in by realm: the method a realm host checks (local / test only, like everything here).
    if (req.method === "passkey")
      await db.exec`
        UPDATE session SET "signInMethod" = 'passkey', "secondFactor" = 'passkey', "secondFactorAt" = now()
        WHERE id = ${session.id}`;
    else if (req.method === "sso")
      await db.exec`
        UPDATE session SET "signInMethod" = 'sso', "providerMfa" = true WHERE id = ${session.id}`;
    info("dev session minted", { emailDomain: email.split("@")[1] ?? "", factor: !!factor, fresh });
    return { token: session.token, userId: toPublicId("user", user.id) };
  },
);

/*
 * `GET /dev/demo-accounts` — the seed's demo accounts, for the Dev tools drawer's seed account
 * list on a local backend AND on the test environments (dev, previews, staging-aws; owner,
 * 26 Nov; AWS only since ACA-3083). Guard: `testEnvOnly` (platform/service-kit/test-env-only.ts) — Encore's own
 * environment, and outside a local run a valid Cloudflare Access token
 * (`Cf-Access-Jwt-Assertion`, read from the request header, never a body field). Production and
 * a missing / invalid token answer `not_found`. Only accounts the seed actually created in this
 * database are listed, so a fresh database answers an empty list.
 */

interface DemoAccountWire {
  email: string;
  name: string;
  description: string;
  personas: string[];
  /** Academy staff who use the web console; null for app-only accounts. */
  consoleRole: string | null;
}

interface DemoAccountsResponse {
  accounts: DemoAccountWire[];
}

export const demoAccounts = api(
  // Public on purpose: the sign-in screen reads it before anyone is signed in. Behind Access
  // outside local; production and anything without a valid Access token get a 404.
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/dev/demo-accounts" },
  async (): Promise<DemoAccountsResponse> => {
    const access = await testEnvOnly(appMeta().environment, requestAccessJwt());
    if (!access) throw coded.notFound("identity_not_found", "not found");
    const seeded = DEMO_ACCOUNTS;
    const emails = seeded.map((a) => normalizeEmail(a.email));
    const rows = await db.rawQueryAll<{ email: string }>(
      `SELECT lower(email) AS email FROM "user" WHERE lower(email) = ANY($1::text[])`,
      emails,
    );
    const present = new Set(rows.map((r) => r.email));
    return {
      accounts: seeded
        .filter((a) => present.has(normalizeEmail(a.email)))
        .map((a) => ({
          email: normalizeEmail(a.email),
          name: a.name,
          description: a.description,
          personas: [...a.personas],
          consoleRole: a.consoleRole ?? null,
        })),
    };
  },
);
