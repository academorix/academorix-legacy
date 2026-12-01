import { firstPartialMonthMinor, installOffer } from "@academorix/domain";
import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, tenancy } from "~encore/clients";

import {
  authAs,
  gateTestOperator,
  grant,
  idem,
  moduleOverride,
  outcomeOf,
  refusalCode,
  testSlug,
} from "../../../../../service-kit/testing";
import { getOrm as websiteOrm } from "../../../../../../sites/website/src/database/orm";
import { assertAppsStoreOpen, overrideAddOnBillingReady } from "../actions/add-on-install";
import { getOrm } from "../../../database/orm";

/*
 * Installing an app of the Apps store from the console (add-on-install.ts, ACA-2606). HIGH: install
 * and money. Threat model: a member forges the academy, the price or the plan in the request; a
 * member without billing rights adds a paid app; a Coming or unpriced app is added; another academy
 * reads or answers this academy's requests; a replay adds twice; a paid app is turned on that no
 * invoice charges for; the endpoints answer in production while the store is closed there. The
 * server decides each from the session, the price book and the one status source, and these tests
 * pin that down. Real tenancy endpoints; the Ops status chip of Live streaming is switched in the
 * website's own table, and its pilot switch (and Wearables' module switch) through config as an
 * operator would. Nothing charges a console install yet (`ADD_ON_BILLING_READY` is off), so
 * the first block proves every paid install and request is refused; the rest run the install path
 * with the switch on (`overrideAddOnBillingReady`), as it will run once add-on billing lands.
 */

beforeAll(() => overrideAddOnBillingReady(true));
afterAll(() => overrideAddOnBillingReady(null));

const CHIP = "/pricing/add-ons/live-streaming";

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string, name = `${tag} ${role}`) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      name,
      grants: [grant(role, t.rootPath)],
    });
  /** The add-ons running now, by id. */
  const running = async () =>
    (await tenancy.academyAddOnsInternal({ tenantId: t.tenantId })).addOns
      .filter((x) => x.active)
      .map((x) => x.id);
  return {
    ...t,
    owner: as("owner"),
    admin: as("admin"),
    coach: as("coach", "Mariam Saleh"),
    guardian: as("guardian"),
    running,
  };
}

/** Set a platform switch at the global layer as an operator would (null: back to the default). */
async function setGlobalFlag(key: string, value: boolean | null) {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "add-on install test" },
    { authData: gateTestOperator },
  );
}

/** Set (or clear back to Live) the Ops status chip of Live streaming. */
async function setLiveStreamingChip(status: "live" | "coming") {
  await withGlobal(await websiteOrm(), (em) =>
    em.execute(
      `INSERT INTO website_status_chips (key, label, kind, status, notes, changed_by, changed_at, reason)
       VALUES (?, 'Add-on: Live streaming', 'page', ?, '{}', NULL, now(), 'add-on install test')
       ON CONFLICT (key) DO UPDATE SET status = EXCLUDED.status, changed_at = now()`,
      [CHIP, status],
    ),
  );
}

describe("while add-on billing is not ready, nothing paid is added (D1)", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    overrideAddOnBillingReady(false);
    A = await academy("aobp");
  });
  afterAll(() => overrideAddOnBillingReady(true));

  it("an owner's quote is refused as billing_pending: no Add, no invoice promise", async () => {
    const q = await tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.owner });
    expect(q.canManage).toBe(true);
    expect(q.decision).toBe("refused");
    expect(q.refusal).toBe("billing_pending");
  });

  it("an owner's install is refused and the app stays off; a replay of the same key too", async () => {
    const key = idem();
    for (let i = 0; i < 2; i++)
      expect(
        await outcomeOf(
          tenancy.installAddOn({ idempotencyKey: key, addOn: "own_domain" }, { authData: A.owner }),
        ),
      ).toBe("tenancy_add_on_billing_pending");
    expect(await A.running()).not.toContain("own_domain");
  });

  it("a coach cannot ask for a paid app either: nothing to approve that would be charged", async () => {
    const q = await tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.coach });
    expect(q.refusal).toBe("billing_pending");
    expect(
      await outcomeOf(
        tenancy.requestAddOn(
          { idempotencyKey: idem(), addOn: "own_domain" },
          { authData: A.coach },
        ),
      ),
    ).toBe("tenancy_add_on_billing_pending");
    expect((await tenancy.addOnRequests({ authData: A.owner })).requests).toEqual([]);
  });

  it("the other refusals are unchanged: a family member is still staff_only", async () => {
    expect(
      await outcomeOf(tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.guardian })),
    ).toBe("tenancy_add_on_staff_only");
  });
});

describe("the production switch (D2)", () => {
  it("closed in production: every endpoint's gate answers not_found", async () => {
    expect(await outcomeOf(Promise.resolve().then(() => assertAppsStoreOpen(true)))).toBe(
      "tenancy_apps_store_closed",
    );
  });

  it("open everywhere else, so this test environment serves the endpoints", () => {
    expect(() => assertAppsStoreOpen(false)).not.toThrow();
    expect(() => assertAppsStoreOpen()).not.toThrow();
  });
});

describe("the quote: the academy, the plan and the price are the server's", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    A = await academy("aoqa");
    B = await academy("aoqb");
  });

  it("an owner's quote names their session's academy, the price book's price and the first partial month", async () => {
    const q = await tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.owner });
    expect(q.academy.id).toBe(A.tenantId);
    expect(q.academy.name).toBe("aoqa academy");
    expect(q.appId).toBe("own-domain");
    expect(q.status).toBe("live");
    expect(q.canManage).toBe(true);
    expect(q.decision).toBe("install");
    // A new academy is on its trial plan (Pro), which sells Own domain at a price.
    expect(q.academy.plan).toBe("pro");
    const offer = installOffer("own_domain", "pro");
    expect(offer.kind).toBe("price");
    expect(q.offer.kind).toBe(offer.kind);
    expect(q.offer.amountMinor).toBe(offer.kind === "price" ? offer.amountMinor : null);
    expect(q.offer.currency).toBe("AED");
    expect(Number.isSafeInteger(q.firstPartialMinor)).toBe(true);
    expect(q.firstPartialMinor).toBe(firstPartialMonthMinor(offer, new Date()));
    expect(q.access?.changes).toEqual(["academy_address"]);
  });

  it("a tenant id sent with the quote is ignored: the answer is still the session's academy", async () => {
    const forged = { addOn: "own_domain", tenantId: B.tenantId, plan: "enterprise" };
    const q = await tenancy.addOnInstallQuote(forged, { authData: A.owner });
    expect(q.academy.id).toBe(A.tenantId);
    expect(q.academy.name).toBe("aoqa academy");
  });

  it("a coach's quote offers a request, not an install", async () => {
    const q = await tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.coach });
    expect(q.canManage).toBe(false);
    expect(q.decision).toBe("request");
  });

  it("a family member gets no quote, and an unknown app is not found", async () => {
    expect(
      await outcomeOf(tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.guardian })),
    ).toBe("tenancy_add_on_staff_only");
    expect(
      await outcomeOf(tenancy.addOnInstallQuote({ addOn: "own-domain" }, { authData: A.owner })),
    ).toBe("tenancy_unknown_add_on");
    expect(
      await outcomeOf(tenancy.addOnInstallQuote({ addOn: "nope" }, { authData: A.owner })),
    ).toBe("tenancy_unknown_add_on");
  });
});

describe("install: only an owner, only a Live priced app, never a client price or tenant", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    A = await academy("aoia");
    B = await academy("aoib");
  });
  afterAll(async () => {
    await setLiveStreamingChip("live");
  });

  it("the server ignores a client-sent tenant, price and plan", async () => {
    const forged = {
      idempotencyKey: idem(),
      addOn: "own_domain",
      tenantId: B.tenantId,
      amountMinor: 1,
      priceMinor: 1,
      plan: "enterprise",
    };
    const r = await tenancy.installAddOn(forged, { authData: A.owner });
    expect(r.addOn.id).toBe("own_domain");
    expect(r.addOn.active).toBe(true);
    expect(r.addOn.source).toBe("purchase");
    expect(r.quote.academy.id).toBe(A.tenantId);
    expect(r.quote.offer.amountMinor).not.toBe(1);
    expect(await A.running()).toContain("own_domain");
    expect(await B.running()).not.toContain("own_domain");
  });

  it("an app this environment can't run is Coming here and never installed (ACA-2971)", async () => {
    // `encore test` has no WhatsApp phone number id, like production today.
    const quote = await tenancy.addOnInstallQuote(
      { addOn: "whatsapp_number" },
      { authData: A.owner },
    );
    expect(quote).toMatchObject({ status: "coming", decision: "refused", refusal: "coming" });
    expect(quote.offer.amountMinor).toBeNull();
    expect(
      await outcomeOf(
        tenancy.installAddOn(
          { idempotencyKey: idem(), addOn: "whatsapp_number" },
          { authData: A.owner },
        ),
      ),
    ).toBe("tenancy_add_on_coming");
    expect(await A.running()).not.toContain("whatsapp_number");
  });

  it("a replay with the same key adds it once; adding it again is refused as running", async () => {
    const key = idem();
    const first = await tenancy.installAddOn(
      { idempotencyKey: key, addOn: "white_label" },
      { authData: A.owner },
    );
    const again = await tenancy.installAddOn(
      { idempotencyKey: key, addOn: "white_label" },
      { authData: A.owner },
    );
    expect(again.addOn.since).toBe(first.addOn.since);
    expect(
      await outcomeOf(
        tenancy.installAddOn(
          { idempotencyKey: idem(), addOn: "white_label" },
          { authData: A.owner },
        ),
      ),
    ).toBe("tenancy_add_on_running");
  });

  it("a non-owner cannot install: an admin (no billing), a coach and a family member are refused", async () => {
    for (const who of [A.admin, A.coach, A.guardian]) {
      const out = await outcomeOf(
        tenancy.installAddOn({ idempotencyKey: idem(), addOn: "email_sender" }, { authData: who }),
      );
      expect(out).toBe("missing_permission");
    }
    expect(await A.running()).not.toContain("email_sender");
  });

  it("an owner granted on one branch only cannot add an app for the whole academy", async () => {
    const team = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: A.rootScopeId, name: "Under 12" },
      { authData: A.owner },
    );
    const teamOwner = authAs({
      tenantID: A.tenantId,
      userID: newPublicId("user"),
      grants: [grant("owner", team.path)],
    });
    expect(
      await outcomeOf(
        tenancy.installAddOn(
          { idempotencyKey: idem(), addOn: "email_sender" },
          { authData: teamOwner },
        ),
      ),
    ).toBe("missing_permission");
    const q = await tenancy.addOnInstallQuote({ addOn: "email_sender" }, { authData: teamOwner });
    expect(q.canManage).toBe(false);
    expect(await A.running()).not.toContain("email_sender");
  });

  it("a Coming app (its Ops chip off) is refused and its quote carries no price", async () => {
    await setLiveStreamingChip("coming");
    const q = await tenancy.addOnInstallQuote({ addOn: "live_streaming" }, { authData: A.owner });
    expect(q.status).toBe("coming");
    expect(q.decision).toBe("refused");
    expect(q.refusal).toBe("coming");
    expect(q.offer.amountMinor).toBeNull();
    expect(q.firstPartialMinor).toBeNull();
    expect(
      await outcomeOf(
        tenancy.installAddOn(
          { idempotencyKey: idem(), addOn: "live_streaming" },
          { authData: A.owner },
        ),
      ),
    ).toBe("tenancy_add_on_coming");
    expect(await A.running()).not.toContain("live_streaming");
    // A request for a Coming app is refused too.
    expect(
      await outcomeOf(
        tenancy.requestAddOn(
          { idempotencyKey: idem(), addOn: "live_streaming" },
          { authData: A.coach },
        ),
      ),
    ).toBe("tenancy_add_on_coming");
  });

  it("an app its pilot switch holds back is Coming, whatever its chip, and comes back with it", async () => {
    // CTO ruling 3: the store shows Live streaming Coming while apps.liveStreaming.live is off, so
    // the server does too: no price, no install, no request.
    await setLiveStreamingChip("live");
    await setGlobalFlag("apps.liveStreaming.live", false);
    try {
      const q = await tenancy.addOnInstallQuote({ addOn: "live_streaming" }, { authData: A.owner });
      expect(q.status).toBe("coming");
      expect(q.refusal).toBe("coming");
      expect(q.offer.amountMinor).toBeNull();
      expect(q.firstPartialMinor).toBeNull();
      expect(
        await outcomeOf(
          tenancy.installAddOn(
            { idempotencyKey: idem(), addOn: "live_streaming" },
            { authData: A.owner },
          ),
        ),
      ).toBe("tenancy_add_on_coming");
      expect(
        await outcomeOf(
          tenancy.requestAddOn(
            { idempotencyKey: idem(), addOn: "live_streaming" },
            { authData: A.coach },
          ),
        ),
      ).toBe("tenancy_add_on_coming");
      expect(await A.running()).not.toContain("live_streaming");
    } finally {
      await setGlobalFlag("apps.liveStreaming.live", null);
    }
    const back = await tenancy.addOnInstallQuote(
      { addOn: "live_streaming" },
      { authData: A.owner },
    );
    expect(back.status).toBe("live");
    expect(back.refusal).not.toBe("coming");
  });

  it("Wearables follows its module switch for the academy: off, it is Coming", async () => {
    await config.setFlagOverride(moduleOverride(A.tenantId, "wearables", false), {
      authData: gateTestOperator,
    });
    try {
      const q = await tenancy.addOnInstallQuote({ addOn: "wearables" }, { authData: A.owner });
      expect(q.status).toBe("coming");
      expect(q.refusal).toBe("coming");
      expect(q.offer.amountMinor).toBeNull();
      expect(
        await outcomeOf(
          tenancy.installAddOn(
            { idempotencyKey: idem(), addOn: "wearables" },
            { authData: A.owner },
          ),
        ),
      ).toBe("tenancy_add_on_coming");
      expect(await A.running()).not.toContain("wearables");
    } finally {
      await config.setFlagOverride(moduleOverride(A.tenantId, "wearables", null), {
        authData: gateTestOperator,
      });
    }
  });

  it("an unpriced app (a contract price) is refused", async () => {
    const q = await tenancy.addOnInstallQuote({ addOn: "sms_sender_ae" }, { authData: A.owner });
    expect(q.offer.kind).toBe("unpriced");
    expect(q.offer.amountMinor).toBeNull();
    expect(
      await outcomeOf(
        tenancy.installAddOn(
          { idempotencyKey: idem(), addOn: "sms_sender_ae" },
          { authData: A.owner },
        ),
      ),
    ).toBe("tenancy_add_on_unpriced");
    expect(await A.running()).not.toContain("sms_sender_ae");
  });

  it("an app the store does not list (an extra academy) or an unknown id is not found", async () => {
    for (const addOn of ["unknown", "extra_academy", "extra_branch"])
      expect(
        await outcomeOf(
          tenancy.installAddOn({ idempotencyKey: idem(), addOn }, { authData: A.owner }),
        ),
        addOn,
      ).toBe("tenancy_unknown_add_on");
    expect(await A.running()).not.toContain("extra_academy");
    const q = await tenancy.addOnInstallQuote({ addOn: "extra_academy" }, { authData: A.owner });
    expect(q.status).toBeNull();
    expect(q.offer.amountMinor).toBeNull();
  });
});

describe("requests: staff ask with the price, owners add or decline", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    A = await academy("aora");
  });

  it("a coach's request carries the server's price; asking again returns the same request", async () => {
    const q = await tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.coach });
    const forged = { idempotencyKey: idem(), addOn: "own_domain", priceMinor: 1, plan: "starter" };
    const r = await tenancy.requestAddOn(forged, { authData: A.coach });
    expect(r.state).toBe("pending");
    expect(r.requestedBy).toBe(A.coach.userID);
    expect(r.priceMinor).toBe(q.offer.amountMinor);
    expect(r.plan).toBe(q.academy.plan);
    const again = await tenancy.requestAddOn(
      { idempotencyKey: idem(), addOn: "own_domain" },
      { authData: A.coach },
    );
    expect(again.id).toBe(r.id);
    const mine = await tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: A.coach });
    expect(mine.pendingRequest?.id).toBe(r.id);
  });

  it("an owner sees it in Requests; adding the app answers it", async () => {
    const list = await tenancy.addOnRequests({ authData: A.owner });
    expect(list.requests.map((x) => x.addOn)).toContain("own_domain");
    await tenancy.installAddOn(
      { idempotencyKey: idem(), addOn: "own_domain" },
      { authData: A.owner },
    );
    const after = await tenancy.addOnRequests({ authData: A.owner });
    expect(after.requests.map((x) => x.addOn)).not.toContain("own_domain");
  });

  it("an owner declines; a second answer is refused; the coach cannot answer their own request", async () => {
    const r = await tenancy.requestAddOn(
      { idempotencyKey: idem(), addOn: "white_label" },
      { authData: A.coach },
    );
    expect(
      await outcomeOf(
        tenancy.declineAddOnRequest({ idempotencyKey: idem(), id: r.id }, { authData: A.coach }),
      ),
    ).toBe("missing_permission");
    expect(
      await outcomeOf(
        tenancy.installAddOn(
          { idempotencyKey: idem(), addOn: "white_label" },
          { authData: A.coach },
        ),
      ),
    ).toBe("missing_permission");
    const d = await tenancy.declineAddOnRequest(
      { idempotencyKey: idem(), id: r.id },
      { authData: A.owner },
    );
    expect(d.state).toBe("declined");
    expect(
      await outcomeOf(
        tenancy.declineAddOnRequest({ idempotencyKey: idem(), id: r.id }, { authData: A.owner }),
      ),
    ).toBe("tenancy_add_on_request_decided");
  });

  it("an owner is told to add it rather than ask, and a family member cannot ask", async () => {
    expect(
      await outcomeOf(
        tenancy.requestAddOn(
          { idempotencyKey: idem(), addOn: "email_sender" },
          { authData: A.owner },
        ),
      ),
    ).toBe("tenancy_add_on_request_not_needed");
    expect(
      await outcomeOf(
        tenancy.requestAddOn(
          { idempotencyKey: idem(), addOn: "email_sender" },
          { authData: A.guardian },
        ),
      ),
    ).toBe("tenancy_add_on_staff_only");
  });

  it("only owners list requests", async () => {
    expect(await outcomeOf(tenancy.addOnRequests({ authData: A.coach }))).toBe(
      "missing_permission",
    );
    expect(await outcomeOf(tenancy.addOnRequests({ authData: A.admin }))).toBe(
      "missing_permission",
    );
  });
});

describe("tenant isolation of install requests", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  let requestOfA: string;
  beforeAll(async () => {
    A = await academy("aoisa");
    B = await academy("aoisb");
    requestOfA = (
      await tenancy.requestAddOn(
        { idempotencyKey: idem(), addOn: "own_domain" },
        { authData: A.coach },
      )
    ).id;
  });

  it("list: B's owner sees none of A's requests", async () => {
    const list = await tenancy.addOnRequests({ authData: B.owner });
    expect(list.requests.map((x) => x.id)).not.toContain(requestOfA);
  });

  it("update: B's owner declining A's request is not_found, and A's request still waits", async () => {
    expect(
      refusalCode(
        await tenancy
          .declineAddOnRequest({ idempotencyKey: idem(), id: requestOfA }, { authData: B.owner })
          .then(
            () => "answered",
            (e: unknown) => e,
          ),
      ),
    ).toBe("tenancy_add_on_request_not_found");
    const list = await tenancy.addOnRequests({ authData: A.owner });
    expect(list.requests.find((x) => x.id === requestOfA)?.state).toBe("pending");
  });

  it("get: B's coach's quote never shows A's pending request or academy", async () => {
    const q = await tenancy.addOnInstallQuote({ addOn: "own_domain" }, { authData: B.coach });
    expect(q.academy.id).toBe(B.tenantId);
    expect(q.pendingRequest).toBeNull();
  });

  it("install for B never touches A: adding in B leaves A's request pending", async () => {
    await tenancy.installAddOn(
      { idempotencyKey: idem(), addOn: "own_domain" },
      { authData: B.owner },
    );
    const list = await tenancy.addOnRequests({ authData: A.owner });
    expect(list.requests.find((x) => x.id === requestOfA)?.state).toBe("pending");
    expect(await A.running()).not.toContain("own_domain");
  });

  it("RLS fail-closed: a query outside withTenant sees zero requests; inside B, none of A's", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM add_on_requests");
    expect(rows[0]?.n).toBe(0);
    const inB = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM add_on_requests"),
    );
    expect(inB[0]?.n).toBe(0);
  });
});
