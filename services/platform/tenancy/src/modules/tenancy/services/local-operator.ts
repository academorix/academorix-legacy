import { appMeta } from "encore.dev";
import { identity, support } from "~encore/clients";

import { coded } from "../../../../../../lib/errors";
import { openDevSeedAllowed } from "../../../../../../lib/seed/policy";
import { PREVIEW_OPERATOR } from "../../../../../../lib/seed/preview-operator";

/*
 * The local operator: with the open dev seed (`POST /dev/seed`, local `encore run` only) the same
 * operator account the previews use is put on the support roster, so Ops can be looked at in a
 * browser without touching the database. It has no password (a local tool signs in with
 * `POST /dev/sign-in { email, secondFactor: true }`) and it is not one of the demo world's console
 * personas: an operator session cannot use console endpoints. Never staging, production or a
 * preview (those use tenancy/preview-seed.ts, or no operator at all).
 */

/** Create (or find) the local operator account and put it on the roster; idempotent. */
export async function seedLocalOperator(): Promise<{ email: string; userId: string }> {
  if (!openDevSeedAllowed(appMeta().environment))
    throw coded.notFound("tenancy_not_found", "not found");
  const account = await identity.ensureDemoAccount({
    email: PREVIEW_OPERATOR.email,
    name: PREVIEW_OPERATOR.name,
    givenName: PREVIEW_OPERATOR.givenName,
    familyName: PREVIEW_OPERATOR.familyName,
    password: null,
    useDemoPasswordSecret: false,
  });
  await support.ensurePreviewOperator({ userId: account.userId });
  return { email: PREVIEW_OPERATOR.email, userId: account.userId };
}
