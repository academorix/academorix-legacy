import { beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { planChanged } from "../../../infra/topics";
import { flushOutbox } from "../../commerce/actions/outbox";

/*
 * The website's internal reads of commerce (plan sites-builder §6, review F1 / F6): a price and a
 * period for active plans the academy chose — never a plan's name or description; only staff who
 * price plans or run finance may put fees on the site.
 */

const SENTINEL = "ZZSENTINELzz";

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  const plan = (active: boolean) =>
    commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: `Staff rate ${SENTINEL}`,
        cadence: "monthly",
        priceMinor: 85_000,
        currency: "AED",
        description: `For the Haddad family ${SENTINEL}`,
        active,
      },
      { authData: owner },
    );
  return { ...t, owner, coach, live: await plan(true), retired: await plan(false) };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("sca");
  B = await academy("scb");
});

describe("commerce site reads", () => {
  it("active chosen plans: a price and a period, exact keys, no words", async () => {
    const { plans } = await commerce.sitePlans({
      tenantId: A.tenantId,
      refs: [A.live.id, A.retired.id],
    });
    expect(plans).toEqual([
      { ref: A.live.id, cadence: "monthly", amountMinor: 85_000, currency: "AED" },
    ]);
    expect(JSON.stringify(plans)).not.toContain(SENTINEL);
  });

  it("another academy's tenant gets nothing", async () => {
    expect((await commerce.sitePlans({ tenantId: B.tenantId, refs: [A.live.id] })).plans).toEqual(
      [],
    );
  });

  it("fees on the site: pricing or finance staff only; another academy's plan never", async () => {
    expect(
      await commerce.siteChoicesAllowed({ refs: [A.live.id, B.live.id] }, { authData: A.owner }),
    ).toEqual({ allowed: [A.live.id], fees: true });
    expect(await commerce.siteChoicesAllowed({ refs: [A.live.id] }, { authData: A.coach })).toEqual(
      {
        allowed: [],
        fees: false,
      },
    );
  });
});

describe("plan-changed (the website drops a cached price at once)", () => {
  it("a plan write publishes ids, kind and active only, after commit", async () => {
    const publish = vi.spyOn(planChanged, "publish");
    try {
      const p = await commerce.upsertPlan(
        {
          idempotencyKey: idem(),
          id: A.live.id,
          name: `Staff rate ${SENTINEL}`,
          cadence: "monthly",
          priceMinor: 90_000,
          currency: "AED",
          description: `For the Haddad family ${SENTINEL}`,
          active: false,
        },
        { authData: A.owner },
      );
      await flushOutbox(A.tenantId);
      const sent = publish.mock.calls
        .map(([m]) => m)
        .filter((m) => m.tenantId === A.tenantId && m.planId === p.id);
      expect(sent.length).toBeGreaterThanOrEqual(1);
      expect(sent[0]).toMatchObject({ version: 1, kind: "updated", active: false });
      expect(Object.keys(sent[0]!).sort()).toEqual(
        ["active", "dedupeKey", "kind", "occurredAt", "planId", "tenantId", "version"].sort(),
      );
      expect(JSON.stringify(sent)).not.toContain(SENTINEL);
    } finally {
      publish.mockRestore();
    }
  });
});
