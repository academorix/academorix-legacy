import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { DEMO_ACCOUNTS } from "../../../../../../lib/seed/demo-accounts";
import {
  hasFreshSecondFactor,
  requireEnrolledSecondFactor,
  SECOND_FACTOR_ENROLMENT_REQUIRED,
} from "../../../../../../lib/step-up";
import { testSlug } from "../../../../../../lib/testing";
import { resolveAuth } from "../services/auth";
import { getAuth } from "../services/better-auth";
import { devSessionFactor, devSessionFreshFactor, devSignInAllowed } from "../actions/dev-sign-in";

describe("POST /dev/sign-in (local smoke-test sessions)", () => {
  it("is allowed only on Encore's local cloud in a development or test environment", () => {
    expect(devSignInAllowed({ cloud: "local", type: "development" })).toBe(true); // encore run
    expect(devSignInAllowed({ cloud: "local", type: "test" })).toBe(true); // encore test
    for (const env of [
      { cloud: "aws", type: "production" },
      { cloud: "gcp", type: "production" },
      { cloud: "encore", type: "production" },
      { cloud: "encore", type: "development" }, // a cloud dev environment
      { cloud: "encore", type: "ephemeral" }, // a preview environment
      { cloud: "aws", type: "test" },
      { cloud: "local", type: "production" },
      { cloud: "local", type: "ephemeral" },
    ])
      expect(devSignInAllowed(env), JSON.stringify(env)).toBe(false);
  });

  it("mints a real Better Auth session for an existing account, and nothing for others", async () => {
    const email = `${testSlug("dev-sign-in")}@example.test`;
    const u = await identity.createUser({
      email,
      name: "Dev Person",
      password: null,
      givenName: "Dev",
      familyName: "Person",
    });
    const r = await identity.devSignIn({ email: email.toUpperCase() });
    expect(r.userId).toBe(u.userId);
    const s = await getAuth().api.getSession({
      headers: new Headers({ authorization: `Bearer ${r.token}` }),
    });
    expect(s?.user.email).toBe(email);

    await expect(identity.devSignIn({ email: "nobody@example.test" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("stamps a second factor only when asked, and only on Encore's local cloud", () => {
    for (const env of [
      { cloud: "local", type: "development" },
      { cloud: "local", type: "test" },
    ]) {
      expect(devSessionFactor(env, true), JSON.stringify(env)).toBe("totp");
      expect(devSessionFactor(env, false)).toBeNull();
      expect(devSessionFactor(env, undefined)).toBeNull();
    }
    // Production and every hosted environment: never, whatever the request says.
    for (const env of [
      { cloud: "aws", type: "production" },
      { cloud: "gcp", type: "production" },
      { cloud: "encore", type: "production" },
      { cloud: "encore", type: "development" },
      { cloud: "encore", type: "ephemeral" },
      { cloud: "aws", type: "test" },
      { cloud: "local", type: "production" },
    ])
      expect(devSessionFactor(env, true), JSON.stringify(env)).toBeNull();
  });

  it("row 20.7 test world: a factor-less session is still refused; secondFactor: true passes the enrolment rule only", async () => {
    const email = `${testSlug("dev-factor")}@example.test`;
    await identity.createUser({
      email,
      name: "Factor Person",
      password: null,
      givenName: "Factor",
      familyName: "Person",
    });
    const notEnrolled = async () => ({ enrolled: false });

    // The production rule, unchanged: a session signed in without a factor, on an account with
    // none enrolled, is refused before a money moment.
    const plain = await identity.devSignIn({ email });
    const a = await resolveAuth({ authorization: `Bearer ${plain.token}` });
    expect(a.secondFactor ?? null).toBeNull();
    await expect(requireEnrolledSecondFactor(a, notEnrolled)).rejects.toMatchObject({
      code: "permission_denied",
      message: SECOND_FACTOR_ENROLMENT_REQUIRED,
    });

    // Asked for locally: the session counts as signed in with a factor, so the enrolment rule
    // passes; it carries no fresh factor, so a destructive action still asks for a step-up.
    const stamped = await identity.devSignIn({ email, secondFactor: true });
    const b = await resolveAuth({ authorization: `Bearer ${stamped.token}` });
    expect(b.secondFactor).toBe("totp");
    expect(b.secondFactorAt ?? null).toBeNull();
    await expect(requireEnrolledSecondFactor(b, notEnrolled)).resolves.toBeUndefined();
    expect(hasFreshSecondFactor(b)).toBe(false);
  });

  it("a fresh second factor is stamped only when asked, only locally, and then a step-up passes", async () => {
    for (const env of [
      { cloud: "local", type: "development" },
      { cloud: "local", type: "test" },
    ]) {
      expect(devSessionFreshFactor(env, true)).toBe(true);
      expect(devSessionFreshFactor(env, false)).toBe(false);
      expect(devSessionFreshFactor(env, undefined)).toBe(false);
    }
    for (const env of [
      { cloud: "aws", type: "production" },
      { cloud: "encore", type: "development" },
      { cloud: "encore", type: "ephemeral" },
      { cloud: "local", type: "production" },
    ])
      expect(devSessionFreshFactor(env, true), JSON.stringify(env)).toBe(false);

    const email = `${testSlug("dev-fresh")}@example.test`;
    await identity.createUser({
      email,
      name: "Fresh Person",
      password: null,
      givenName: "Fresh",
      familyName: "Person",
    });
    const plain = await resolveAuth({
      authorization: `Bearer ${(await identity.devSignIn({ email, secondFactor: true })).token}`,
    });
    expect(hasFreshSecondFactor(plain)).toBe(false);
    const fresh = await resolveAuth({
      authorization: `Bearer ${(await identity.devSignIn({ email, freshSecondFactor: true })).token}`,
    });
    expect(fresh.secondFactor).toBe("totp");
    expect(hasFreshSecondFactor(fresh)).toBe(true);
  });

  it("lists only the demo accounts the dev seed created in this database", async () => {
    const demo = DEMO_ACCOUNTS[0]!;
    await identity.createUser({
      email: demo.email,
      name: demo.name,
      password: null,
      givenName: demo.name.split(" ")[0] ?? demo.name,
      familyName: demo.name.split(" ")[1] ?? "",
    });
    const { accounts } = await identity.demoAccounts();
    const mine = accounts.find((a) => a.email === demo.email.toLowerCase());
    expect(mine).toMatchObject({ name: demo.name, personas: [...demo.personas] });
    const known = new Set(DEMO_ACCOUNTS.map((a) => a.email.toLowerCase()));
    for (const a of accounts) expect(known.has(a.email)).toBe(true);
  });
});
