/**
 * ACA-2769 (the account-deletion adversarial verify): a closed account answers to no credential,
 * whatever the revoked-before switch says (account-closed.ts, auth.ts `resolveAuth`):
 *
 *   - a JWT minted before the deletion request, and a session that survived it (the markers set
 *     with no stamp and no session deleted: what the switch being off in production leaves), are
 *     refused on the next request;
 *   - an erased account and an account merged into another are refused the same way;
 *   - another member's JWT works on;
 *   - a console handoff minted before the request opens no console session;
 *   - an answer is cached for at most five seconds.
 */

import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import {
  ACCOUNT_CLOSED_TTL_MS,
  accountClosed,
  forgetAccountClosed,
} from "../actions/account-closed";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { redeemHandoff } from "../../console/services/console-handoff-redeem.service";
import { db } from "../../../database/database";

// A throwaway credential minted per run: never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

const bearer = (t: string) => resolveAuth({ authorization: `Bearer ${t}` });

/** A verified member of `tenantId` with it active: its session token and a JWT minted from it. */
async function member(tag: string, tenantId: string) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Mona Guardian",
    password,
    givenName: "Mona",
    familyName: "Guardian",
  });
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", u.userId)}`;
  await identity.addMembership({
    userId: u.userId,
    tenantId,
    personas: ["family"],
    requireVerified: false,
  });
  const signedIn = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const switched = await identity.switchTenant(
    { idempotencyKey: idem(), tenantId },
    { authData: await bearer(signedIn) },
  );
  const token = switched.sessionToken ?? signedIn;
  const { token: jwt } = await getAuth().api.getToken({
    headers: new Headers({ authorization: `Bearer ${token}` }),
  });
  return { userId: u.userId, uuid: fromPublicId("user", u.userId), token, jwt };
}

describe("ACA-2769: a closed account answers to no credential", () => {
  let tenantId = "";

  beforeAll(async () => {
    ({ tenantId } = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Closed account group",
      slug: testSlug("acl"),
      name: "Closed account academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    }));
  });

  afterEach(() => forgetAccountClosed());

  it("a JWT and a session that outlived the deletion request are refused; another member's works on", async () => {
    const [m, other] = await Promise.all([
      member("acl-del", tenantId),
      member("acl-oth", tenantId),
    ]);
    expect((await bearer(m.jwt)).tenantID).toBe(tenantId);
    expect((await bearer(m.token)).tenantID).toBe(tenantId);
    // The marker alone: no revoked-before stamp, no session deleted (the switch off, or a race).
    await db.exec`UPDATE "user" SET "deletion_requested_at" = now() WHERE id = ${m.uuid}`;
    forgetAccountClosed();
    expect(await codeOf(bearer(m.jwt))).toBe("identity_session_ended");
    expect(await codeOf(bearer(m.token))).toBe("identity_session_ended");
    expect((await bearer(other.jwt)).userID).toBe(other.userId);
  });

  it("an erased account and an account merged into another are refused too", async () => {
    const [erased, merged, kept] = await Promise.all([
      member("acl-era", tenantId),
      member("acl-mrg", tenantId),
      member("acl-kpt", tenantId),
    ]);
    await db.exec`UPDATE "user" SET "erased_at" = now() WHERE id = ${erased.uuid}`;
    await db.exec`
      UPDATE "user" SET merged_into = ${kept.uuid}, merged_at = now() WHERE id = ${merged.uuid}`;
    forgetAccountClosed();
    expect(await codeOf(bearer(erased.jwt))).toBe("identity_session_ended");
    expect(await codeOf(bearer(merged.jwt))).toBe("identity_session_ended");
    expect((await bearer(kept.jwt)).userID).toBe(kept.userId);
  });

  it("a console handoff minted before the deletion request opens no console session", async () => {
    const m = await member("acl-hof", tenantId);
    const h = await identity.createConsoleHandoff({ authData: await bearer(m.token) });
    await db.exec`UPDATE "user" SET "deletion_requested_at" = now() WHERE id = ${m.uuid}`;
    expect(await redeemHandoff(h.token)).toBeNull();
    const made = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session"
       WHERE "userId" = ${m.uuid} AND "userAgent" = 'academorix-console-handoff'`;
    expect(made?.n).toBe(0);
  });

  it("an answer is cached for at most five seconds", async () => {
    const m = await member("acl-ttl", tenantId);
    forgetAccountClosed(); // member() signed in through the authHandler, which cached an answer
    const t0 = Date.now();
    expect(await accountClosed(m.uuid, t0)).toBe(false);
    await db.exec`UPDATE "user" SET "deletion_requested_at" = now() WHERE id = ${m.uuid}`;
    expect(await accountClosed(m.uuid, t0 + ACCOUNT_CLOSED_TTL_MS - 1)).toBe(false);
    expect(await accountClosed(m.uuid, t0 + ACCOUNT_CLOSED_TTL_MS)).toBe(true);
    // A user with no row is closed.
    expect(await accountClosed(randomUUID())).toBe(true);
  });
});
