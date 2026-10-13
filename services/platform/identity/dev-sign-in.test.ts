import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { DEMO_ACCOUNTS } from "../../lib/seed/demo-accounts";
import { testSlug } from "../../lib/testing";
import { getAuth } from "./better-auth";
import { devSignInAllowed } from "./dev-sign-in";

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
