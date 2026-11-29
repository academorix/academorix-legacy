import { createHash } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * T16 (Legal & Compliance Framework v2.2): the agreement archive and proof export, through the real
 * endpoints. Tenant isolation (another academy's acceptance is not_found, never in an archive or an
 * export), owners and admins only, the method / authority the server records, and the export audit
 * (ids, count and the file's hash; never a name). The version-bump re-ask is pure: see
 * agreement-proof.test.ts. Tests written for box-green (encore test).
 */

const as = (a: AuthData) => ({ authData: a });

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
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  return { ...t, owner, coach };
}

type Academy = Awaited<ReturnType<typeof academy>>;

/** Accept one agreement as shown on the requirements page (English text). */
async function accept(A: Academy, kind: "terms" | "dpa" | "privacy_notice", signerName: string) {
  const page = await tenancy.getRequirements(as(A.owner));
  const ag = page.agreements.find((g) => g.kind === kind)!;
  const doc = ag.documents.find((d) => d.locale === "en")!;
  return tenancy.acceptAgreement(
    {
      idempotencyKey: idem(),
      kind,
      version: ag.version!,
      locale: doc.locale,
      documentSha256: doc.sha256,
      signerName,
    },
    as(A.owner),
  );
}

describe("agreement archive and proof (T16)", () => {
  let A: Academy;
  let B: Academy;

  beforeAll(async () => {
    A = await academy("agra");
    B = await academy("agrb");
    await accept(A, "terms", "Reem Owner");
    await accept(A, "privacy_notice", "Reem Owner");
    await accept(B, "dpa", "Omar Owner");
  });

  it("records the method, the authority and no superseded version for a first acceptance", async () => {
    const { acceptances } = await tenancy.agreementAcceptances(as(A.owner));
    expect(acceptances.map((r) => r.kind).sort()).toEqual(["privacy_notice", "terms"]);
    for (const r of acceptances) {
      expect(r).toMatchObject({
        method: "click_through",
        authority: "console_role",
        supersedesVersion: null,
        signerRole: "owner",
        signerUserId: A.owner.userID,
        inForce: true,
      });
      expect(r.acceptedAt).toMatch(/Z$/);
      expect(r.documentSha256).toMatch(/^[0-9a-f]{64}$/);
    }
    const privacy = acceptances.find((r) => r.kind === "privacy_notice")!;
    expect(privacy.nature).toBe("acknowledgement");
    // The requirements page carries the same words.
    const page = await tenancy.getRequirements(as(A.owner));
    expect(page.agreements.find((g) => g.kind === "terms")).toMatchObject({
      status: "done",
      renewal: null,
      acceptance: { method: "click_through", authority: "console_role" },
    });
  });

  it("stores the method in the row itself (append-only, written by the server)", async () => {
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ kind: string; method: string; authority: string }[]>(
        `SELECT kind, method, authority FROM agreement_acceptances WHERE tenant_id = ?::uuid ORDER BY kind`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(rows).toEqual([
      { kind: "privacy_notice", method: "click_through", authority: "console_role" },
      { kind: "terms", method: "click_through", authority: "console_role" },
    ]);
  });

  it("isolation: B never sees A's acceptances, by list, by id or in an export", async () => {
    const a = await tenancy.agreementAcceptances(as(A.owner));
    const b = await tenancy.agreementAcceptances(as(B.owner));
    const aIds = a.acceptances.map((r) => r.id);
    expect(b.acceptances.map((r) => r.kind)).toEqual(["dpa"]);
    expect(b.acceptances.some((r) => aIds.includes(r.id))).toBe(false);

    for (const id of aIds) {
      expect(await tenancy.agreementAcceptance({ id }, as(A.owner))).toMatchObject({ id });
      expect(await fail(tenancy.agreementAcceptance({ id }, as(B.owner)))).toEqual({
        code: "not_found",
        stable: "tenancy_agreements_acceptance_not_found",
      });
    }
    // A malformed or unknown id answers the same, so nothing says whether an id exists elsewhere.
    for (const id of ["agc_nope", "not-an-id"])
      expect(await fail(tenancy.agreementAcceptance({ id }, as(B.owner)))).toEqual({
        code: "not_found",
        stable: "tenancy_agreements_acceptance_not_found",
      });

    const proof = await tenancy.exportAgreementProof({ format: "json" }, as(B.owner));
    expect(proof.ids.some((id) => aIds.includes(id))).toBe(false);
    expect(proof.content).not.toContain("Reem Owner");
    expect(JSON.parse(proof.content).academyId).toBe(B.tenantId);
  });

  it("RLS fails closed: under B's tenant, A's rows are not there even when named", async () => {
    const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM agreement_acceptances WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(rows[0]!.n).toBe(0);
  });

  it("owners and admins only: a coach can't read the archive or export it", async () => {
    for (const call of [
      tenancy.agreementAcceptances(as(A.coach)),
      tenancy.exportAgreementProof({ format: "csv" }, as(A.coach)),
    ])
      expect((await fail(call)).code).toBe("permission_denied");
  });

  it("an unknown format is refused before anything is read or audited", async () => {
    expect(await fail(tenancy.exportAgreementProof({ format: "xlsx" }, as(A.owner)))).toEqual({
      code: "invalid_argument",
      stable: "tenancy_agreements_unknown_format",
    });
  });

  it("CSV and JSON proofs hold every acceptance, UTC times and hashes; each export is audited with ids only", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const csv = await tenancy.exportAgreementProof({ format: "csv" }, as(A.owner));
      const json = await tenancy.exportAgreementProof({ format: "json" }, as(A.owner));
      const archive = await tenancy.agreementAcceptances(as(A.owner));
      const ids = archive.acceptances.map((r) => r.id);

      expect(csv).toMatchObject({ format: "csv", count: 2, ids });
      expect(csv.filename).toMatch(
        new RegExp(`^agreement-acceptances-${A.tenantId}-\\d{8}\\.csv$`),
      );
      expect(csv.content.split("\r\n")[0]).toContain("document_sha256");
      for (const r of archive.acceptances) {
        expect(csv.content).toContain(r.documentSha256);
        expect(csv.content).toContain(r.acceptedAt);
      }
      expect(json).toMatchObject({ format: "json", count: 2, ids });
      expect(JSON.parse(json.content).acceptances.map((r: { id: string }) => r.id)).toEqual(ids);
      for (const p of [csv, json])
        expect(p.sha256).toBe(createHash("sha256").update(p.content, "utf8").digest("hex"));

      const lines = spy.mock.calls
        .map(([m]) => m)
        .filter((m) => m.tenantId === A.tenantId && m.action === "agreement.proof_exported");
      expect(lines).toHaveLength(2);
      const fields = (i: number) =>
        Object.fromEntries(lines[i]!.changes.map((c) => [c.field, c.after]));
      expect(fields(0)).toEqual({
        format: "csv",
        count: 2,
        acceptance_ids: ids,
        file_sha256: csv.sha256,
      });
      expect(fields(1)).toMatchObject({ format: "json", file_sha256: json.sha256 });
      // Ids, counts and hashes only: never a typed name or the file.
      expect(JSON.stringify(lines)).not.toContain("Reem Owner");
    } finally {
      spy.mockRestore();
    }
  });

  it("a replayed acceptance of the same version adds no row and no second archive entry", async () => {
    await accept(A, "terms", "Reem Owner");
    const { acceptances } = await tenancy.agreementAcceptances(as(A.owner));
    expect(acceptances.filter((r) => r.kind === "terms")).toHaveLength(1);
  });
});
