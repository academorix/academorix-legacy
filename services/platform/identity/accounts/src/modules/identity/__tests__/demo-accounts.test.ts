import { randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import { testSlug } from "#lib/testing";

import { PREVIEW_OPERATOR } from "#lib/seed/preview-operator";
import { getAuth } from "../services/better-auth.service";
import { demoAccountAllowed } from "../../../database/seeders/demo-accounts.seeder";
import { db } from "../../../infra/database";
import { withUser } from "../services/membership-store.service";

/*
 * The demo accounts' credential (identity/demo-accounts.ts): only demo-world addresses, an email
 * + password account with a verified address, the password reset on every run, nothing mailed.
 * Tests hold no secret: `DemoAccountPassword` is unset here, so the secret path leaves the
 * account as it is. The password used below is generated per run, never a literal.
 */

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const MAYA = {
  email: "maya@elite.academy",
  name: "Maya Khoury",
  givenName: "Maya",
  familyName: "Khoury",
};

const signIn = async (email: string, password: string) =>
  code(getAuth().api.signInEmail({ body: { email, password } }));

describe("the operator account (preview, and a local run for the dev seed)", () => {
  const env = (name: string, type: string, cloud: string) => ({ name, type, cloud });
  it("is admitted in previews and a local run, never staging or production", () => {
    const op = PREVIEW_OPERATOR.email;
    expect(demoAccountAllowed(op, env("pr-1", "ephemeral", "aws"))).toBe(true);
    expect(demoAccountAllowed(op, env("local", "development", "local"))).toBe(true);
    expect(demoAccountAllowed(op, env("staging", "development", "aws"))).toBe(false);
    expect(demoAccountAllowed(op, env("production", "production", "aws"))).toBe(false);
    // A cloud "development" environment is on the internet: the open seed is not allowed there.
    expect(demoAccountAllowed(op, env("dev-shared", "development", "aws"))).toBe(false);
  });
});

describe("ensureDemoAccount", () => {
  it("refuses any address outside the demo world", async () => {
    expect(
      await code(
        identity.ensureDemoAccount({
          email: "someone@example.com",
          name: "Some One",
          givenName: "Some",
          familyName: "One",
          password: null,
          useDemoPasswordSecret: true,
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("creates a verified email + password account and resets the password on every run", async () => {
    const first = `demo-${randomUUID()}`;
    const r = await identity.ensureDemoAccount({
      ...MAYA,
      password: first,
      useDemoPasswordSecret: false,
    });
    expect(r.passwordSet).toBe(true);
    const row = await db.queryRow<{ emailVerified: boolean; personId: string | null }>`
      SELECT "emailVerified", "personId" FROM "user" WHERE email = ${MAYA.email}`;
    expect(row).toMatchObject({ emailVerified: true });
    expect(row?.personId).toBeTruthy();
    expect(await signIn(MAYA.email, first)).toBe("ok");

    const second = `demo-${randomUUID()}`;
    const again = await identity.ensureDemoAccount({
      ...MAYA,
      password: second,
      useDemoPasswordSecret: false,
    });
    expect(again).toMatchObject({
      userId: r.userId,
      personId: r.personId,
      created: false,
      passwordUnchanged: false,
    });
    expect(await signIn(MAYA.email, second)).toBe("ok");
    expect(await signIn(MAYA.email, first)).not.toBe("ok");

    // The same password again (a review refresh): the credential is kept as it is.
    const hashBefore = await db.queryRow<{ password: string }>`
      SELECT a.password FROM account a JOIN "user" u ON u.id = a."userId"
      WHERE u.email = ${MAYA.email} AND a."providerId" = 'credential'`;
    const same = await identity.ensureDemoAccount({
      ...MAYA,
      password: second,
      useDemoPasswordSecret: false,
    });
    expect(same).toMatchObject({ passwordSet: true, passwordUnchanged: true });
    const hashAfter = await db.queryRow<{ password: string }>`
      SELECT a.password FROM account a JOIN "user" u ON u.id = a."userId"
      WHERE u.email = ${MAYA.email} AND a."providerId" = 'credential'`;
    expect(hashAfter?.password).toBe(hashBefore?.password);
    expect(await signIn(MAYA.email, second)).toBe("ok");
  });

  it("with the secret unset, keeps the account and sets no password", async () => {
    const r = await identity.ensureDemoAccount({
      ...MAYA,
      password: null,
      useDemoPasswordSecret: true,
    });
    expect(r).toMatchObject({ created: false, passwordSet: false });
  });

  it("rejects a too-short password", async () => {
    expect(
      await code(
        identity.ensureDemoAccount({ ...MAYA, password: "short", useDemoPasswordSecret: false }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("seed: restartFactorGrace on addMembership (BL 3.1)", () => {
  // memberships is under FORCE row level security: read and write it as the member, the way
  // graceStart does. user_id and tenant_id are uuid columns; the API ids are public ids.
  const graceOf = (userId: string, tenantId: string) =>
    withUser(userId, async (em) => {
      const rows = await em.execute<{ at: Date | null }[]>(
        `SELECT factor_grace_started_at AS at FROM memberships
         WHERE user_id = ?::uuid AND tenant_id = ?::uuid`,
        [fromPublicId("user", userId), fromPublicId("tenant", tenantId)],
      );
      return (rows as { at: Date | null }[])[0]?.at ?? null;
    });
  const setGrace = (userId: string, tenantId: string, at: string) =>
    withUser(userId, (em) =>
      em.execute(
        `UPDATE memberships SET factor_grace_started_at = ?::timestamptz
         WHERE user_id = ?::uuid AND tenant_id = ?::uuid`,
        [at, fromPublicId("user", userId), fromPublicId("tenant", tenantId)],
      ),
    );

  it("restarts the grace period of a demo-world account, and of nobody else", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Grace group",
      slug: testSlug("grace"),
      name: "Grace academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const maya = await identity.ensureDemoAccount({
      ...MAYA,
      password: null,
      useDemoPasswordSecret: false,
    });
    const other = await identity.createUser({
      email: `${testSlug("grace")}@example.test`,
      name: "Not Demo",
      password: null,
      givenName: "Not",
      familyName: "Demo",
    });
    const join = (userId: string, restartFactorGrace: boolean) =>
      identity.addMembership({
        userId,
        tenantId: t.tenantId,
        personas: [],
        requireVerified: false,
        restartFactorGrace,
      });
    await join(maya.userId, false);
    await join(other.userId, false);
    const stale = "2020-01-01T00:00:00Z";
    await setGrace(maya.userId, t.tenantId, stale);
    await setGrace(other.userId, t.tenantId, stale);

    await join(maya.userId, true);
    await join(other.userId, true);
    expect(await graceOf(maya.userId, t.tenantId)).toBeNull();
    expect(await graceOf(other.userId, t.tenantId)).not.toBeNull();
  });
});
