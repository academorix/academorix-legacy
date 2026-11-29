import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { BoostPicture, MetaAdsView } from "@academorix/api";
import { BOOST_STATES, boostShownStatus, META_AGE_MIN, type BoostState } from "@academorix/domain";

import {
  AD_CHANNELS,
  AUDIENCE_AGE_FLOOR,
  AUDIENCE_ROWS,
  BOOST_STATUS_LOOK,
  META_RETURN_KIND,
  approvalWording,
  audienceChoices,
  audienceProblems,
  chosenAudience,
  boostPreview,
  boostRowActions,
  boostTotals,
  budgetProblems,
  channelsHrefFor,
  comingChannels,
  detailApprovalNote,
  emptyBoostFlow,
  flowDays,
  mayDecide,
  mayStartBoost,
  metaCardState,
  metaRefusalWord,
  metaReturnWord,
  pictureGate,
  promoteProblems,
  toBoostInput,
  type BoostFlowValues,
} from "./ads-model";

/** The server's audiences as `GET /marketing/meta-ads` lists them (round 2). */
const SERVER_AUDIENCES: MetaAdsView["boostAudiences"] = [
  { id: "guardians_nearby", ageMin: 18 },
  { id: "adults_18_plus", ageMin: 18 },
];

const meta = (over: Partial<MetaAdsView> = {}): MetaAdsView => ({
  available: true,
  boostAvailable: true,
  configured: true,
  hasApp: true,
  canManage: true,
  status: "connected",
  statusReason: null,
  adAccount: { name: "Elite Sports Academy", currency: "AED", maskedId: "•••• 4821" },
  page: { name: "Elite Sports Academy" },
  accounts: [],
  pages: [],
  connectedByName: "Dalia Ghanem",
  connectedAt: "2026-11-18T08:00:00.000Z",
  accessEndsAt: "2027-01-17T08:00:00.000Z",
  boostApproval: { secondApproverRequired: false, canSelfApprove: true },
  boostAudiences: SERVER_AUDIENCES,
  version: 3,
  ...over,
});

const picture = (over: Partial<BoostPicture> = {}): BoostPicture => ({
  key: "img_0000000001",
  people: "athletes",
  ok: true,
  athletes: [
    { id: "ath_1", name: "Maya Haddad", covered: true },
    { id: "ath_2", name: "Layla Hassan", covered: true },
  ],
  url: null,
  gone: false,
  ...over,
});

const filled = (over: Partial<BoostFlowValues> = {}): BoostFlowValues => ({
  ...emptyBoostFlow("https://elitesports.academorix.com/open-day"),
  promote: "open_day",
  name: "Open day, Sat 13 Dec",
  headline: "Open day at Marina, Sat 13 Dec",
  primaryText: "Meet our coaches and try every programme. Free, 09:00 to 13:00.",
  audience: "guardians_nearby",
  venue: "scp_marina",
  radiusKm: 8,
  totalMinor: 60_000,
  startsOn: "2026-12-01",
  endsOn: "2026-12-12",
  ...over,
});

describe("channels (CTO 29 Nov)", () => {
  it("lists Meta as the one live channel, and Google Ads and TikTok as Coming", () => {
    assert.deepEqual(
      AD_CHANNELS.filter((c) => c.state === "live").map((c) => c.id),
      ["meta"],
    );
    assert.deepEqual(
      comingChannels().map((c) => c.id),
      ["google_ads", "tiktok"],
    );
    // Each Coming entry is backed by the issue that builds it (CTO 29 Nov).
    assert.deepEqual(
      comingChannels().map((c) => c.issue),
      ["ACA-2845", "ACA-2846"],
    );
  });

  it("never lists Snapchat, in the model or in the Channels tab's words", () => {
    assert.ok(!AD_CHANNELS.some((c) => /snap/i.test(c.id)));
    for (const file of ["./channels-tab.tsx", "./ads-view.tsx", "./ads-model.ts"]) {
      const text = readFileSync(new URL(file, import.meta.url), "utf8");
      assert.ok(!/snap/i.test(text.replace(/never lists Snapchat/g, "")), `${file} names Snapchat`);
    }
  });
});

describe("the Meta card", () => {
  it("draws each state from the server's answers", () => {
    assert.equal(metaCardState(meta({ available: false }), false), "off");
    assert.equal(metaCardState(meta({ configured: false }), false), "off");
    assert.equal(metaCardState(meta({ hasApp: false }), false), "needs_app");
    assert.equal(metaCardState(meta({ status: "never" }), false), "not_connected");
    assert.equal(metaCardState(meta({ status: "disconnected" }), false), "not_connected");
    assert.equal(metaCardState(meta({ status: "never" }), true), "connecting");
    assert.equal(metaCardState(meta({ status: "pending" }), true), "choose");
    assert.equal(metaCardState(meta({ status: "connected" }), false), "connected");
    assert.equal(metaCardState(meta({ status: "needs_reconnect" }), false), "expired");
    assert.equal(metaCardState(meta({ status: "needs_reconnect" }), true), "connecting");
  });

  it("starts a boost only with Boost on and an ad account chosen", () => {
    assert.equal(mayStartBoost(meta()), true);
    assert.equal(mayStartBoost(meta({ boostAvailable: false })), false);
    assert.equal(mayStartBoost(meta({ status: "pending" })), false);
    assert.equal(mayStartBoost(meta({ status: "needs_reconnect" })), false);
    assert.equal(mayStartBoost(meta({ hasApp: false })), false);
  });

  it("reads the ?metaAds= word Meta's sign-in returns with, and moves it to Channels", () => {
    assert.equal(metaReturnWord("?metaAds=connected"), "connected");
    assert.equal(metaReturnWord("?tab=x&metaAds=in_use"), "in_use");
    assert.equal(metaReturnWord("?metaAds=<script>"), null);
    assert.equal(metaReturnWord(""), null);
    assert.equal(channelsHrefFor("?metaAds=in_use"), "/marketing/ads?tab=channels&metaAds=in_use");
    assert.equal(channelsHrefFor("?metaAds=whatever"), null);
    assert.equal(META_RETURN_KIND.in_use, "warning");
    assert.equal(META_RETURN_KIND.failed, "danger");
    assert.equal(META_RETURN_KIND.connected, "success");
  });

  it("words the in-use refusal itself, the same as the in_use return", () => {
    assert.equal(metaRefusalWord("marketing_meta_ads_account_in_use"), "in_use");
    assert.equal(metaRefusalWord("marketing_meta_ads_reconnect"), "reconnect");
    assert.equal(metaRefusalWord("marketing_boost_invalid_input"), null);
    assert.equal(metaRefusalWord(undefined), null);
  });
});

describe("status words", () => {
  it("gives every shown status a word, an icon and a tone (never colour alone)", () => {
    const shown = new Set(
      BOOST_STATES.flatMap((s) => [
        boostShownStatus(s, true, null),
        boostShownStatus(s, true, "approved"),
        boostShownStatus(s, true, "not_approved"),
        boostShownStatus(s, false, null),
      ]),
    );
    for (const s of shown) {
      const look = BOOST_STATUS_LOOK[s];
      assert.ok(look, `${s} has a look`);
      assert.ok(look.icon, `${s} has an icon`);
    }
    const en = JSON.parse(
      readFileSync(
        new URL("../../../../../../../packages/figentra/i18n/locales/en.json", import.meta.url),
        "utf8",
      ),
    );
    for (const s of Object.keys(BOOST_STATUS_LOOK))
      assert.equal(typeof en[`marketing.ads.status.${s}`], "string", `a word for ${s}`);
    assert.equal(en["marketing.ads.status.in_review"], "In review by Meta");
    assert.equal(en["marketing.ads.status.not_approved"], "Not approved by Meta");
  });

  it("offers pause, resume and end only where the boost's life allows it", () => {
    assert.deepEqual(boostRowActions("active", true), {
      pause: true,
      resume: false,
      end: true,
      submit: false,
      cancel: false,
    });
    assert.deepEqual(boostRowActions("paused", true), {
      pause: false,
      resume: true,
      end: true,
      submit: false,
      cancel: false,
    });
    assert.deepEqual(boostRowActions("draft", true), {
      pause: false,
      resume: false,
      end: false,
      submit: true,
      cancel: true,
    });
    const closed: readonly BoostState[] = ["ended", "failed", "cancelled", "launching"];
    for (const s of closed)
      assert.deepEqual(Object.values(boostRowActions(s, true)), [
        false,
        false,
        false,
        false,
        false,
      ]);
    // Without the server's yes nothing is offered.
    assert.deepEqual(Object.values(boostRowActions("active", false)), [
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("lets only the server's canApprove decide a boost waiting for approval", () => {
    assert.equal(mayDecide("submitted", true), true);
    assert.equal(mayDecide("submitted", false), false);
    assert.equal(mayDecide("draft", true), false);
  });

  it("words the New boost drawer's approval from the server's boostApproval, in both modes", () => {
    assert.equal(approvalWording({ secondApproverRequired: false, canSelfApprove: true }), "self");
    assert.equal(
      approvalWording({ secondApproverRequired: true, canSelfApprove: false }),
      "second_approver",
    );
    assert.equal(
      approvalWording({ secondApproverRequired: false, canSelfApprove: false }),
      "approver",
    );
    // The server's yes wins: the console never second-guesses it from the setting.
    assert.equal(approvalWording({ secondApproverRequired: true, canSelfApprove: true }), "self");
  });

  it("notes a waiting boost's approval from the server's answers only", () => {
    const d = (
      over: Partial<Parameters<typeof detailApprovalNote>[0]>,
    ): Parameters<typeof detailApprovalNote>[0] => ({
      state: "submitted",
      canApprove: false,
      approveNeedsStepUp: false,
      secondApproverRequired: false,
      ...over,
    });
    assert.equal(detailApprovalNote(d({ canApprove: true, approveNeedsStepUp: true })), "self");
    assert.equal(detailApprovalNote(d({ canApprove: true })), null);
    assert.equal(detailApprovalNote(d({ secondApproverRequired: true })), "second_approver");
    assert.equal(detailApprovalNote(d({})), "approver");
    for (const state of BOOST_STATES.filter((s) => s !== "submitted"))
      assert.equal(detailApprovalNote(d({ state, canApprove: true })), null);
  });

  it("adds Meta's figures as Meta reports them, never across currencies", () => {
    const r = (spendMinor: number, currency = "AED") => ({
      results: {
        spendMinor,
        currency,
        impressions: 0,
        clicks: 10,
        reach: 100,
        signUps: null,
        updatedAt: null,
      },
    });
    assert.deepEqual(boostTotals([r(31_000), r(25_000), { results: null }]), {
      reach: 200,
      clicks: 20,
      signUps: 0,
      spend: { currency: "AED", amountMinor: 56_000 },
      any: true,
    });
    assert.equal(boostTotals([r(1), r(2, "SAR")]).spend, null);
    assert.equal(boostTotals([]).any, false);
  });
});

describe("the consent gate (picture step)", () => {
  it("passes no picture, and a picture everyone's consent covers", () => {
    assert.deepEqual(pictureGate(null), { ok: true, blocked: [], gone: false });
    assert.equal(pictureGate(picture()).ok, true);
    assert.equal(pictureGate(picture({ people: "none", athletes: [] })).ok, true);
  });

  it("shuts Continue on a picture one athlete's consent doesn't cover, and names them", () => {
    const g = pictureGate(
      picture({
        ok: false,
        athletes: [
          { id: "ath_1", name: "Maya Haddad", covered: true },
          { id: "ath_3", name: "Hana Suzuki", covered: false },
        ],
      }),
    );
    assert.equal(g.ok, false);
    assert.deepEqual(g.blocked, ["Hana Suzuki"]);
  });

  it("follows the server's check, never its own count, and refuses a removed picture", () => {
    // The server said no (an untagged athlete, say) though no listed athlete is uncovered.
    assert.equal(pictureGate(picture({ ok: false })).ok, false);
    assert.equal(pictureGate(picture({ gone: true })).ok, false);
    assert.equal(pictureGate(picture({ gone: true })).gone, true);
  });
});

describe("the under-18 lock (audience step)", () => {
  it("is fixed at 18, the domain's floor, and has no control", () => {
    assert.equal(AUDIENCE_AGE_FLOOR, 18);
    assert.equal(AUDIENCE_AGE_FLOOR, META_AGE_MIN);
    const row = AUDIENCE_ROWS.find((r) => r.id === "under_18");
    assert.ok(row);
    assert.equal(row.locked, true);
  });

  it("sends no age field: nothing the drawer sends can lower the floor", () => {
    const input = toBoostInput(filled(), {
      idempotencyKey: "k1",
      toInstant: (wall) => `${wall}:00.000Z`,
      place: { lat: 25.08, lng: 55.14 },
    });
    assert.ok(input?.meta);
    assert.deepEqual(Object.keys(input.meta).sort(), [
      "area",
      "audience",
      "dailyBudgetMinor",
      "headline",
      "imageKey",
      "link",
      "primaryText",
      "promote",
    ]);
    // No age_min, ageMin, minAge or the like anywhere in what is sent.
    assert.ok(!/"(age[A-Za-z_]*|[a-z]+Age)"\s*:/i.test(JSON.stringify(input)));
    assert.deepEqual(input.meta.area, { latitude: 25.08, longitude: 55.14, radiusKm: 8 });
  });

  it("asks for a venue with a place and 1 to 80 km", () => {
    const placed = (v: string) => v === "scp_marina";
    const who = { audience: "adults_18_plus" };
    const c = SERVER_AUDIENCES;
    assert.deepEqual(audienceProblems({ ...who, venue: "scp_marina", radiusKm: 8 }, placed, c), []);
    assert.deepEqual(audienceProblems({ ...who, venue: "scp_home", radiusKm: 8 }, placed, c), [
      "venue",
    ]);
    assert.deepEqual(audienceProblems({ ...who, venue: "scp_marina", radiusKm: 0 }, placed, c), [
      "radius",
    ]);
    assert.deepEqual(audienceProblems({ ...who, venue: "", radiusKm: null }, placed, c), [
      "venue",
      "radius",
    ]);
  });
});

describe("who sees the advert (round 2): only the server's audiences", () => {
  const placed = (v: string) => v === "scp_marina";

  it("offers exactly the server's list, in its order, and starts with none chosen", () => {
    assert.deepEqual(
      audienceChoices(SERVER_AUDIENCES).map((c) => c.id),
      ["guardians_nearby", "adults_18_plus"],
    );
    assert.deepEqual(audienceChoices(null), []);
    // A server that offers one audience: the step offers that one only.
    const one: MetaAdsView["boostAudiences"] = [{ id: "adults_18_plus", ageMin: 18 }];
    assert.deepEqual(
      audienceChoices(one).map((c) => c.id),
      ["adults_18_plus"],
    );
    assert.equal(emptyBoostFlow("https://x.example/").audience, "");
    for (const c of audienceChoices(SERVER_AUDIENCES)) assert.equal(c.ageMin, 18);
  });

  it("asks for an audience the server offers; a made-up one is never accepted", () => {
    const v = { venue: "scp_marina", radiusKm: 8 };
    const one: MetaAdsView["boostAudiences"] = [{ id: "adults_18_plus", ageMin: 18 }];
    for (const audience of ["", "everyone", "under_18", "ADULTS_18_PLUS"])
      assert.deepEqual(audienceProblems({ ...v, audience }, placed, SERVER_AUDIENCES), [
        "audience",
      ]);
    // Known to the domain but not offered by this server: not accepted either.
    assert.deepEqual(audienceProblems({ ...v, audience: "guardians_nearby" }, placed, one), [
      "audience",
    ]);
    assert.equal(chosenAudience("guardians_nearby", SERVER_AUDIENCES), "guardians_nearby");
    assert.equal(chosenAudience("everyone", SERVER_AUDIENCES), null);
  });

  it("sends the chosen audience and nothing without one", () => {
    const ctx = {
      idempotencyKey: "k",
      toInstant: (w: string) => `${w}:00.000Z`,
      place: { lat: 25.08, lng: 55.14 },
    };
    assert.equal(toBoostInput(filled(), ctx)?.meta?.audience, "guardians_nearby");
    assert.equal(
      toBoostInput(filled({ audience: "adults_18_plus" }), ctx)?.meta?.audience,
      "adults_18_plus",
    );
    assert.equal(toBoostInput(filled({ audience: "" }), ctx), null);
    assert.equal(toBoostInput(filled({ audience: "under_18" }), ctx), null);
  });
});

describe("the New boost flow", () => {
  it("checks what is promoted and said", () => {
    assert.deepEqual(promoteProblems(filled()), []);
    assert.deepEqual(promoteProblems(filled({ promote: "", headline: "x".repeat(41) })), [
      "promote",
      "headline",
    ]);
    assert.deepEqual(promoteProblems(filled({ link: "http://elite.example" })), ["link"]);
    assert.deepEqual(promoteProblems(filled({ link: "https://localhost" })), ["link"]);
    assert.deepEqual(promoteProblems(filled({ name: " " })), ["name"]);
  });

  it("spreads the total over the academy's days, in integer minor units", () => {
    assert.equal(flowDays("2026-12-01", "2026-12-12"), 12);
    assert.equal(flowDays("2026-12-12", "2026-12-01"), 0);
    assert.deepEqual(budgetProblems(filled(), "2026-11-29", "AED"), []);
    assert.deepEqual(budgetProblems(filled({ startsOn: "2026-11-01" }), "2026-11-29", "AED"), [
      "startPast",
    ]);
    assert.deepEqual(budgetProblems(filled({ endsOn: "2027-01-30" }), "2026-11-29", "AED"), [
      "tooLong",
    ]);
    assert.deepEqual(budgetProblems(filled({ totalMinor: 500 }), "2026-11-29", "AED"), [
      "dailyLow",
    ]);
    assert.deepEqual(budgetProblems(filled({ totalMinor: null }), "2026-11-29", "AED"), ["total"]);
    const input = toBoostInput(filled(), {
      idempotencyKey: "k1",
      toInstant: (wall) => `${wall}:00.000Z`,
      place: { lat: 25.08, lng: 55.14 },
    });
    // 12 days (00:00 on the first to 23:59 on the last): AED 600.00 → AED 50.00 a day, rounded down.
    assert.equal(input?.meta?.dailyBudgetMinor, 5_000);
    assert.equal(Number.isSafeInteger(input?.meta?.dailyBudgetMinor), true);
    assert.equal(input?.meta?.imageKey, null);
  });

  it("sends nothing without a venue's place or the dates", () => {
    const ctx = { idempotencyKey: "k", toInstant: (w: string) => `${w}:00.000Z`, place: null };
    assert.equal(toBoostInput(filled(), ctx), null);
    assert.equal(
      toBoostInput(filled({ startsOn: "" }), {
        ...ctx,
        toInstant: () => null,
        place: { lat: 1, lng: 1 },
      }),
      null,
    );
  });
});

describe("the live preview beside the drawer", () => {
  it("draws the words as typed and the link's host, with no picture chosen yet", () => {
    const m = boostPreview(
      filled({
        headline: "  Open day at Marina  ",
        primaryText: "Meet our coaches. ",
        imageKey: "",
      }),
      [picture()],
    );
    assert.equal(m.headline, "Open day at Marina");
    assert.equal(m.text, "Meet our coaches.");
    assert.equal(m.host, "elitesports.academorix.com");
    assert.deepEqual(m.picture, { kind: "none" });
  });

  it("shows a picture only while everyone's consent covers it", () => {
    const covered = picture({ url: "https://files.example/thumb.jpg" });
    assert.deepEqual(boostPreview(filled({ imageKey: covered.key }), [covered]).picture, {
      kind: "shown",
      url: "https://files.example/thumb.jpg",
    });
    const refused = picture({
      ok: false,
      url: "https://files.example/thumb.jpg",
      athletes: [{ id: "ath_3", name: "Hana Suzuki", covered: false }],
    });
    // A picture whose check fails is never drawn: not its thumbnail, not a name.
    const blocked = boostPreview(filled({ imageKey: refused.key }), [refused]);
    assert.deepEqual(blocked.picture, { kind: "blocked" });
    assert.equal(JSON.stringify(blocked).includes("thumb.jpg"), false);
    assert.equal(JSON.stringify(blocked).includes("Hana"), false);
    const gone = picture({ gone: true, url: "https://files.example/thumb.jpg" });
    assert.deepEqual(boostPreview(filled({ imageKey: gone.key }), [gone]).picture, {
      kind: "blocked",
    });
    assert.deepEqual(boostPreview(filled({ imageKey: "img_0000000009" }), [covered]).picture, {
      kind: "blocked",
    });
  });

  it("names no host until the link is an advert link", () => {
    assert.equal(boostPreview(filled({ link: "https://" }), []).host, "");
    assert.equal(boostPreview(filled({ link: "javascript:alert(1)" }), []).host, "");
    assert.equal(boostPreview(filled({ link: "http://elitesports.academorix.com" }), []).host, "");
  });
});
