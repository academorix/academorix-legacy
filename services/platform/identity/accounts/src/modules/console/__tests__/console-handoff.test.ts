import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../../identity/services/auth.service";
import { getAuth } from "../../identity/services/better-auth.service";
import { redeemHandoff } from "../services/console-handoff-redeem.service";

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

/** A signed-in member of `tenantId` with it active; answers the bearer session token. */
async function staffSession(tenantId: string, tag: string): Promise<string> {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: "Hala Staff",
    password,
    givenName: "Hala",
    familyName: "Staff",
  });
  await identity.addMembership({ userId: user.userId, tenantId, personas: ["family"] });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  await identity.switchTenant(
    { idempotencyKey: idem(), tenantId },
    { authData: await resolveAuth({ authorization: `Bearer ${token}` }) },
  );
  return token;
}

describe("console handoff (row 4.39)", () => {
  let tenantId = "";

  beforeAll(async () => {
    ({ tenantId } = await tenancy.provisionTenant({
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      accountId: null,
      accountName: "Handoff group",
      slug: testSlug("hof"),
      name: "Handoff Academy",
    }));
  });

  it("mints a 60 s token that opens a console session for the same user and academy, once", async () => {
    const token = await staffSession(tenantId, "hof1");
    const phone = await resolveAuth({ authorization: `Bearer ${token}` });
    const h = await identity.createConsoleHandoff({ authData: phone });
    const ttl = new Date(h.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60_000);

    const out = await redeemHandoff(h.token);
    expect(out).not.toBeNull();
    const web = await resolveAuth({ authorization: `Bearer ${out!.sessionToken}` });
    expect(web.userID).toBe(phone.userID);
    expect(web.tenantID).toBe(tenantId);
    expect(web.sessionID).not.toBe(phone.sessionID);

    expect(await redeemHandoff(h.token)).toBeNull(); // single use
  });

  it("refuses an unknown token", async () => {
    expect(await redeemHandoff(randomBytes(32).toString("base64url"))).toBeNull();
  });

  it("signing out on the phone ends the console session", async () => {
    const token = await staffSession(tenantId, "hof2");
    const h = await identity.createConsoleHandoff({
      authData: await resolveAuth({ authorization: `Bearer ${token}` }),
    });
    const out = await redeemHandoff(h.token);
    await getAuth().api.signOut({ headers: new Headers({ authorization: `Bearer ${token}` }) });
    await expect(
      resolveAuth({ authorization: `Bearer ${out!.sessionToken}` }),
    ).rejects.toBeTruthy();
  });
});
