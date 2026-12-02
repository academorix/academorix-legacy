import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, marketing, tenancy } from "~encore/clients";

import { buildTestWorld, type TestWorld } from "../../../../../people/src/__tests__/testing";
import { getOrm as tenancyOrm } from "../../../../../../platform/tenancy/src/database/orm";
import { gateTestOperator, idem, outcomeOf } from "../../../../../../platform/service-kit/testing";
import { setMetaAdsFetchForTests } from "../actions/meta-ads-config";
import { handleMetaCallback, loadMetaConnection } from "../actions/meta-ads-core";
import {
  createFakeMetaGraph,
  FAKE_AD_ACCOUNT_ID,
  FAKE_INSTAGRAM_ID,
  FAKE_INSTAGRAM_NAME,
  FAKE_PAGE_ID,
  type FakeMetaGraph,
} from "../actions/meta-ads-fake";
import { getOrm } from "../../../database/orm";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The Meta ad-account connector (ACA-1521), end to end against the fake Graph (never Meta):
 *
 *   switches   the Ops switch `marketing.metaAds` (off by default), the Ads connector add-on and
 *              `marketing.manage` all refuse on the server; the callback asks the switch again
 *   OAuth      the state is single use and expires; an unknown state never reaches Meta; the
 *              app secret, the code and the token never travel in a URL; the browser goes back to
 *              a fixed console address with a word, never a token or an id
 *   tokens     sealed at rest (no plaintext in the row), never on the wire, purged on disconnect;
 *              the ad account and page ids stay on the server (the console sees "•••• 0400")
 *   tenants    another academy sees nothing; disconnect is never gated by a switch
 *   instagram  the chosen page's Instagram account by its @username only (round 2, D5): never its id,
 *              best effort (no answer from Meta never stops a connect or a choice), cleared on
 *              disconnect
 */

let A: TestWorld;
let B: TestWorld;
let fake: FakeMetaGraph;

type MetaFlag = "marketing.metaAds" | "marketing.boost";

async function setFlag(tenantId: string, key: MetaFlag, value: boolean | null): Promise<void> {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "meta ads test" },
    { authData: gateTestOperator },
  );
}

const stateOf = (authorizeUrl: string): string =>
  new URL(authorizeUrl).searchParams.get("state") ?? "";

async function rowOf(w: TestWorld) {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
    c: await loadMetaConnection(em),
    raw: await em.execute<{ token_blob: string | null; choices: unknown }[]>(
      "SELECT token_blob, choices::text AS choices FROM meta_ad_connections WHERE tenant_id = ?::uuid",
      [tid(em)],
    ),
  }));
}

/**
 * The Ads connector is off sale (Coming, CTO 28 Nov): tenancy refuses any new start of it
 * (`tenancy_add_on_not_launched`, add-on-sale-rule.ts), while an academy that already held it keeps
 * it (app-gate.ts `heldWhileComing`). This academy is such a holder: an operator's grant stretch
 * from before it went off sale, written as tenancy's table holds it (as tenancy's add-ons.test.ts
 * seeds a holder).
 */
async function holdAdsConnector(tenantId: string): Promise<void> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await withTenant(await tenancyOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO tenant_add_ons (tenant_id, add_on, source, active_since, created_by)
       VALUES (?::uuid, 'ads_connector', 'operator', ?, ?)`,
      [fromPublicId("tenant", tenantId), since, newPublicId("user")],
    ),
  );
}

beforeAll(async () => {
  fake = createFakeMetaGraph();
  setMetaAdsFetchForTests(fake.fetch);
  A = await buildTestWorld("mta");
  B = await buildTestWorld("mtb");
  await holdAdsConnector(A.tenantId);
});

afterAll(() => setMetaAdsFetchForTests(null));

describe("the switches in front of the connector", () => {
  it("is off by default: connect refuses until Ops switches it on for the academy", async () => {
    const w = await marketing.metaAdsConnection({ authData: A.owner });
    expect(w).toMatchObject({ available: false, boostAvailable: false, status: "never" });
    expect(
      await outcomeOf(marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.owner })),
    ).toBe("marketing_meta_ads_switched_off");
  });

  it("refuses a member without marketing.manage", async () => {
    await setFlag(A.tenantId, "marketing.metaAds", true);
    expect(
      await outcomeOf(marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.coach })),
    ).toBe("missing_permission");
  });

  it("refuses an academy whose plan does not include the add-on", async () => {
    await setFlag(B.tenantId, "marketing.metaAds", true);
    await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, { authData: B.owner });
    expect(
      await outcomeOf(marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: B.owner })),
    ).toBe("plan_feature_not_included");
    await setFlag(B.tenantId, "marketing.metaAds", null);
  });
});

describe("connecting end to end", () => {
  it("connects through Meta's consent with a single-use state; nothing secret reaches the wire", async () => {
    const start = await marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    const url = new URL(start.authorizeUrl);
    expect(url.origin).toBe("https://www.facebook.com");
    expect(url.searchParams.get("scope")).toContain("ads_management");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/integrations\/meta-ads\/callback$/);
    const state = stateOf(start.authorizeUrl);
    expect(state.length).toBeGreaterThan(30);
    // Only the state's hash is stored.
    const stored = await withGlobal(await getOrm(), (em) =>
      em.execute<{ state_hash: string }[]>(
        "SELECT state_hash FROM meta_ad_oauth_states WHERE state_hash = ?",
        [sha256Hex(state)],
      ),
    );
    expect(stored).toHaveLength(1);

    const code = fake.issueCode();
    const r = await handleMetaCallback({ code, state });
    expect(r.outcome).toBe("connected");
    expect(r.location).toMatch(/\/marketing\/settings\?metaAds=connected$/);
    expect(r.location).not.toContain(code);
    expect(r.location).not.toContain(state);

    const w = await marketing.metaAdsConnection({ authData: A.owner });
    expect(w).toMatchObject({ status: "connected", available: true, hasApp: true });
    // One active account and one page: used at once.
    expect(w.adAccount).toEqual({
      name: "Demo Academy Ads",
      currency: "AED",
      maskedId: "•••• 0400",
    });
    expect(w.page).toEqual({ name: "Demo Academy" });
    // The used page's Instagram account, by its name only.
    expect(w.instagram).toEqual({ name: FAKE_INSTAGRAM_NAME });
    expect(w.accounts.map((x) => x.active)).toEqual([true, false]);
    const text = JSON.stringify(w);
    for (const secret of [
      FAKE_AD_ACCOUNT_ID,
      FAKE_PAGE_ID,
      FAKE_INSTAGRAM_ID,
      "followers",
      "fake-long-token",
      "fake-page-token",
      "fake-owner",
    ])
      expect(text).not.toContain(secret);

    const { c, raw } = await rowOf(A);
    expect(c?.status).toBe("connected");
    expect(c?.instagramName).toBe(FAKE_INSTAGRAM_NAME);
    expect(String(raw[0]?.choices ?? "")).not.toContain(FAKE_INSTAGRAM_ID);
    // Meta was asked for the page's Instagram username and nothing else about the account.
    const pageReads = fake.calls.filter((x) => x.path === `/${FAKE_PAGE_ID}`);
    expect(pageReads.length).toBeGreaterThan(0);
    for (const x of pageReads) {
      expect(x.method).toBe("GET");
      expect(x.params.fields).toBe("instagram_business_account{username}");
    }
    expect(raw[0]?.token_blob ?? "").not.toContain("fake-long-token");
    expect(String(raw[0]?.choices ?? "")).not.toContain("fake-page-token");
    expect(String(raw[0]?.choices ?? "")).not.toContain("fake-owner");

    // Graph's rules: no secret in a URL, the token as a header with an appsecret_proof.
    expect(fake.calls.some((x) => x.secretInUrl)).toBe(false);
    for (const x of fake.calls.filter((y) => y.path !== "/oauth/access_token")) {
      expect(x.bearer).toBe(true);
      expect(x.params.appsecret_proof).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("a state works once: a replay is refused and never reaches Meta", async () => {
    const start = await marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    const state = stateOf(start.authorizeUrl);
    expect((await handleMetaCallback({ code: fake.issueCode(), state })).outcome).toBe("connected");
    const before = fake.calls.length;
    const again = await handleMetaCallback({ code: fake.issueCode(), state });
    expect(again).toEqual({ status: 400, location: null, outcome: "invalid" });
    expect(fake.calls.length).toBe(before);
  });

  it("an expired or unknown state is refused before Meta is asked", async () => {
    const start = await marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    const state = stateOf(start.authorizeUrl);
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        "UPDATE meta_ad_oauth_states SET expires_at = now() - interval '1 minute' WHERE state_hash = ?",
        [sha256Hex(state)],
      ),
    );
    const before = fake.calls.length;
    expect((await handleMetaCallback({ code: fake.issueCode(), state })).outcome).toBe("invalid");
    expect((await handleMetaCallback({ code: "x", state: "made-up-state" })).outcome).toBe(
      "invalid",
    );
    expect((await handleMetaCallback({ code: "x", state: "" })).outcome).toBe("invalid");
    expect((await handleMetaCallback({ code: "x", state: "s".repeat(500) })).outcome).toBe(
      "invalid",
    );
    expect(fake.calls.length).toBe(before);
  });

  it("a cancelled consent goes back with a word and changes nothing", async () => {
    const start = await marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    const r = await handleMetaCallback({
      state: stateOf(start.authorizeUrl),
      error: "access_denied",
    });
    expect(r.outcome).toBe("failed");
    expect(r.location).toMatch(/metaAds=cancelled$/);
    expect((await rowOf(A)).c?.status).toBe("connected");
  });

  it("asks the switch again at the callback: switched off in between, nothing is exchanged", async () => {
    const start = await marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    await setFlag(A.tenantId, "marketing.metaAds", false);
    const before = fake.calls.length;
    const r = await handleMetaCallback({
      code: fake.issueCode(),
      state: stateOf(start.authorizeUrl),
    });
    expect(r.outcome).toBe("refused");
    expect(r.location).toMatch(/metaAds=unavailable$/);
    expect(fake.calls.slice(before).some((x) => x.path === "/oauth/access_token")).toBe(false);
    await setFlag(A.tenantId, "marketing.metaAds", true);
  });
});

describe("choosing the ad account and page", () => {
  it("chooses by the choice ids only; an inactive or unknown choice is refused", async () => {
    const w = await marketing.metaAdsConnection({ authData: A.owner });
    const active = w.accounts.find((x) => x.active);
    const closed = w.accounts.find((x) => !x.active);
    const page = w.pages[0];
    if (!active || !closed || !page) throw new Error("the fake lists two accounts and a page");
    expect(
      await outcomeOf(
        marketing.chooseMetaAdAccount(
          {
            idempotencyKey: idem(),
            accountChoice: closed.choice,
            pageChoice: page.choice,
            version: w.version,
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_meta_ads_account_inactive");
    expect(
      await outcomeOf(
        marketing.chooseMetaAdAccount(
          {
            idempotencyKey: idem(),
            accountChoice: FAKE_AD_ACCOUNT_ID,
            pageChoice: FAKE_PAGE_ID,
            version: w.version,
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_meta_ads_pick_account_and_page");
    const ok = await marketing.chooseMetaAdAccount(
      {
        idempotencyKey: idem(),
        accountChoice: active.choice,
        pageChoice: page.choice,
        version: w.version,
      },
      { authData: A.owner },
    );
    expect(ok.adAccount?.maskedId).toBe("•••• 0400");
    expect(
      await outcomeOf(
        marketing.chooseMetaAdAccount(
          {
            idempotencyKey: idem(),
            accountChoice: active.choice,
            pageChoice: page.choice,
            version: w.version,
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_meta_ads_changed_reload");
  });
});

describe("the Instagram account on the Meta card (round 2, D5)", () => {
  async function chooseAgain() {
    const w = await marketing.metaAdsConnection({ authData: A.owner });
    const active = w.accounts.find((x) => x.active);
    const page = w.pages[0];
    if (!active || !page) throw new Error("connected, with an active account and a page");
    return marketing.chooseMetaAdAccount(
      {
        idempotencyKey: idem(),
        accountChoice: active.choice,
        pageChoice: page.choice,
        version: w.version,
      },
      { authData: A.owner },
    );
  }

  it("choosing the page asks Meta again and shows its Instagram name only", async () => {
    fake.setInstagram("elite.sports_academy");
    const w = await chooseAgain();
    expect(w.instagram).toEqual({ name: "elite.sports_academy" });
    expect(JSON.stringify(w)).not.toContain(FAKE_INSTAGRAM_ID);
    const { raw } = await rowOf(A);
    expect(JSON.stringify(raw)).not.toContain(FAKE_INSTAGRAM_ID);
    fake.setInstagram(FAKE_INSTAGRAM_NAME);
  });

  it("a page without an Instagram account shows none, and the choice still goes through", async () => {
    fake.setInstagram(null);
    const w = await chooseAgain();
    expect(w.adAccount?.maskedId).toBe("•••• 0400");
    expect(w.instagram).toBeNull();
    expect((await rowOf(A)).c?.instagramName).toBeNull();
    fake.setInstagram(FAKE_INSTAGRAM_NAME);
  });

  it("Meta failing the read never stops the choice: no name is shown", async () => {
    fake.failNext(`/${FAKE_PAGE_ID}`, { code: 10, message: "Permission denied" });
    const w = await chooseAgain();
    expect(w.status).toBe("connected");
    expect(w.instagram).toBeNull();
  });

  it("keeps only an Instagram username: anything else Meta answers is dropped", async () => {
    for (const odd of ["<b>Elite</b>", "a name with spaces", "x".repeat(31), "élite"]) {
      fake.setInstagram(odd);
      const w = await chooseAgain();
      expect(w.instagram).toBeNull();
    }
    fake.setInstagram(FAKE_INSTAGRAM_NAME);
    expect((await chooseAgain()).instagram).toEqual({ name: FAKE_INSTAGRAM_NAME });
  });

  it("the database refuses a name that is not a username, or one without a page", async () => {
    const orm = await getOrm();
    for (const sql of [
      "UPDATE meta_ad_connections SET instagram_name = 'not a username' WHERE tenant_id = ?::uuid",
      "UPDATE meta_ad_connections SET page_id = NULL, page_name = NULL WHERE tenant_id = ?::uuid",
    ])
      await expect(
        withTenant(orm, { tenantID: A.tenantId }, (em) => em.execute(sql, [tid(em)])),
      ).rejects.toThrow(/meta_ad_connections_instagram_name_check/);
  });

  it("another academy never sees A's Instagram name", async () => {
    const w = await marketing.metaAdsConnection({ authData: B.owner });
    expect(w.instagram).toBeNull();
  });
});

describe("tenant isolation", () => {
  it("another academy sees none of it, through the API or the database", async () => {
    const w = await marketing.metaAdsConnection({ authData: B.owner });
    expect(w).toMatchObject({ status: "never", adAccount: null, accounts: [], pages: [] });
    const { c, raw } = await rowOf(B);
    expect(c).toBeNull();
    expect(raw).toEqual([]);
  });

  it("another academy can't choose or disconnect A's connection", async () => {
    const w = await marketing.metaAdsConnection({ authData: A.owner });
    const active = w.accounts.find((x) => x.active);
    const page = w.pages[0];
    if (!active || !page) throw new Error("connected");
    expect(
      await outcomeOf(
        marketing.chooseMetaAdAccount(
          {
            idempotencyKey: idem(),
            accountChoice: active.choice,
            pageChoice: page.choice,
            version: w.version,
          },
          { authData: B.owner },
        ),
      ),
    ).not.toBe("ok");
    await marketing.disconnectMetaAds({ idempotencyKey: idem() }, { authData: B.owner });
    expect((await rowOf(A)).c?.status).toBe("connected");
  });
});

describe("disconnecting", () => {
  it("is never gated by the switch: removes the grant at Meta and purges the token", async () => {
    await setFlag(A.tenantId, "marketing.metaAds", false);
    const before = fake.calls.length;
    const w = await marketing.disconnectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    expect(w).toMatchObject({
      status: "disconnected",
      adAccount: null,
      page: null,
      instagram: null,
      accounts: [],
    });
    expect(
      fake.calls.slice(before).some((x) => x.method === "DELETE" && x.path === "/me/permissions"),
    ).toBe(true);
    const { c } = await rowOf(A);
    expect(c).toMatchObject({
      status: "disconnected",
      tokenBlob: null,
      tokenKeyId: null,
      adAccountId: null,
      instagramName: null,
    });
    expect(c?.disconnectedBy).toBe(A.owner.userID);
  });
});
