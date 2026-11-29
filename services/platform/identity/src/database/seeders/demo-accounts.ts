import { normalizeEmail } from "@academorix/identity";
import { newPublicId, toPublicId, uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { appMeta } from "encore.dev";

import { fakesAllowed } from "../../../../../lib/provider-mode";
import { DEMO_ACCOUNTS } from "../../../../../lib/seed/demo-accounts";
import { PREVIEW_OPERATOR } from "../../../../../lib/seed/preview-operator";
import {
  openDevSeedAllowed,
  reviewSeedAllowed,
  seedAllowed,
  type SeedEnvironment,
} from "../../../../../lib/seed/policy";
import { isReviewAccountEmail } from "../../../../../lib/seed/review-world";
import { coded, guard } from "../../../../../lib/errors";
import { getAuth } from "../../modules/identity/services/better-auth";
import { db } from "../../infra/database";
import { PersonRow } from "../entities/entities";
import { getOrm } from "../orm";
import { demoAccountPassword } from "../../modules/identity/services/secrets";

/*
 * The demo world's sign-in accounts (services/lib/seed/demo-accounts.ts), for the seed only —
 * private endpoints, refused (not_found) wherever the seed policy forbids demo data, so never in
 * production. Only addresses of the demo world are accepted: these endpoints can't touch, set a
 * password on, or delete any other account.
 *
 * `ensureDemoAccount` creates the account if it is missing (email verified, a person record) and
 * sets its email + password credential. The password is either the one a local developer passed
 * to `POST /dev/seed`, or — staging — the `DemoAccountPassword` secret, read here and nowhere
 * else so it never crosses a service boundary. Nothing sends an email: the account is inserted
 * directly rather than through Better Auth's sign-up (which mails a verification link), so the
 * demo addresses never receive mail from the seed. The password is never logged or returned.
 *
 * A reset empties identity entirely (`purgeAll`, identity/demo-purge.ts) before reseeding.
 *
 * The App Store review academy (services/lib/seed/review-world.ts) is the one exception that
 * reaches production: its two addresses (`review@…`, `review-coach@…`) are accepted wherever
 * `reviewSeedAllowed` holds — production included — and nothing else is, there.
 */

const SIGN_IN_EMAILS = new Set(DEMO_ACCOUNTS.map((a) => normalizeEmail(a.email)));

/** Whether `email` may be created / given the demo password in this environment. */
export function demoAccountAllowed(
  email: string,
  env: SeedEnvironment = appMeta().environment,
): boolean {
  if (SIGN_IN_EMAILS.has(email)) return seedAllowed(env, "demo");
  // The preview operator (row 14.25): previews (and `encore test`), and a local `encore run` (the
  // local dev seed adds it so Ops can be looked at without touching the database).
  if (email === PREVIEW_OPERATOR.email) return fakesAllowed(env) || openDevSeedAllowed(env);
  return isReviewAccountEmail(email) && reviewSeedAllowed(env);
}

interface EnsureDemoAccountRequest {
  email: string;
  name: string;
  givenName: string;
  familyName: string;
  /** A local developer's choice (12–128 characters), or null. Ignored when the secret is used. */
  password: string | null;
  /** Use the `DemoAccountPassword` secret (the staging seed). */
  useDemoPasswordSecret: boolean;
}

interface EnsureDemoAccountResponse {
  userId: string;
  personId: string;
  created: boolean;
  /** Whether the account has the email + password credential after this call. */
  passwordSet: boolean;
  /** The stored credential already matched: nothing was hashed or written. */
  passwordUnchanged: boolean;
}

export const ensureDemoAccount = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/identity/demo/accounts",
    sensitive: true,
  },
  async (req: EnsureDemoAccountRequest): Promise<EnsureDemoAccountResponse> =>
    guard(async () => {
      const email = normalizeEmail(req.email);
      if (!reviewSeedAllowed(appMeta().environment))
        throw coded.notFound("identity_not_found", "not found");
      if (!demoAccountAllowed(email))
        throw coded.invalidArgument(
          "identity_not_address_of_demo_world",
          "not an address of the demo world",
        );
      const password = req.useDemoPasswordSecret ? demoAccountPassword() : req.password;
      if (password != null && (password.length < 12 || password.length > 128))
        throw coded.invalidArgument(
          "identity_demo_password_must_be_12",
          "the demo password must be 12 to 128 characters",
        );

      let created = false;
      const found = await db.queryRow<{ id: string; personId: string | null }>`
        SELECT id, "personId" FROM "user" WHERE email = ${email}`;
      let uuid = found?.id;
      if (!uuid) {
        uuid = uuidv7();
        created = true;
        await db.exec`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
                      VALUES (${uuid}, ${req.name}, ${email}, true, now(), now())`;
      }
      let personId = found?.personId ?? null;
      if (!personId) {
        const orm = await getOrm();
        const person = await orm.em.fork().transactional(async (em) => {
          const p = em.create(PersonRow, {
            id: newPublicId("person"),
            givenName: req.givenName,
            familyName: req.familyName,
            createdAt: new Date(),
          });
          await em.flush();
          return p;
        });
        personId = person.id;
      }
      await db.exec`UPDATE "user" SET "emailVerified" = true, "personId" = ${personId}
                    WHERE id = ${uuid}`;

      let passwordSet = false;
      let passwordUnchanged = false;
      if (password) {
        const ctx = await getAuth().$context;
        const accounts = await ctx.internalAdapter.findAccounts(uuid);
        const credential = accounts.find((a) => a.providerId === "credential");
        // A refresh keeps a credential that already matches: no new hash, no write.
        if (
          credential?.password &&
          (await ctx.password.verify({ hash: credential.password, password }))
        )
          passwordUnchanged = true;
        else if (credential)
          await ctx.internalAdapter.updatePassword(uuid, await ctx.password.hash(password));
        else
          await ctx.internalAdapter.linkAccount({
            userId: uuid,
            providerId: "credential",
            accountId: uuid,
            password: await ctx.password.hash(password),
          });
        passwordSet = true;
      } else if (req.useDemoPasswordSecret) {
        // Names only — never the value.
        warn(
          "DemoAccountPassword is not set (or under 12 characters): demo account left passwordless",
          {
            emailDomain: email.split("@")[1] ?? "",
          },
        );
      }
      return {
        userId: toPublicId("user", uuid),
        personId,
        created,
        passwordSet,
        passwordUnchanged,
      };
    }),
);
