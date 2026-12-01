import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { idem, outcomeOf, testSlug } from "../../../../../../platform/service-kit/testing";
import {
  overrideEmailSender,
  type EmailInput,
} from "../../../../../../platform/notifications/src/modules/notifications/services/channels.service";
import { accountChangesGate } from "../actions/account-changes-flag";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";

/*
 * ACA-2771: change password (`POST /identity/me/password`). Written for `encore test` (not run on the
 * box). Covers: the current password is required and checked (a wrong one refused and counted); the
 * one password rule (too short, too common); "Sign out other devices" on by default ends every other
 * session and keeps this one, and off keeps them; a passwordless account sets its first password
 * only after a fresh second step; the change is told (the security email, the event); refusals: a
 * support session, an API key, the flag off; a replay changes nothing twice.
 */

const password = randomBytes(18).toString("base64url");
const NEXT = `${randomBytes(18).toString("base64url")}-Next`;

const sent: EmailInput[] = [];
beforeEach(() => {
  sent.length = 0;
  overrideEmailSender(async (i) => {
    sent.push(i);
    return { status: "sent", providerRef: "re_test" };
  });
  accountChangesGate.flag = async () => true;
});
afterEach(() => overrideEmailSender(null));

interface Person {
  userId: string;
  uuid: string;
  email: string;
  token: string;
  auth: () => Promise<AuthData>;
}

async function person(label: string, withPassword = true): Promise<Person> {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Omar Password",
    password,
    givenName: "Omar",
    familyName: "Password",
  });
  const uuid = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${uuid}`;
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  if (!withPassword)
    await db.exec`UPDATE account SET password = NULL WHERE "userId" = ${uuid} AND "providerId" = 'credential'`;
  return {
    userId: u.userId,
    uuid,
    email,
    token,
    auth: () => resolveAuth({ authorization: `Bearer ${token}` }),
  };
}

const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date().toISOString(),
});

const change = (
  who: AuthData,
  body: { currentPassword?: string; newPassword: string; signOutOtherDevices?: boolean },
  idempotencyKey = idem(),
) => identity.changeMyPassword({ idempotencyKey, ...body }, { authData: who });

const sessionsOf = async (uuid: string) =>
  (
    await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uuid}`
  )?.n ?? 0;

async function signsIn(email: string, pw: string): Promise<boolean> {
  try {
    await getAuth().api.signInEmail({ body: { email, password: pw } });
    return true;
  } catch {
    return false;
  }
}

describe("change password", () => {
  it("needs the current password and refuses a wrong one", async () => {
    const p = await person("pw-current");
    expect(await outcomeOf(change(await p.auth(), { newPassword: NEXT }))).toBe(
      "identity_current_password_required",
    );
    expect(
      await outcomeOf(
        change(await p.auth(), { currentPassword: "not-it-at-all", newPassword: NEXT }),
      ),
    ).toBe("identity_wrong_password");
    expect(await signsIn(p.email, password)).toBe(true);
    const refused = await db.queryAll<{ id: string }>`
      SELECT id::text AS id FROM security_events WHERE action = 'password.change_refused' AND actor_id = ${p.userId}`;
    expect(refused).toHaveLength(1);
  });

  it("applies the password rule: too short and too common are refused with their own codes", async () => {
    const p = await person("pw-rule");
    expect(
      await outcomeOf(change(await p.auth(), { currentPassword: password, newPassword: "short" })),
    ).toBe("identity_password_too_short");
    expect(
      await outcomeOf(
        change(await p.auth(), { currentPassword: password, newPassword: "qwertyuiop" }),
      ),
    ).toBe("identity_password_too_common");
  });

  it("signs every other device out by default and keeps this one; the change is told", async () => {
    const p = await person("pw-default");
    await getAuth().api.signInEmail({ body: { email: p.email, password } });
    await getAuth().api.signInEmail({ body: { email: p.email, password } });
    expect(await sessionsOf(p.uuid)).toBe(3);
    const r = await change(await p.auth(), { currentPassword: password, newPassword: NEXT });
    expect(r).toEqual({ signedOutOthers: 2, firstPassword: false });
    expect(await sessionsOf(p.uuid)).toBe(1);
    expect(await outcomeOf(p.auth())).toBe("ok");
    expect(await signsIn(p.email, NEXT)).toBe(true);
    expect(await signsIn(p.email, password)).toBe(false);
    expect(sent.filter((m) => m.to === p.email)).toHaveLength(1);
    const told = await db.queryAll<{ id: string }>`
      SELECT id::text AS id FROM security_events WHERE action = 'password.changed' AND actor_id = ${p.userId}`;
    expect(told).toHaveLength(1);
  });

  it("keeps the other devices when the person turns it off", async () => {
    const p = await person("pw-keep");
    await getAuth().api.signInEmail({ body: { email: p.email, password } });
    const r = await change(await p.auth(), {
      currentPassword: password,
      newPassword: NEXT,
      signOutOtherDevices: false,
    });
    expect(r.signedOutOthers).toBe(0);
    expect(await sessionsOf(p.uuid)).toBe(2);
  });

  it("a replay changes nothing twice", async () => {
    const p = await person("pw-replay");
    const key = idem();
    const a = await p.auth();
    const first = await change(a, { currentPassword: password, newPassword: NEXT }, key);
    const again = await change(a, { currentPassword: password, newPassword: NEXT }, key);
    expect(again).toEqual(first);
    const told = await db.queryAll<{ id: string }>`
      SELECT id::text AS id FROM security_events WHERE action = 'password.changed' AND actor_id = ${p.userId}`;
    expect(told).toHaveLength(1);
  });

  it("a passwordless account sets its first password only after a fresh second step", async () => {
    const p = await person("pw-first", false);
    expect(await outcomeOf(change(await p.auth(), { newPassword: NEXT }))).toBe("step_up_required");
    const r = await change(fresh(await p.auth()), { newPassword: NEXT });
    expect(r.firstPassword).toBe(true);
    expect(await signsIn(p.email, NEXT)).toBe(true);
  });

  it("refuses a support session, an API key and the flag off", async () => {
    const p = await person("pw-refuse");
    const a = await p.auth();
    const support: AuthData = {
      ...a,
      actingFor: {
        operatorUserID: "usr_operator",
        operatorName: "Op",
        grantID: "grt_x",
        grantScope: "root",
        sessionID: "ses_x",
        special: false,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };
    expect(await outcomeOf(change(support, { currentPassword: password, newPassword: NEXT }))).toBe(
      "identity_not_available_in_support_session",
    );
    expect(
      await outcomeOf(
        change({ ...a, method: "api_key" }, { currentPassword: password, newPassword: NEXT }),
      ),
    ).toBe("identity_account_change_person_only");
    accountChangesGate.flag = async () => false;
    expect(await outcomeOf(change(a, { currentPassword: password, newPassword: NEXT }))).toBe(
      "identity_account_changes_unavailable",
    );
    expect(await signsIn(p.email, password)).toBe(true);
  });
});
