import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * Policy texts (row E10) against the real handlers: draft, publish, history, the permission rule,
 * the starter flag (off by default) and tenant isolation (tenant B can't list, read, update or
 * delete tenant A's drafts and versions).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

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
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Sara Haddad",
  });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("pola");
  B = await academy("polb");
});

describe("policy drafts and versions", () => {
  it("starts empty with the draft / publish mechanism on and starters off", async () => {
    const r = await tenancy.policies({ authData: A.owner });
    expect(r.starterAvailable).toBe(false);
    expect(r.policies.map((p) => p.kind)).toEqual(["terms", "refund", "privacy"]);
    expect(r.policies.every((p) => p.draft === null && p.published === null)).toBe(true);
  });

  it("saves a draft, publishes it as version 1, then version 2 with history", async () => {
    const as = { authData: A.owner };
    const d = await tenancy.savePolicyDraft(
      { kind: "refund", idempotencyKey: idem(), body: "Refunds within 7 days." },
      as,
    );
    expect(d.updatedByName).toBe("Sara Haddad");
    expect(d.origin).toBe("blank");
    const v1 = await tenancy.publishPolicy({ kind: "refund", idempotencyKey: idem() }, as);
    expect(v1.version).toBe(1);
    expect(v1.body).toBe("Refunds within 7 days.");
    // The draft is consumed by publishing.
    const after = (await tenancy.policies(as)).policies.find((p) => p.kind === "refund")!;
    expect(after.draft).toBeNull();
    expect(after.published?.version).toBe(1);

    await tenancy.savePolicyDraft(
      { kind: "refund", idempotencyKey: idem(), body: "Refunds within 14 days." },
      as,
    );
    const v2 = await tenancy.publishPolicy({ kind: "refund", idempotencyKey: idem() }, as);
    expect(v2.version).toBe(2);
    const { versions } = await tenancy.policyVersions({ kind: "refund" }, as);
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
    expect(versions[1]!.body).toBe("Refunds within 7 days.");
    expect(versions[0]!.publishedByName).toBe("Sara Haddad");
  });

  it("refuses to publish an empty draft, with a message a person can act on", async () => {
    const as = { authData: A.owner };
    expect(await code(tenancy.publishPolicy({ kind: "terms", idempotencyKey: idem() }, as))).toBe(
      "failed_precondition",
    );
    await tenancy.savePolicyDraft({ kind: "terms", idempotencyKey: idem(), body: "   " }, as);
    await expect(
      tenancy.publishPolicy({ kind: "terms", idempotencyKey: idem() }, as),
    ).rejects.toThrow(/Write the policy text/);
  });

  it("discarding a draft keeps the published text", async () => {
    const as = { authData: A.owner };
    await tenancy.savePolicyDraft({ kind: "privacy", idempotencyKey: idem(), body: "v1 text" }, as);
    await tenancy.publishPolicy({ kind: "privacy", idempotencyKey: idem() }, as);
    await tenancy.savePolicyDraft({ kind: "privacy", idempotencyKey: idem(), body: "unsent" }, as);
    await tenancy.discardPolicyDraft({ kind: "privacy" }, as);
    const p = (await tenancy.policies(as)).policies.find((x) => x.kind === "privacy")!;
    expect(p.draft).toBeNull();
    expect(p.published?.body).toBe("v1 text");
  });

  it("rejects an unknown kind and an oversized text", async () => {
    const as = { authData: A.owner };
    expect(await code(tenancy.policyVersions({ kind: "cookies" }, as))).toBe("invalid_argument");
    expect(
      await code(
        tenancy.savePolicyDraft(
          { kind: "terms", idempotencyKey: idem(), body: "x".repeat(50_001) },
          as,
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("refuses starter text while the platform flag is off", async () => {
    expect(
      await code(
        tenancy.startPolicyFromStarter(
          { kind: "terms", idempotencyKey: idem() },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("keeps policies to owners and admins", async () => {
    const desk = authAs({ tenantID: A.tenantId, grants: [grant("front_desk", A.rootPath)] });
    const as = { authData: desk };
    expect(await code(tenancy.policies(as))).toBe("permission_denied");
    expect(
      await code(tenancy.savePolicyDraft({ kind: "terms", idempotencyKey: idem(), body: "x" }, as)),
    ).toBe("permission_denied");
    expect(await code(tenancy.publishPolicy({ kind: "terms", idempotencyKey: idem() }, as))).toBe(
      "permission_denied",
    );
  });
});

describe("policy tenant isolation", () => {
  it("tenant B can't list, read, update or delete tenant A's policies", async () => {
    const a = { authData: A.owner };
    const b = { authData: B.owner };
    await tenancy.savePolicyDraft({ kind: "terms", idempotencyKey: idem(), body: "A terms" }, a);

    // list / read: B sees none of A's drafts or versions.
    const list = await tenancy.policies(b);
    expect(list.policies.every((p) => p.draft === null && p.published === null)).toBe(true);
    expect((await tenancy.policyVersions({ kind: "refund" }, b)).versions).toEqual([]);

    // update: B writing its own terms leaves A's draft alone.
    await tenancy.savePolicyDraft({ kind: "terms", idempotencyKey: idem(), body: "B terms" }, b);
    const aTerms = (await tenancy.policies(a)).policies.find((p) => p.kind === "terms")!;
    expect(aTerms.draft?.body).toBe("A terms");

    // delete: B discarding does not remove A's draft.
    await tenancy.discardPolicyDraft({ kind: "terms" }, b);
    const still = (await tenancy.policies(a)).policies.find((p) => p.kind === "terms")!;
    expect(still.draft?.body).toBe("A terms");

    // publish: B's publish never takes A's draft.
    expect(await code(tenancy.publishPolicy({ kind: "refund", idempotencyKey: idem() }, b))).toBe(
      "failed_precondition",
    );
  });
});
