import { normalizeEmail } from "@academorix/identity";
import { toPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import { info } from "encore.dev/log";

import { getAuth } from "./better-auth";
import { DEMO_ACCOUNTS } from "../../lib/seed/demo-accounts";
import { db } from "./db";
import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { coded } from "../../lib/errors";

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

interface DevSignInRequest {
  email: string;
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
    if (!devSignInAllowed(appMeta().environment))
      throw coded.notFound("identity_not_found", "not found");
    const email = normalizeEmail(req.email ?? "");
    const user = await db.queryRow<{ id: string }>`
      SELECT id FROM "user" WHERE lower(email) = ${email}`;
    if (!user)
      throw coded.notFound("identity_no_account_with_that_email", "no account with that email");
    const ctx = await getAuth().$context;
    const session = await ctx.internalAdapter.createSession(user.id);
    if (!session) throw APIError.internal("could not create a session");
    info("dev session minted", { emailDomain: email.split("@")[1] ?? "" });
    return { token: session.token, userId: toPublicId("user", user.id) };
  },
);

/*
 * `GET /dev/demo-accounts` — the dev seed's demo accounts (`POST /dev/seed`), for the sign-in
 * screens' "demo accounts" list against a local backend. Same guard as `/dev/sign-in`: outside
 * Encore's local cloud (development / test) it answers `not_found`. Only accounts the seed
 * actually created in this database are listed, so a fresh database answers an empty list.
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
  // Public on purpose: the sign-in screen reads it before anyone is signed in. Outside local it is a 404.
  { expose: true, auth: false, method: "GET", path: "/dev/demo-accounts" },
  async (): Promise<DemoAccountsResponse> => {
    if (!devSignInAllowed(appMeta().environment))
      throw coded.notFound("identity_not_found", "not found");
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
