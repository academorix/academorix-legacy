import { normalizeEmail } from "@academorix/identity";
import { toPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import log from "encore.dev/log";

import { getAuth } from "./better-auth";
import { db } from "./db";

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

export interface EncoreEnvironment {
  type: string;
  cloud: string;
}

/** Whether this environment may mint dev sessions: local cloud + development / test only. */
export function devSignInAllowed(env: EncoreEnvironment): boolean {
  return env.cloud === "local" && (env.type === "development" || env.type === "test");
}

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
  { expose: true, auth: false, method: "POST", path: "/dev/sign-in" },
  async (req: DevSignInRequest): Promise<DevSignInResult> => {
    if (!devSignInAllowed(appMeta().environment)) throw APIError.notFound("not found");
    const email = normalizeEmail(req.email ?? "");
    const user = await db.queryRow<{ id: string }>`
      SELECT id FROM "user" WHERE lower(email) = ${email}`;
    if (!user) throw APIError.notFound("no account with that email");
    const ctx = await getAuth().$context;
    const session = await ctx.internalAdapter.createSession(user.id);
    if (!session) throw APIError.internal("could not create a session");
    log.info("dev session minted", { emailDomain: email.split("@")[1] ?? "" });
    return { token: session.token, userId: toPublicId("user", user.id) };
  },
);
