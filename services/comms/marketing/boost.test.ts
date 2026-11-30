import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { emptyAudience, META_AGE_MIN, type MarketingContent } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, marketing, people } from "~encore/clients";

import {
  buildTestWorld,
  letters,
  recipientMarketingConsent,
  untilSafetyKnowsGuardian,
  type TestWorld,
} from "../../academy/people/testing";
import { getOrm as tenancyOrm } from "../../platform/tenancy/orm";
import { gateTestOperator, idem, outcomeOf } from "../../lib/testing";
import { onBoostAthleteUpdated, onBoostConsentChanged } from "./boost-consent";
import { stopSpending, syncTenantBoosts } from "./boost-core";
import { setMetaAdsFetchForTests } from "./meta-ads-config";
import { handleMetaCallback, loadMetaConnection } from "./meta-ads-core";
import {
  createFakeMetaGraph,
  FAKE_AD_ACCOUNT_ID,
  FAKE_PAGE_ID,
  type FakeMetaGraph,
} from "./meta-ads-fake";
import { getOrm } from "./orm";
import { tid } from "./tenant-sql";

/*
 * Boost (ACA-1521) end to end against the fake Graph (never Meta) and the real campaign engine:
 *
 *   switches      `marketing.boost` and `marketing.metaAds` (Ops, off by default) and the add-on
 *                 refuse on the server; pause, end and cancel are never gated
 *   two people    the member who made or sent a boost can't approve it; approval claims it once
 *                 (a replay with another key is refused, Meta is asked once)
 *   adults only   the advert's targeting is the circle and age 18+, nothing else; no member's name,
 *                 address or id reaches Meta; the budget is the integer minor units the academy set
 *   consent       the own-channel part is a campaign requested by the sender and approved by the
 *                 approver, sent by the dispatcher under the campaign consent rules
 *   stopping      the hourly check pauses a running advert when a switch goes off and ends a boost
 *                 past its end date; a disconnect pauses every running advert, and one while a
 *                 launch runs means its advert is never switched on
 *   in use        the ad account a boost may be spending in can't be changed (choose refuses, a
 *                 new connect keeps it or is refused)
 *   failures      Meta refusing a step leaves the boost failed and deletes what was made; a revoked
 *                 token fails the launch and asks for a reconnect
 *   tenants       another academy can't read, approve or pause a boost
 *   picture       an advert's picture is a picture of the academy's media; sending, approving, the
 *                 launch and running again refuse while one tagged athlete's photo consent doesn't
 *                 cover advertising; a consent taken back pauses the running advert at once
 *   results       reach and the leads Meta reports are stored exactly; Meta's review shows as a word
 */

let A: TestWorld;
let B: TestWorld;
let fake: FakeMetaGraph;
let guardian = "";

type MetaFlag = "marketing.metaAds" | "marketing.boost";

async function setFlag(tenantId: string, key: MetaFlag, value: boolean | null): Promise<void> {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "boost test" },
    { authData: gateTestOperator },
  );
}

const HOUR = 3_600_000;
const area = { latitude: 25.2, longitude: 55.27, radiusKm: 10 };
const ownContent: MarketingContent = {
  default: {
    en: {
      subject: "Free trial, {{first_name}}",
      title: "Free trial",
      body: "Join a free trial at {{academy_name}}.",
    },
  },
};

interface MetaIn {
  headline: string;
  primaryText: string;
  link: string;
  area: { latitude: number; longitude: number; radiusKm: number };
  dailyBudgetMinor: number;
  /** Sent by a client that tries to pick the currency: the server ignores it. */
  currency?: string;
  /** A picture of the academy's media (b1). */
  imageKey?: string;
  /** What the advert promotes (b1). */
  promote?: string;
}

interface InputOver {
  name?: string;
  startsAt?: string;
  meta?: MetaIn | null;
  ownChannels?: string[];
  ownContent?: MarketingContent;
}

const baseMeta = (): MetaIn => ({
  headline: "Free trial session",
  primaryText: "Bring your family to a free trial this month.",
  link: "https://mtc.academorix.com/trial",
  area,
  dailyBudgetMinor: 5_000,
});

function input(over: InputOver = {}) {
  return {
    idempotencyKey: idem(),
    name: "December trials",
    startsAt: new Date(Date.now() + HOUR).toISOString(),
    endsAt: new Date(Date.now() + 7 * 24 * HOUR).toISOString(),
    meta: baseMeta(),
    ownChannels: ["email"],
    ownContent,
    ownAudience: emptyAudience(),
    ...over,
  };
}

async function connectMeta(w: TestWorld): Promise<void> {
  const start = await marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: w.owner });
  const state = new URL(start.authorizeUrl).searchParams.get("state") ?? "";
  const r = await handleMetaCallback({ code: fake.issueCode(), state });
  if (r.outcome !== "connected") throw new Error(`connect: ${r.outcome}`);
}

/** A boost made and sent by the owner, waiting for another member's approval. */
async function waiting(over: InputOver = {}) {
  const d = await marketing.createBoost(input(over), { authData: A.owner });
  return marketing.submitBoost(
    { idempotencyKey: idem(), boostId: d.id, version: d.version },
    { authData: A.owner },
  );
}

const madeOnMeta = (kind: "campaign" | "adset" | "adcreative" | "ad") =>
  [...fake.objects.values()].filter((o) => o.kind === kind);

const connectionOf = async (w: TestWorld) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => loadMetaConnection(em));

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
  A = await buildTestWorld("mtc");
  B = await buildTestWorld("mtd");
  for (const w of [A, B]) await holdAdsConnector(w.tenantId);
  await setFlag(A.tenantId, "marketing.metaAds", true);
  await connectMeta(A);
  // A guardian who opted in to email: the own-channel campaign has someone to reach.
  const kid = await people.createAthlete(
    {
      idempotencyKey: idem(),
      athlete: {
        firstName: "Tariq",
        lastName: `Nasser${letters()}`,
        dateOfBirth: "2017-03-02",
        gender: "male",
      },
      guardians: [
        {
          firstName: "Mona",
          lastName: "Nasser",
          email: `mona.${letters()}@example.com`,
          phone: "+971 50 111 2222",
          relationship: "mother",
          communication: { channels: ["email"], language: "en" },
        },
      ],
      documents: [],
      enrollment: { teamId: A.teams.u10.id, jerseyNumber: null },
      membership: null,
    },
    { authData: A.frontDesk },
  );
  guardian = kid.guardians[0]?.userId ?? "";
  await A.claim(guardian);
  // Photo and emergency treatment are the guardian's own answer in the app (staff can never record
  // a guardian's consent, ACA-2584): the Consent Centre must know her as the child's guardian first.
  const asMona = A.guardianAuth(guardian, "Mona Nasser");
  await untilSafetyKnowsGuardian(kid.athlete.id, asMona);
  await people.setConsents(
    { idempotencyKey: idem(), athleteId: kid.athlete.id, consents: { photo: true, medical: true } },
    { authData: asMona },
  );
  // Her email opt-in is her own answer too: staff can never record a marketing opt-in (ACA-2584,
  // marketing_staff_cannot_record_opt_in). She ticks it herself against the current consent text.
  await recipientMarketingConsent(A, guardian, ["email"]);
});

afterAll(() => setMetaAdsFetchForTests(null));

describe("switches", () => {
  it("refuses every Boost write while Boost is off for the academy (the default)", async () => {
    const list = await marketing.boosts({}, { authData: A.owner });
    expect(list.available).toBe(false);
    expect(await outcomeOf(marketing.createBoost(input(), { authData: A.owner }))).toBe(
      "marketing_boost_switched_off",
    );
    await setFlag(A.tenantId, "marketing.boost", true);
  });

  it("refuses the Meta part while the connector is off, and a member without marketing.manage", async () => {
    await setFlag(A.tenantId, "marketing.metaAds", false);
    expect(await outcomeOf(marketing.createBoost(input(), { authData: A.owner }))).toBe(
      "marketing_meta_ads_switched_off",
    );
    // Own channels only need Boost.
    const own = await marketing.createBoost(input({ meta: null }), { authData: A.owner });
    expect(own).toMatchObject({ state: "draft", onMeta: false, meta: null });
    await setFlag(A.tenantId, "marketing.metaAds", true);
    expect(await outcomeOf(marketing.createBoost(input(), { authData: A.coach }))).toBe(
      "missing_permission",
    );
  });
});

describe("drafts", () => {
  it("takes the connected account's currency, never the client's, and shows the most it can spend", async () => {
    const d = await marketing.createBoost(input({ meta: { ...baseMeta(), currency: "USD" } }), {
      authData: A.owner,
    });
    expect(d.meta).toMatchObject({
      currency: "AED",
      dailyBudgetMinor: 5_000,
      maxSpendMinor: 35_000,
    });
    expect(JSON.stringify(d)).not.toContain(FAKE_PAGE_ID);
  });

  it("refuses a personalised advert, an http link, a tiny budget and a past start", async () => {
    const meta = baseMeta();
    for (const over of [
      { meta: { ...meta, primaryText: "Hi {{first_name}}, join us" } },
      { meta: { ...meta, link: "http://mtc.academorix.com/trial" } },
      { meta: { ...meta, dailyBudgetMinor: 50 } },
      { meta: { ...meta, area: { ...area, radiusKm: 500 } } },
      { startsAt: new Date(Date.now() - 24 * HOUR).toISOString() },
      { meta: null, ownChannels: [] },
      { ownChannels: ["fax"] },
      { ownContent: { default: { en: { body: "Hello {{child_name}}" } } } },
    ])
      expect(await outcomeOf(marketing.createBoost(input(over), { authData: A.owner }))).toBe(
        "marketing_boost_invalid_input",
      );
  });

  it("edits only a draft, with its version", async () => {
    const d = await marketing.createBoost(input(), { authData: A.owner });
    const e = await marketing.updateBoost(
      { ...input({ name: "Renamed" }), boostId: d.id, version: d.version },
      { authData: A.owner },
    );
    expect(e.name).toBe("Renamed");
    expect(
      await outcomeOf(
        marketing.updateBoost(
          { ...input(), boostId: d.id, version: d.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_boost_changed_reload");
  });
});

describe("approval: two people, once", () => {
  it("the member who made or sent a boost can't approve it", async () => {
    const w = await waiting();
    expect(w.state).toBe("submitted");
    expect(w.canApprove).toBe(false);
    expect(
      await outcomeOf(
        marketing.approveBoost(
          { idempotencyKey: idem(), boostId: w.id, version: w.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_boost_another_member_must_approve");
    // Made by the admin, sent by the owner: neither may approve.
    const d = await marketing.createBoost(input(), { authData: A.admin });
    const s = await marketing.submitBoost(
      { idempotencyKey: idem(), boostId: d.id, version: d.version },
      { authData: A.owner },
    );
    expect(
      await outcomeOf(
        marketing.approveBoost(
          { idempotencyKey: idem(), boostId: s.id, version: s.version },
          { authData: A.admin },
        ),
      ),
    ).toBe("marketing_boost_another_member_must_approve");
    expect(
      await outcomeOf(
        marketing.approveBoost(
          { idempotencyKey: idem(), boostId: s.id, version: s.version },
          { authData: A.coach },
        ),
      ),
    ).toBe("missing_permission");
  });

  it("launches on Meta for adults in the circle only, with no member data, and schedules the campaign", async () => {
    const w = await waiting();
    const before = madeOnMeta("campaign").length;
    const callsBefore = fake.calls.length;
    const key = idem();
    const live = await marketing.approveBoost(
      { idempotencyKey: key, boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(live.state).toBe("active");
    expect(live.approvedByName).toBeTruthy();
    expect(madeOnMeta("campaign")).toHaveLength(before + 1);
    const adset = madeOnMeta("adset").at(-1);
    if (!adset) throw new Error("an ad set was made");
    const targeting: unknown = JSON.parse(adset.params.targeting ?? "{}");
    expect(targeting).toEqual({
      geo_locations: {
        custom_locations: [
          { latitude: 25.2, longitude: 55.27, radius: 10, distance_unit: "kilometer" },
        ],
      },
      age_min: META_AGE_MIN,
      age_max: 65,
    });
    expect(META_AGE_MIN).toBeGreaterThanOrEqual(18);
    expect(adset.params.daily_budget).toBe("5000");
    const creative = madeOnMeta("adcreative").at(-1);
    expect(creative?.params.object_story_spec ?? "").toContain(FAKE_PAGE_ID);
    // Nothing about a person leaves for Meta: no guardian id, name or address, no audience list.
    const sent = JSON.stringify(fake.calls.slice(callsBefore).map((x) => x.params));
    for (const word of [
      guardian,
      "Mona",
      "Nasser",
      "@example.com",
      "custom_audiences",
      "interests",
    ])
      expect(sent).not.toContain(word);
    expect(madeOnMeta("campaign").at(-1)?.status).toBe("ACTIVE");

    // The own-channel part is an ordinary campaign: requested by the sender, approved by the approver.
    expect(live.campaignId).toBeTruthy();
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<
        { state: string; requested_by: string; approved_by: string; recipients: number }[]
      >(
        `SELECT state, requested_by::text AS requested_by, approved_by::text AS approved_by, recipients
           FROM campaigns WHERE tenant_id = ?::uuid AND name = ?`,
        [tid(em), "Boost · December trials"],
      ),
    );
    const c = rows.at(-1);
    expect(c?.state).toMatch(/^(scheduled|sending|sent)$/);
    expect(c?.requested_by).not.toBe(c?.approved_by);
    expect(c?.recipients).toBeGreaterThanOrEqual(1);

    // The same key replays the answer; another key is refused; Meta was asked once.
    const replay = await marketing.approveBoost(
      { idempotencyKey: key, boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(replay.state).toBe("active");
    expect(
      await outcomeOf(
        marketing.approveBoost(
          { idempotencyKey: idem(), boostId: w.id, version: w.version },
          { authData: A.admin },
        ),
      ),
    ).toBe("marketing_boost_changed_reload");
    expect(madeOnMeta("campaign")).toHaveLength(before + 1);
  });

  it("a waiting boost goes back to its author or is cancelled; nothing runs", async () => {
    const w = await waiting();
    const back = await marketing.returnBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(back.state).toBe("draft");
    const gone = await marketing.cancelBoost(
      { idempotencyKey: idem(), boostId: back.id, version: back.version },
      { authData: A.owner },
    );
    expect(gone.state).toBe("cancelled");
  });
});

describe("stopping", () => {
  it("pause is never gated; resume asks every switch again", async () => {
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    await setFlag(A.tenantId, "marketing.boost", false);
    await setFlag(A.tenantId, "marketing.metaAds", false);
    const paused = await marketing.pauseBoost(
      { idempotencyKey: idem(), boostId: live.id, version: live.version },
      { authData: A.owner },
    );
    expect(paused).toMatchObject({ state: "paused", pauseReason: "member" });
    expect(madeOnMeta("campaign").at(-1)?.status).toBe("PAUSED");
    expect(
      await outcomeOf(
        marketing.resumeBoost(
          { idempotencyKey: idem(), boostId: paused.id, version: paused.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_boost_switched_off");
    await setFlag(A.tenantId, "marketing.boost", true);
    expect(
      await outcomeOf(
        marketing.resumeBoost(
          { idempotencyKey: idem(), boostId: paused.id, version: paused.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_meta_ads_switched_off");
    await setFlag(A.tenantId, "marketing.metaAds", true);
    const again = await marketing.resumeBoost(
      { idempotencyKey: idem(), boostId: paused.id, version: paused.version },
      { authData: A.owner },
    );
    expect(again.state).toBe("active");
    const ended = await marketing.endBoost(
      { idempotencyKey: idem(), boostId: again.id, version: again.version },
      { authData: A.owner },
    );
    expect(ended.state).toBe("ended");
    expect(madeOnMeta("campaign").at(-1)?.status).toBe("ARCHIVED");
  });

  it("the hourly check pauses a running advert when the connector is switched off", async () => {
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    await setFlag(A.tenantId, "marketing.metaAds", false);
    await syncTenantBoosts(A.tenantId);
    const after = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(after).toMatchObject({ state: "paused", pauseReason: "switched_off" });
    expect(madeOnMeta("campaign").at(-1)?.status).toBe("PAUSED");
    await setFlag(A.tenantId, "marketing.metaAds", true);
  });

  it("the hourly check ends a boost past its end date and keeps its counts", async () => {
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    const metaCampaign = madeOnMeta("campaign").at(-1);
    if (!metaCampaign) throw new Error("made on Meta");
    fake.setInsights(metaCampaign.id, { spend: "123.45", impressions: "9000", clicks: "210" });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        "UPDATE boosts SET starts_at = now() - interval '3 days', ends_at = now() - interval '1 minute' WHERE tenant_id = ?::uuid AND state = 'active'",
        [tid(em)],
      ),
    );
    await syncTenantBoosts(A.tenantId);
    const after = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(after.state).toBe("ended");
    expect(after.results).toMatchObject({
      spendMinor: 12_345,
      currency: "AED",
      impressions: 9_000,
      clicks: 210,
    });
  });
});

describe("another ad account", () => {
  it("a boost is only switched in the ad account its advert was made in", async () => {
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    const setAccount = async (id: string) =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute("UPDATE meta_ad_connections SET ad_account_id = ? WHERE tenant_id = ?::uuid", [
          id,
          tid(em),
        ]),
      );
    // A new connect picked another account: Academorix can't reach the running advert any more.
    await setAccount("act_900800700600");
    const statusBefore = madeOnMeta("campaign").at(-1)?.status;
    expect(
      await outcomeOf(
        marketing.pauseBoost(
          { idempotencyKey: idem(), boostId: live.id, version: live.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_boost_account_changed");
    expect(madeOnMeta("campaign").at(-1)?.status).toBe(statusBefore);
    await setAccount(FAKE_AD_ACCOUNT_ID);
    const paused = await marketing.pauseBoost(
      { idempotencyKey: idem(), boostId: live.id, version: live.version },
      { authData: A.owner },
    );
    expect(paused.state).toBe("paused");
  });
});

describe("an ad account in use", () => {
  /** As if the boost's advert had been made in `account` (its version is left as it was). */
  const setBoostAccount = async (boostId: string, account: string) =>
    withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        "UPDATE boosts SET meta_ad_account_id = ? WHERE tenant_id = ?::uuid AND id = ?::uuid",
        [account, tid(em), fromPublicId("boost", boostId)],
      ),
    );

  it("the ad account can't change while a boost may be spending in it", async () => {
    // Nothing else runs: earlier boosts are stopped.
    await stopSpending(A.tenantId, "switched_off", null);
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(live.state).toBe("active");
    const conn = await marketing.metaAdsConnection({ authData: A.owner });
    const current = conn.accounts.find((x) => x.active);
    const other = conn.accounts.find((x) => !x.active);
    const page = conn.pages[0];
    if (!current || !other || !page) throw new Error("the fake lists two accounts and a page");
    expect(
      await outcomeOf(
        marketing.chooseMetaAdAccount(
          {
            idempotencyKey: idem(),
            accountChoice: other.choice,
            pageChoice: page.choice,
            version: conn.version,
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_meta_ads_account_in_use");
    const same = await marketing.chooseMetaAdAccount(
      {
        idempotencyKey: idem(),
        accountChoice: current.choice,
        pageChoice: page.choice,
        version: conn.version,
      },
      { authData: A.owner },
    );
    expect(same.adAccount?.maskedId).toBe("•••• 0400");
    // Paused, it spends nothing: only Meta's own refusal of that account is left.
    await marketing.pauseBoost(
      { idempotencyKey: idem(), boostId: live.id, version: live.version },
      { authData: A.owner },
    );
    expect(
      await outcomeOf(
        marketing.chooseMetaAdAccount(
          {
            idempotencyKey: idem(),
            accountChoice: other.choice,
            pageChoice: page.choice,
            version: same.version,
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_meta_ads_account_inactive");
  });

  it("a new connect keeps the ad account a boost runs in, or is refused when it can't reach it", async () => {
    await stopSpending(A.tenantId, "switched_off", null);
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(live.state).toBe("active");
    // Listed by Meta (though inactive): kept, where a plain connect would pick the one active account.
    await setBoostAccount(live.id, "act_900800700600");
    await connectMeta(A);
    const kept = await connectionOf(A);
    expect(kept).toMatchObject({ status: "connected", adAccountId: "act_900800700600" });
    // Not listed for this Meta login: refused, and the connection stays as it was.
    await setBoostAccount(live.id, "act_111222333444");
    const start = await marketing.connectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    const r = await handleMetaCallback({
      code: fake.issueCode(),
      state: new URL(start.authorizeUrl).searchParams.get("state") ?? "",
    });
    expect(r.outcome).toBe("refused");
    expect(r.location).toMatch(/metaAds=in_use$/);
    const after = await connectionOf(A);
    expect(after).toMatchObject({ status: "connected", adAccountId: "act_900800700600" });
    expect(after?.tokenBlob).toBe(kept?.tokenBlob);
    // Tidy up: stop the boost, then connect the one active account again.
    await setBoostAccount(live.id, "act_900800700600");
    await stopSpending(A.tenantId, "switched_off", null);
    await connectMeta(A);
    expect((await connectionOf(A))?.adAccountId).toBe(FAKE_AD_ACCOUNT_ID);
  });
});

describe("failures", () => {
  it("a Meta refusal leaves the boost failed and deletes what was made", async () => {
    const w = await waiting();
    const adSetsBefore = madeOnMeta("adset").length;
    const callsBefore = fake.calls.length;
    // The ad step (the last one) is refused: the campaign, ad set and creative were made by then.
    fake.failNext("/ads", { code: 100, message: "Invalid parameter" });
    const r = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(r.state).toBe("failed");
    expect(r.failureReason).toMatch(/Meta refused/);
    expect(madeOnMeta("adset")).toHaveLength(adSetsBefore + 1);
    const campaign = madeOnMeta("campaign").at(-1);
    const adset = madeOnMeta("adset").at(-1);
    const creative = madeOnMeta("adcreative").at(-1);
    expect(campaign?.deleted).toBe(true);
    expect(adset?.deleted).toBe(true);
    expect(creative?.deleted).toBe(true);
    // Newest first: the creative, then the ad set, then the campaign.
    const deletes = fake.calls
      .slice(callsBefore)
      .filter((c) => c.method === "DELETE")
      .map((c) => c.path);
    expect(deletes).toEqual([`/${creative?.id}`, `/${adset?.id}`, `/${campaign?.id}`]);
  });

  it("a launch stopped while it runs leaves the advert paused and schedules no message", async () => {
    const w = await waiting();
    const ownCampaigns = async () =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ n: string | number }[]>(
          "SELECT count(*) AS n FROM campaigns WHERE tenant_id = ?::uuid AND name = ?",
          [tid(em), "Boost · December trials"],
        ),
      );
    const before = Number((await ownCampaigns())[0]?.n ?? 0);
    let stopped = false;
    // The hourly check (or a disconnect) stops the launch half way, while Meta builds the advert.
    setMetaAdsFetchForTests(async (address, init) => {
      if (
        !stopped &&
        (init?.method ?? "GET") === "POST" &&
        new URL(address).pathname.endsWith("/ads")
      ) {
        stopped = true;
        await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
          em.execute(
            "UPDATE boosts SET state = 'failed', failure_reason = 'The launch stopped before it finished' WHERE tenant_id = ?::uuid AND state = 'launching'",
            [tid(em)],
          ),
        );
      }
      return fake.fetch(address, init);
    });
    try {
      expect(
        await outcomeOf(
          marketing.approveBoost(
            { idempotencyKey: idem(), boostId: w.id, version: w.version },
            { authData: A.admin },
          ),
        ),
      ).toBe("marketing_boost_changed_reload");
    } finally {
      setMetaAdsFetchForTests(fake.fetch);
    }
    expect(stopped).toBe(true);
    expect(madeOnMeta("campaign").at(-1)?.status).toBe("PAUSED");
    const after = await marketing.boost({ boostId: w.id }, { authData: A.owner });
    expect(after).toMatchObject({ state: "failed", campaignId: null });
    expect(Number((await ownCampaigns())[0]?.n ?? 0)).toBe(before);
  });

  it("a revoked token fails the launch, purges the token and asks for a reconnect", async () => {
    const w = await waiting();
    fake.revokeTokens();
    const r = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(r.state).toBe("failed");
    const c = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      loadMetaConnection(em),
    );
    expect(c).toMatchObject({ status: "needs_reconnect", tokenBlob: null });
    await connectMeta(A);
  });
});

describe("tenant isolation", () => {
  it("another academy can't read, approve, pause or list a boost", async () => {
    const w = await waiting();
    await setFlag(B.tenantId, "marketing.boost", true);
    expect(await outcomeOf(marketing.boost({ boostId: w.id }, { authData: B.owner }))).toBe(
      "marketing_boost_not_found",
    );
    expect(
      await outcomeOf(
        marketing.approveBoost(
          { idempotencyKey: idem(), boostId: w.id, version: w.version },
          { authData: B.admin },
        ),
      ),
    ).toBe("marketing_boost_not_found");
    expect(
      await outcomeOf(
        marketing.pauseBoost(
          { idempotencyKey: idem(), boostId: w.id, version: w.version },
          { authData: B.owner },
        ),
      ),
    ).toBe("marketing_boost_not_found");
    expect((await marketing.boosts({}, { authData: B.owner })).items).toEqual([]);
    const still = await marketing.boost({ boostId: w.id }, { authData: A.owner });
    expect(still.state).toBe("submitted");
  });
});

describe("disconnect", () => {
  it("pauses every running advert before the token goes", async () => {
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    await marketing.disconnectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
    const after = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(after).toMatchObject({ state: "paused", pauseReason: "disconnected" });
    expect(madeOnMeta("campaign").at(-1)?.status).toBe("PAUSED");
  });

  it("a disconnect while a launch runs stops it: the advert is never switched on", async () => {
    await connectMeta(A);
    const w = await waiting();
    // The grant removal at Meta fails (it is best effort), so the launch's token still works there.
    fake.failNext("/me/permissions", { code: 2, message: "Service temporarily unavailable" });
    let disconnected = false;
    setMetaAdsFetchForTests(async (url, init) => {
      if (
        !disconnected &&
        (init?.method ?? "GET") === "POST" &&
        new URL(url).pathname.endsWith("/ads")
      ) {
        disconnected = true;
        await marketing.disconnectMetaAds({ idempotencyKey: idem() }, { authData: A.owner });
      }
      return fake.fetch(url, init);
    });
    try {
      expect(
        await outcomeOf(
          marketing.approveBoost(
            { idempotencyKey: idem(), boostId: w.id, version: w.version },
            { authData: A.admin },
          ),
        ),
      ).toBe("marketing_boost_changed_reload");
    } finally {
      setMetaAdsFetchForTests(fake.fetch);
    }
    expect(disconnected).toBe(true);
    const campaign = madeOnMeta("campaign").at(-1);
    expect(campaign?.status).toBe("PAUSED");
    expect(
      fake.calls.some(
        (c) => c.method === "POST" && c.path === `/${campaign?.id}` && c.params.status === "ACTIVE",
      ),
    ).toBe(false);
    const after = await marketing.boost({ boostId: w.id }, { authData: A.owner });
    expect(after).toMatchObject({ state: "failed", campaignId: null });
    const c = await connectionOf(A);
    expect(c).toMatchObject({ status: "disconnected", tokenBlob: null });
  });
});

describe("the advert's picture and photo consent (b1)", () => {
  const pg = (xs: readonly string[]) => `{${xs.join(",")}}`;
  const athlete = () => newPublicId("athlete");

  /** A ready picture of an academy's media tagging `athletes` (bytes are not needed to check it). */
  async function addPicture(
    w: TestWorld,
    who: "none" | "staff" | "athletes",
    athletes: string[],
  ): Promise<string> {
    const key = `img_${letters(10)}${letters(6)}`;
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_images (tenant_id, key, file_id, people, athletes, width, height,
           created_by, created_at)
         VALUES (?::uuid, ?, ?, ?, ?::text[], 1600, 1067, ?::uuid, now())`,
        [
          tid(em),
          key,
          newPublicId("file"),
          who,
          pg(athletes),
          fromPublicId("user", newPublicId("user")),
        ],
      ),
    );
    return key;
  }

  /** The kept consent answer for an athlete, stamped now (what a fresh read or a withdrawal stores). */
  async function setCovered(w: TestWorld, athleteId: string, allowed: boolean): Promise<void> {
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_image_consents (tenant_id, athlete_id, allowed, checked_at)
         VALUES (?::uuid, ?, ?, now())
         ON CONFLICT (tenant_id, athlete_id) DO UPDATE SET allowed = EXCLUDED.allowed,
           checked_at = EXCLUDED.checked_at`,
        [tid(em), athleteId, allowed],
      ),
    );
  }

  const withPicture = (imageKey: string): InputOver => ({
    meta: { ...baseMeta(), imageKey, promote: "open_day" },
  });

  /** Put a picture on a boost that already runs (as if it had launched with it). */
  async function givePicture(boostId: string, key: string): Promise<void> {
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE boosts SET meta = jsonb_set(meta, '{imageKey}', to_jsonb(?::text))
          WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [key, tid(em), fromPublicId("boost", boostId)],
      ),
    );
  }

  beforeAll(async () => {
    await connectMeta(A);
    await setFlag(A.tenantId, "marketing.boost", true);
    await setFlag(A.tenantId, "marketing.metaAds", true);
  });

  it("a draft takes a picture of its own academy's media only, and says what it promotes", async () => {
    const mine = await addPicture(A, "none", []);
    const d = await marketing.createBoost(input(withPicture(mine)), { authData: A.owner });
    expect(d.meta).toMatchObject({ imageKey: mine, promote: "open_day" });
    expect(d.promote).toBe("open_day");
    expect(d.picture).toMatchObject({ key: mine, people: "none", ok: true, gone: false });
    const theirs = await addPicture(B, "none", []);
    expect(
      await outcomeOf(marketing.createBoost(input(withPicture(theirs)), { authData: A.owner })),
    ).toBe("marketing_boost_picture_missing");
    expect(
      await outcomeOf(
        marketing.createBoost(input(withPicture("stf_0000000001")), { authData: A.owner }),
      ),
    ).toBe("marketing_boost_invalid_input");
  });

  it("sending and approving refuse while one tagged athlete isn't covered; nothing reaches Meta", async () => {
    const maya = athlete();
    const hana = athlete();
    await setCovered(A, maya, true);
    await setCovered(A, hana, false);
    const key = await addPicture(A, "athletes", [maya, hana]);
    const d = await marketing.createBoost(input(withPicture(key)), { authData: A.owner });
    expect(d.picture?.ok).toBe(false);
    expect(d.picture?.athletes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: maya, covered: true }),
        expect.objectContaining({ id: hana, covered: false }),
      ]),
    );
    expect(
      await outcomeOf(
        marketing.submitBoost(
          { idempotencyKey: idem(), boostId: d.id, version: d.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_boost_picture_consent");
    await setCovered(A, hana, true);
    const sent = await marketing.submitBoost(
      { idempotencyKey: idem(), boostId: d.id, version: d.version },
      { authData: A.owner },
    );
    expect(sent.state).toBe("submitted");
    // Taken back before the approval: the approval refuses and Meta is never asked.
    await setCovered(A, hana, false);
    const before = madeOnMeta("campaign").length;
    expect(
      await outcomeOf(
        marketing.approveBoost(
          { idempotencyKey: idem(), boostId: sent.id, version: sent.version },
          { authData: A.admin },
        ),
      ),
    ).toBe("marketing_boost_picture_consent");
    expect(madeOnMeta("campaign")).toHaveLength(before);
    const still = await marketing.boost({ boostId: sent.id }, { authData: A.owner });
    expect(still.state).toBe("submitted");
  });

  it("an untagged picture of athletes never goes in an advert", async () => {
    // The table can't hold an upload of athletes with no tag (site_images_check: people =
    // 'athletes' exactly when athletes are tagged). The untagged case is a picture uploaded as
    // nobody that the website's draft uses as a picture of athletes, tagging no one: the strictest
    // declaration of all its uses (athletes, none tagged) is what Boost checks.
    const key = await addPicture(A, "none", []);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_documents (tenant_id, draft, version, updated_by, updated_at)
         VALUES (?::uuid, ?::jsonb, 1, ?::uuid, now())
         ON CONFLICT (tenant_id) DO UPDATE SET draft = EXCLUDED.draft`,
        [
          tid(em),
          JSON.stringify({
            blocks: [{ type: "image", image: { key, people: "athletes", athletes: [] } }],
          }),
          fromPublicId("user", A.owner.userID),
        ],
      ),
    );
    const d = await marketing.createBoost(input(withPicture(key)), { authData: A.owner });
    expect(
      await outcomeOf(
        marketing.submitBoost(
          { idempotencyKey: idem(), boostId: d.id, version: d.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_boost_picture_consent");
  });

  it("the picture step lists each picture's check, and only this academy's pictures", async () => {
    const layla = athlete();
    await setCovered(A, layla, true);
    const covered = await addPicture(A, "athletes", [layla]);
    const theirs = await addPicture(B, "none", []);
    const list = await marketing.boostPictures({ authData: A.owner });
    const mine = list.items.find((p) => p.key === covered);
    expect(mine).toMatchObject({ ok: true, people: "athletes" });
    expect(mine?.athletes).toEqual([expect.objectContaining({ id: layla, covered: true })]);
    expect(list.items.some((p) => p.key === theirs)).toBe(false);
    // Boost off: the list is refused like every other Boost read of pictures.
    await setFlag(A.tenantId, "marketing.boost", false);
    expect(await outcomeOf(marketing.boostPictures({ authData: A.owner }))).toBe(
      "marketing_boost_switched_off",
    );
    await setFlag(A.tenantId, "marketing.boost", true);
    expect(await outcomeOf(marketing.boostPictures({ authData: A.coach }))).toBe(
      "missing_permission",
    );
  });

  it("a consent taken back pauses the running advert at once; it runs again only once covered", async () => {
    const zayd = athlete();
    await setCovered(A, zayd, true);
    const key = await addPicture(A, "athletes", [zayd]);
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(live.state).toBe("active");
    await givePicture(live.id, key);
    // Another athlete's withdrawal, and a yes, change nothing.
    expect(
      await onBoostConsentChanged({
        version: 1,
        dedupeKey: idem(),
        tenantId: A.tenantId,
        athleteId: athlete(),
        kind: "photo",
        granted: false,
        occurredAt: new Date().toISOString(),
      }),
    ).toEqual({ stopped: 0 });
    expect(
      await onBoostConsentChanged({
        version: 1,
        dedupeKey: idem(),
        tenantId: A.tenantId,
        athleteId: zayd,
        kind: "marketing",
        granted: true,
        occurredAt: new Date().toISOString(),
      }),
    ).toEqual({ stopped: 0 });
    await setCovered(A, zayd, false);
    expect(
      await onBoostConsentChanged({
        version: 1,
        dedupeKey: idem(),
        tenantId: A.tenantId,
        athleteId: zayd,
        kind: "marketing",
        granted: false,
        occurredAt: new Date().toISOString(),
      }),
    ).toEqual({ stopped: 1 });
    const paused = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(paused).toMatchObject({ state: "paused", pauseReason: "consent_withdrawn" });
    expect(madeOnMeta("campaign").at(-1)?.status).toBe("PAUSED");
    expect(
      await outcomeOf(
        marketing.resumeBoost(
          { idempotencyKey: idem(), boostId: paused.id, version: paused.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_boost_picture_consent");
    await setCovered(A, zayd, true);
    const again = await marketing.resumeBoost(
      { idempotencyKey: idem(), boostId: paused.id, version: paused.version },
      { authData: A.owner },
    );
    expect(again.state).toBe("active");
    // An archived athlete is never shown either.
    await setCovered(A, zayd, false);
    const r = await onBoostAthleteUpdated({
      version: 1,
      dedupeKey: idem(),
      tenantId: A.tenantId,
      athleteId: zayd,
      scopePath: "root",
      firstName: "Zayd",
      lastName: "Test",
      dateOfBirth: "2014-01-01",
      gender: "male",
      photoConsent: true,
      selfUserId: null,
      status: "archived",
      occurredAt: new Date().toISOString(),
    });
    expect(r).toEqual({ stopped: 1 });
  });

  it("the hourly check pauses an advert whose picture's consent no longer covers advertising", async () => {
    const omar = athlete();
    await setCovered(A, omar, true);
    const key = await addPicture(A, "athletes", [omar]);
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    await givePicture(live.id, key);
    await setCovered(A, omar, false);
    await syncTenantBoosts(A.tenantId);
    const after = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(after).toMatchObject({ state: "paused", pauseReason: "consent_withdrawn" });
  });

  it("a launch whose picture can't be copied fails before anything is made on Meta", async () => {
    // A covered picture whose bytes are not in files: the signed link can't be made.
    const key = await addPicture(A, "none", []);
    const w = await waiting(withPicture(key));
    const before = madeOnMeta("campaign").length;
    const r = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    expect(r.state).toBe("failed");
    expect(r.failureReason ?? "").toContain("picture");
    expect(madeOnMeta("campaign")).toHaveLength(before);
  });

  it("keeps reach and the leads exactly as Meta reports them, and Meta's review as a word", async () => {
    const w = await waiting();
    const live = await marketing.approveBoost(
      { idempotencyKey: idem(), boostId: w.id, version: w.version },
      { authData: A.admin },
    );
    const campaign = madeOnMeta("campaign").at(-1);
    const ad = madeOnMeta("ad").at(-1);
    if (!campaign || !ad) throw new Error("made on Meta");
    fake.setInsights(campaign.id, {
      spend: "310.00",
      impressions: "15200",
      clicks: "312",
      reach: "9840",
    });
    fake.setReview(ad.id, "PENDING_REVIEW");
    const inReview = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(inReview.shownStatus).toBe("in_review");
    expect(inReview.metaReview).toBe("in_review");
    // No `lead` row from Meta: no figure, never a 0 Meta didn't report.
    expect(inReview.results).toMatchObject({
      spendMinor: 31_000,
      reach: 9_840,
      clicks: 312,
      signUps: null,
    });
    fake.setInsights(campaign.id, {
      spend: "310.00",
      impressions: "15200",
      clicks: "312",
      reach: "9840",
      leads: "11",
    });
    fake.setReview(ad.id, "ACTIVE");
    const stale = async () =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute(
          "UPDATE boosts SET results_at = NULL WHERE tenant_id = ?::uuid AND id = ?::uuid",
          [tid(em), fromPublicId("boost", live.id)],
        ),
      );
    await stale();
    const running = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(running.shownStatus).toBe("running");
    expect(running.results?.signUps).toBe(11);
    fake.setReview(ad.id, "DISAPPROVED");
    await stale();
    const refused = await marketing.boost({ boostId: live.id }, { authData: A.owner });
    expect(refused.shownStatus).toBe("not_approved");
    const list = await marketing.boosts({}, { authData: A.owner });
    expect(list.items.find((b) => b.id === live.id)?.shownStatus).toBe("not_approved");
  });

  it("a launch refused at switch-on with no stop to move it fails at once (not left launching)", async () => {
    const w = await waiting();
    let moved = false;
    const setAccount = async (id: string) =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute("UPDATE meta_ad_connections SET ad_account_id = ? WHERE tenant_id = ?::uuid", [
          id,
          tid(em),
        ]),
      );
    setMetaAdsFetchForTests(async (url, init) => {
      if (!moved && (init?.method ?? "GET") === "POST" && new URL(url).pathname.endsWith("/ads")) {
        moved = true;
        // The connection changes under the launch, and nothing stops the boost.
        await setAccount("act_900800700600");
      }
      return fake.fetch(url, init);
    });
    try {
      expect(
        await outcomeOf(
          marketing.approveBoost(
            { idempotencyKey: idem(), boostId: w.id, version: w.version },
            { authData: A.admin },
          ),
        ),
      ).toBe("marketing_boost_changed_reload");
    } finally {
      setMetaAdsFetchForTests(fake.fetch);
      await setAccount(FAKE_AD_ACCOUNT_ID);
    }
    expect(moved).toBe(true);
    const after = await marketing.boost({ boostId: w.id }, { authData: A.owner });
    expect(after).toMatchObject({
      state: "failed",
      failureReason: "The launch stopped before it finished",
    });
    expect(madeOnMeta("campaign").at(-1)?.deleted).toBe(true);
  });
});
