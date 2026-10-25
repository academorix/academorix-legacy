import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError, type Header } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { symmetricEncrypt } from "better-auth/crypto";
import { support } from "~encore/clients";

import { hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";
import { QA_OPERATOR_ACCOUNT } from "../../lib/seed/demo-accounts";
import { opsKeyMatches } from "../../lib/seed/ops-key";
import { seedAllowed } from "../../lib/seed/policy";
import { getAuth } from "./better-auth";
import { signupAttempts } from "./cache";
import { db } from "./db";
import { ensureDemoAccount } from "./demo-accounts";

/*
 * The staging QA operator (owner decision 2026-10-25): `POST /ops/qa-operator` creates (or
 * refreshes) `qa.operator@elite.academy` with the `DemoAccountPassword`, enrols two-step
 * verification from the TOTP secret in the body, and puts the account on the operator roster
 * (support, verification_review, releases — never roster). Run by
 * `tools/scripts/qa-operator.sh <env>`, which reads the secret from Infisical
 * (`QaOperatorTotpSecret`, /services/backend) and sends it on stdin — never a file or an argument.
 *
 * Guarded like `/ops/seed-demo`: the seed policy (never production, in code), a per-IP limit,
 * then `X-Seed-Key` in constant time; every refusal answers not_found. The TOTP secret is never
 * logged, stored in clear or returned. Better Auth's TOTP key is the secret's UTF-8 bytes: an
 * authenticator (or a QA script) uses base32(secret) as its key, 6 digits, 30 s.
 */

const seedKeySecret = secret("SeedKey");
const RULE: RateLimitRule = { bucket: "ops-qa-operator-ip", max: 10, windowMs: 15 * 60_000 };

interface QaOperatorRequest {
  seedKey?: Header<"X-Seed-Key">;
  /** The `QaOperatorTotpSecret` value (16–128 characters). */
  totpSecret: string;
}

export const qaOperator = api(
  { expose: true, auth: false, method: "POST", path: "/ops/qa-operator", sensitive: true },
  async (
    req: QaOperatorRequest,
  ): Promise<{ userId: string; totp: true; capabilities: string[] }> => {
    if (!seedAllowed(appMeta().environment, "demo")) throw APIError.notFound("not found");
    await hitIp(signupAttempts, RULE);
    if (!opsKeyMatches(req.seedKey, readAppSecret(seedKeySecret)))
      throw APIError.notFound("not found");
    const totp = (req.totpSecret ?? "").trim();
    if (totp.length < 16 || totp.length > 128)
      throw APIError.invalidArgument("the TOTP secret must be 16 to 128 characters");

    const account = await ensureDemoAccount({
      email: QA_OPERATOR_ACCOUNT.email,
      name: QA_OPERATOR_ACCOUNT.name,
      givenName: QA_OPERATOR_ACCOUNT.givenName,
      familyName: QA_OPERATOR_ACCOUNT.familyName,
      password: null,
      useDemoPasswordSecret: true,
    });
    const uuid = fromPublicId("user", account.userId);
    const key = (await getAuth().$context).secretConfig;
    const encrypted = await symmetricEncrypt({ key, data: totp });
    // Backup codes nobody knows: the QA operator signs in with the TOTP only.
    const backup = JSON.stringify(Array.from({ length: 10 }, () => randomBytes(8).toString("hex")));
    await db.exec`DELETE FROM "twoFactor" WHERE "userId" = ${uuid}`;
    await db.exec`INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified)
                  VALUES (${randomBytes(16).toString("hex")}, ${encrypted}, ${backup}, ${uuid}, true)`;
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
    const r = await support.seedQaOperator({
      userId: account.userId,
      name: QA_OPERATOR_ACCOUNT.name,
    });
    return { userId: account.userId, totp: true, capabilities: r.capabilities };
  },
);
