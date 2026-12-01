/**
 * @file requirements-accept.test.ts
 * @description ACA-2585: the console Requirements centre's server side, through the real endpoints.
 * Each agreement is accepted on its own (the terms and the DPA independently), the record keeps who
 * (the member from AuthData), when (server time) and the exact version and hash, a stale version or a
 * forged hash is refused with nothing written, a replay adds nothing, the page tells the console who
 * may accept (`canAccept`, never worked out on the client), and another academy never sees or
 * changes the record. Written for ci-box (`encore test`); not run on box 1.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn, type AgreementKind } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { getOrm } from "../../../database/orm";

const as = (a: AuthData) => ({ authData: a });

/** The value, or a test failure naming what was missing (no non-null assertions). */
function must<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new Error(`missing: ${what}`);
  return v;
}

async function fail(p: Promise<unknown>): Promise<{ code: string; stable?: string }> {
  try {
    await p;
  } catch (e) {
    const code =
      e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
    const details = e instanceof Error && "details" in e ? e.details : undefined;
    return { code, stable: stableCodeIn(details) };
  }
  return { code: "ok" };
}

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
    name: `${tag} owner`,
    grants: [grant("owner", t.rootPath)],
  });
  const admin = authAs({
    tenantID: t.tenantId,
    name: `${tag} admin`,
    grants: [grant("admin", t.rootPath)],
  });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  return { ...t, owner, admin, coach };
}

type Academy = Awaited<ReturnType<typeof academy>>;

/** The owner's own session, as an operator acting for them inside a support grant. */
const supportSession = (a: AuthData): AuthData => ({
  ...a,
  actingFor: {
    operatorUserID: newPublicId("user"),
    operatorName: "Sam Support",
    grantID: newPublicId("supportGrant"),
    grantScope: "academy",
    sessionID: newPublicId("impersonationSession"),
    special: false,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  },
});

/** What the page shows for one agreement, and the English document of its current version. */
async function shown(A: Academy, kind: AgreementKind, who: AuthData = A.owner) {
  const page = await tenancy.getRequirements(as(who));
  const ag = must(
    page.agreements.find((g) => g.kind === kind),
    `agreement ${kind}`,
  );
  const doc = must(
    ag.documents.find((d) => d.locale === "en"),
    `${kind} English document`,
  );
  return { page, ag, doc, version: must(ag.version, `${kind} version`) };
}

/** Accept one agreement as the page showed it. */
async function accept(
  A: Academy,
  kind: AgreementKind,
  who: AuthData = A.owner,
  key: string = idem(),
) {
  const { doc, version } = await shown(A, kind);
  return tenancy.acceptAgreement(
    {
      idempotencyKey: key,
      kind,
      version,
      locale: doc.locale,
      documentSha256: doc.sha256,
      signerName: "Reem Haddad",
    },
    as(who),
  );
}

interface StoredAcceptance {
  kind: string;
  version: string;
  document_sha256: string;
  signer_user_id: string;
  signer_role: string;
  accepted_at: string;
}

async function storedAcceptances(A: Academy): Promise<StoredAcceptance[]> {
  return withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute<StoredAcceptance[]>(
      `SELECT kind, version, document_sha256, signer_user_id::text AS signer_user_id, signer_role,
              accepted_at::text AS accepted_at
         FROM agreement_acceptances WHERE tenant_id = ?::uuid ORDER BY accepted_at, kind`,
      [fromPublicId("tenant", A.tenantId)],
    ),
  );
}

describe("ACA-2585: who may accept, as the server answers it", () => {
  let A: Academy;
  beforeAll(async () => {
    A = await academy("rqca");
  });

  it("an owner and an admin may accept; the page says so", async () => {
    expect((await tenancy.getRequirements(as(A.owner))).canAccept).toBe(true);
    expect((await tenancy.getRequirements(as(A.admin))).canAccept).toBe(true);
  });

  it("a support session reads the page with no action and can't accept", async () => {
    const s = supportSession(A.owner);
    expect((await tenancy.getRequirements(as(s))).canAccept).toBe(false);
    const { doc, version } = await shown(A, "terms");
    expect(
      await fail(
        tenancy.acceptAgreement(
          {
            idempotencyKey: idem(),
            kind: "terms",
            version,
            locale: doc.locale,
            documentSha256: doc.sha256,
            signerName: "Sam Support",
          },
          as(s),
        ),
      ),
    ).toEqual({ code: "permission_denied", stable: "tenancy_requirements_not_in_support_session" });
    expect(await storedAcceptances(A)).toEqual([]);
  });

  it("a coach can neither read the page nor accept", async () => {
    expect((await fail(tenancy.getRequirements(as(A.coach)))).code).toBe("permission_denied");
    expect((await fail(accept(A, "terms", A.coach))).code).toBe("permission_denied");
    expect(await storedAcceptances(A)).toEqual([]);
  });
});

describe("ACA-2585: one agreement at a time, recorded with who, when and the version", () => {
  let A: Academy;
  beforeAll(async () => {
    A = await academy("rqcb");
  });

  it("nothing is accepted for a new academy: every agreement is to do, with no acceptance", async () => {
    const page = await tenancy.getRequirements(as(A.owner));
    expect(page.agreements.length).toBeGreaterThanOrEqual(3);
    for (const ag of page.agreements) {
      expect(ag.status).toBe("todo");
      expect(ag.acceptance).toBeNull();
    }
    expect(page.gate.blocked).toContain("agreements");
  });

  it("accepting the terms records the member, the server's time and the version; the DPA stays to do", async () => {
    const before = Date.now();
    const { version, doc } = await shown(A, "terms");
    const page = await accept(A, "terms");
    const after = Date.now();

    const terms = must(
      page.agreements.find((g) => g.kind === "terms"),
      "terms",
    );
    const dpa = must(
      page.agreements.find((g) => g.kind === "dpa"),
      "dpa",
    );
    expect(terms.status).toBe("done");
    expect(terms.acceptance).toMatchObject({
      version,
      locale: "en",
      documentSha256: doc.sha256,
      signerName: "Reem Haddad",
      signerRole: "owner",
      method: "click_through",
    });
    // The DPA is a separate acceptance: the terms never tick it.
    expect(dpa.status).toBe("todo");
    expect(dpa.acceptance).toBeNull();
    expect(page.gate.blocked).toContain("agreements");

    const rows = await storedAcceptances(A);
    expect(rows).toHaveLength(1);
    const row = must(rows[0], "stored terms row");
    expect(row).toMatchObject({
      kind: "terms",
      version,
      document_sha256: doc.sha256,
      signer_user_id: fromPublicId("user", A.owner.userID),
      signer_role: "owner",
    });
    // When: the database's own clock, inside the request.
    const at = new Date(row.accepted_at).getTime();
    expect(at).toBeGreaterThanOrEqual(before - 5_000);
    expect(at).toBeLessThanOrEqual(after + 5_000);
  });

  it("the DPA is accepted on its own, by another member, and both records stand", async () => {
    const page = await accept(A, "dpa", A.admin);
    const dpa = must(
      page.agreements.find((g) => g.kind === "dpa"),
      "dpa",
    );
    expect(dpa.status).toBe("done");
    expect(dpa.acceptance).toMatchObject({ signerRole: "admin" });
    const rows = await storedAcceptances(A);
    expect(rows.map((r) => r.kind).sort()).toEqual(["dpa", "terms"]);
    expect(
      must(
        rows.find((r) => r.kind === "dpa"),
        "dpa row",
      ).signer_user_id,
    ).toBe(fromPublicId("user", A.admin.userID));
    expect(
      must(
        rows.find((r) => r.kind === "terms"),
        "terms row",
      ).signer_user_id,
    ).toBe(fromPublicId("user", A.owner.userID));
  });

  it("a version that is not the one in force is refused (reload, read again) and nothing is written", async () => {
    const { doc } = await shown(A, "privacy_notice");
    for (const version of ["1.0", "0.9", "1.0.1-draft", ""])
      expect(
        await fail(
          tenancy.acceptAgreement(
            {
              idempotencyKey: idem(),
              kind: "privacy_notice",
              version,
              locale: doc.locale,
              documentSha256: doc.sha256,
              signerName: "Reem Haddad",
            },
            as(A.owner),
          ),
        ),
      ).toEqual({ code: "aborted", stable: "tenancy_requirements_document_changed" });
    expect((await storedAcceptances(A)).some((r) => r.kind === "privacy_notice")).toBe(false);
  });

  it("a hash that is not the text shown (another kind's, another language's, a forged one) is refused", async () => {
    const privacy = await shown(A, "privacy_notice");
    const terms = await shown(A, "terms");
    const ar = must(
      privacy.ag.documents.find((d) => d.locale === "ar"),
      "privacy Arabic document",
    );
    const forged = `${privacy.doc.sha256.slice(0, 63)}${privacy.doc.sha256.endsWith("0") ? "1" : "0"}`;
    for (const sha of [terms.doc.sha256, ar.sha256, forged])
      expect(
        await fail(
          tenancy.acceptAgreement(
            {
              idempotencyKey: idem(),
              kind: "privacy_notice",
              version: privacy.version,
              locale: "en",
              documentSha256: sha,
              signerName: "Reem Haddad",
            },
            as(A.owner),
          ),
        ),
      ).toEqual({ code: "aborted", stable: "tenancy_requirements_document_changed" });
    expect((await storedAcceptances(A)).some((r) => r.kind === "privacy_notice")).toBe(false);
  });

  it("a typed name is needed; the erasure marker is never a name", async () => {
    const { doc, version } = await shown(A, "privacy_notice");
    for (const signerName of ["", " R ", "erased", "x".repeat(121)])
      expect(
        await fail(
          tenancy.acceptAgreement(
            {
              idempotencyKey: idem(),
              kind: "privacy_notice",
              version,
              locale: doc.locale,
              documentSha256: doc.sha256,
              signerName,
            },
            as(A.owner),
          ),
        ),
      ).toEqual({ code: "invalid_argument", stable: "tenancy_requirements_signer_name" });
  });

  it("the founding agreement can't be accepted without a founding offer", async () => {
    expect(
      await fail(
        tenancy.acceptAgreement(
          {
            idempotencyKey: idem(),
            kind: "founding_agreement",
            version: "1.0",
            locale: "en",
            documentSha256: "a".repeat(64),
            signerName: "Reem Haddad",
          },
          as(A.owner),
        ),
      ),
    ).toEqual({ code: "invalid_argument", stable: "tenancy_requirements_not_needed" });
  });

  it("a replay (same key, or the same version again) adds no row and no second audit line", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const key = idem();
      await accept(A, "privacy_notice", A.owner, key);
      await accept(A, "privacy_notice", A.owner, key);
      await accept(A, "privacy_notice", A.owner);
      const rows = (await storedAcceptances(A)).filter((r) => r.kind === "privacy_notice");
      expect(rows).toHaveLength(1);
      const lines = spy.mock.calls
        .map(([m]) => m)
        .filter((m) => m.tenantId === A.tenantId && m.action === "agreement.accepted");
      expect(lines).toHaveLength(1);
      const fields = Object.fromEntries(
        must(lines[0], "audit line").changes.map((c) => [c.field, c.after]),
      );
      expect(fields).toMatchObject({
        kind: "privacy_notice",
        version: must(rows[0], "row").version,
      });
      // Ids, the version and the hash: never the typed name or the text.
      expect(JSON.stringify(lines)).not.toContain("Reem Haddad");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("ACA-2585: another academy never sees or changes the record", () => {
  let A: Academy;
  let B: Academy;
  beforeAll(async () => {
    A = await academy("rqci");
    B = await academy("rqcj");
    await accept(A, "terms");
  });

  it("B's page shows none of A's acceptances, and B's owner accepting changes nothing in A", async () => {
    const b = await tenancy.getRequirements(as(B.owner));
    for (const ag of b.agreements) expect(ag.acceptance).toBeNull();
    await accept(B, "dpa", B.owner);
    const a = await tenancy.getRequirements(as(A.owner));
    expect(
      must(
        a.agreements.find((g) => g.kind === "dpa"),
        "A dpa",
      ).status,
    ).toBe("todo");
    expect((await storedAcceptances(A)).map((r) => r.kind)).toEqual(["terms"]);
    expect((await storedAcceptances(B)).map((r) => r.kind)).toEqual(["dpa"]);
  });

  it("RLS fails closed: under B's tenant, A's rows are not there even when named", async () => {
    const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM agreement_acceptances WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(must(rows[0], "count row").n).toBe(0);
  });
});
