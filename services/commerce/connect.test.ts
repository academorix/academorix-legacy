import { withGlobal, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../lib/testing";
import { getOrm } from "./orm";
import { signStripePayload } from "./stripe";
import { makeWorld, type World } from "./test-world";
import { handleStripeWebhook } from "./webhook";

/*
 * Stripe Connect onboarding skeleton (api-connect.ts): the connected account is created once per
 * academy, the hosted link is fresh each time, `account.updated` (signed) moves the flags, and a
 * second academy sees none of it. The local fake provider answers; no secret is needed.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  returnUrl: "https://app.academorix.test/settings/payments?connect=done",
  refreshUrl: "https://app.academorix.test/settings/payments?connect=retry",
};

let A: World;
let B: World;

beforeAll(async () => {
  A = await makeWorld("cna");
  B = await makeWorld("cnb");
});

async function accountRef(w: World): Promise<string> {
  const rows = await withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ account_ref: string }[]>(`SELECT account_ref FROM connect_accounts`),
  );
  return rows[0]!.account_ref;
}

describe("Stripe Connect onboarding", () => {
  it("starts not connected; onboarding creates one account and a fresh hosted link", async () => {
    expect(await commerce.connectStatus({ authData: A.finance })).toMatchObject({
      connected: false,
      state: "not_started",
    });
    const first = await commerce.startConnectOnboarding(
      { idempotencyKey: idem(), ...urls },
      { authData: A.owner },
    );
    expect(first.url).toMatch(/^https:\/\//);
    expect(first.status).toMatchObject({ connected: true, state: "onboarding", country: "AE" });
    expect(first.status.accountRef).toMatch(/^acct_…/);
    const again = await commerce.startConnectOnboarding(
      { idempotencyKey: idem(), ...urls },
      { authData: A.finance },
    );
    expect(again.status.accountRef).toBe(first.status.accountRef);
  });

  it("refuses a non-https return URL and non-finance roles", async () => {
    await expect(
      commerce.startConnectOnboarding(
        { idempotencyKey: idem(), ...urls, returnUrl: "http://evil.example/x" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(commerce.connectStatus({ authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("a signed account.updated moves the flags; a replay is a no-op", async () => {
    const ref = await accountRef(A);
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type: "account.updated",
      account: ref,
      data: {
        object: {
          id: ref,
          object: "account",
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
          requirements: { currently_due: [] },
          metadata: { tenant_id: A.tenantId },
        },
      },
    });
    const sig = signStripePayload(body, SECRET);
    expect(await handleStripeWebhook(body, sig, SECRET)).toMatchObject({ outcome: "applied" });
    expect(await handleStripeWebhook(body, sig, SECRET)).toMatchObject({ outcome: "duplicate" });
    expect(await commerce.connectStatus({ authData: A.finance })).toMatchObject({
      state: "active",
      chargesEnabled: true,
      payoutsEnabled: true,
      currentlyDue: [],
    });
    const p = await commerce.connectPayouts({ authData: A.finance });
    expect(p.payouts).toEqual([]);
    expect(p.status.state).toBe("active");
  });

  it("is tenant-isolated: B sees no account, and A's account can't be moved through B", async () => {
    expect(await commerce.connectStatus({ authData: B.finance })).toMatchObject({
      connected: false,
    });
    const ref = await accountRef(A);
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type: "account.updated",
      data: {
        object: {
          id: ref,
          object: "account",
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
          metadata: { tenant_id: B.tenantId },
        },
      },
    });
    expect(await handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET)).toMatchObject({
      outcome: "ignored",
    });
    expect((await commerce.connectStatus({ authData: A.finance })).state).toBe("active");
    const bare = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM connect_accounts`),
    );
    expect(Number(bare[0]!.n)).toBe(0);
  });
});
