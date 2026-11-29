import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { careFiles } from "../../../../../files/src/modules/files/services/bucket";
import { onFileUploaded } from "../../../../../files/src/modules/files/actions/scan";

/*
 * Settings → Organization against the real handlers: the account above the academy, its
 * academies, its business entities (one store with the invoicing map commerce reads), the
 * owner/admin-only rule, and settings pages namespaced per tenant.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string, accountId: string | null) {
  const t = await tenancy.provisionTenant({
    accountId,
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
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let A2: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("seta", null);
  A2 = await academy("setb", A.accountId);
});

const entity = (legalName: string) => ({
  idempotencyKey: idem(),
  legalName,
  country: "SA",
  type: "company" as const,
  vatNumber: null,
  crNumber: null,
  address: "Riyadh",
});

/** A clean upload of `purpose` by `by` (A.owner by default), ready to attach. */
async function upload(purpose: string, by: AuthData = A.owner) {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose,
      name: "trade-licence.pdf",
      mime: "application/pdf",
      sizeBytes: 5,
    },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", A.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "application/pdf" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: A.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime: "application/pdf",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

describe("account + business entities", () => {
  it("serves the account and its academies, and the entities it holds", async () => {
    const as = { authData: A.owner };
    const acc = await tenancy.account(as);
    expect(acc.id).toBe(A.accountId);
    expect([...acc.tenantIds].sort()).toEqual([A.tenantId, A2.tenantId].sort());
    const { academies } = await tenancy.accountAcademies(as);
    expect(academies.map((x) => x.id).sort()).toEqual([A.tenantId, A2.tenantId].sort());
    const e = await tenancy.createBusinessEntity(entity("Set Aquatics KSA"), as);
    expect((await tenancy.businessEntities(as)).entities.map((x) => x.id)).toContain(e.id);
  });

  it("is ONE store: an entity edit reaches the invoicing map commerce reads", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(entity("Set Invoicing LLC"), as);
    const before = (await tenancy.invoicingMap(as)).entities.find((x) => x.id === e.id)!;
    expect(before.vatNumberMasked).toBe("—");
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { vatNumber: "300000000000003" } },
      as,
    );
    const after = (await tenancy.invoicingMap(as)).entities.find((x) => x.id === e.id)!;
    expect(after.vatNumberMasked).toMatch(/0003$/);
  });

  it("keeps the IBAN write-only and walks the verification status", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(entity("Set Bank Co"), as);
    expect(e.verificationStatus).toBe("unverified");
    const patch = (p: object) =>
      tenancy.updateBusinessEntity({ idempotencyKey: idem(), id: e.id, patch: p }, as);
    expect(await code(patch({ iban: "AE00 0000 0000 0000 0000 000" }))).toBe("invalid_argument");
    // api-e2e (ACA-482): an edit keeps the create rules.
    expect(await code(patch({ country: "xx" }))).toBe("invalid_argument");
    expect(await code(patch({ legalName: "  " }))).toBe("invalid_argument");
    // R8: a VAT number must fit the entity's country (SA: 15 digits, starts and ends with 3).
    expect(await code(patch({ vatNumber: "12345" }))).toBe("invalid_argument");
    expect(await code(patch({ vatNumber: "300000000000004" }))).toBe("invalid_argument");
    expect((await patch({ vatNumber: "300 0000 0000 0003" })).vatNumber).toBe("300000000000003");
    const withBank = await patch({ iban: "AE07 0331 2345 6789 0123 456", bankName: "Bank" });
    expect(withBank.ibanMasked).toBe("AE07 •••• 3456");
    expect(JSON.stringify(withBank)).not.toContain("0331");
    // Verification needs the entity's VAT number and commercial registration too.
    expect(
      await code(tenancy.requestEntityVerification({ idempotencyKey: idem(), id: e.id }, as)),
    ).toBe("failed_precondition");
    await patch({ vatNumber: "300000000000003", crNumber: "1010101010" });
    // ...and at least one legal document.
    expect(
      await code(tenancy.requestEntityVerification({ idempotencyKey: idem(), id: e.id }, as)),
    ).toBe("failed_precondition");
    await patch({ documentIds: [await upload("entity_document")] });
    expect(
      await code(tenancy.requestEntityVerification({ idempotencyKey: idem(), id: e.id }, as)),
    ).toBe("ok");
  });

  it("keeps a pending verification through a save that changes nothing; a real edit resets it", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(
      { ...entity("Set Review Co"), vatNumber: "300000000000003", crNumber: "1010101010" },
      as,
    );
    const patch = (p: object) =>
      tenancy.updateBusinessEntity({ idempotencyKey: idem(), id: e.id, patch: p }, as);
    const licence = await upload("entity_document");
    await patch({ iban: "AE07 0331 2345 6789 0123 456", bankName: "Bank", documentIds: [licence] });
    const pending = await tenancy.requestEntityVerification(
      { idempotencyKey: idem(), id: e.id },
      as,
    );
    expect(pending.verificationStatus).toBe("pending");
    // The console's drawer re-sends the whole form, the same IBAN included.
    const same = await patch({
      legalName: "Set Review Co",
      country: "SA",
      type: "company",
      vatNumber: "300000000000003",
      crNumber: "1010101010",
      address: "Riyadh",
      bankName: "Bank",
      iban: "AE070331234567890123456",
    });
    expect(same.verificationStatus).toBe("pending");
    const edited = await patch({ address: "Jeddah" });
    expect(edited.verificationStatus).toBe("unverified");
    // Bank account changes count too.
    await tenancy.requestEntityVerification({ idempotencyKey: idem(), id: e.id }, as);
    expect((await patch({ bankAccountName: "Set Review Co" })).verificationStatus).toBe(
      "unverified",
    );
  });

  it("only an owner / admin can send an entity for verification", async () => {
    const e = await tenancy.createBusinessEntity(entity("Set Perm Co"), { authData: A.owner });
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(
      await code(
        tenancy.requestEntityVerification(
          { idempotencyKey: idem(), id: e.id },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("archives an entity through its status; a repeat is a no-op", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(entity("Set Archive Co"), as);
    const req = { idempotencyKey: idem(), id: e.id, status: "archived" as const };
    const a = await tenancy.setBusinessEntityStatus(req, as);
    const b = await tenancy.setBusinessEntityStatus({ ...req, idempotencyKey: idem() }, as);
    expect(a).toEqual(b);
    expect((await tenancy.businessEntities(as)).entities.find((x) => x.id === e.id)!.status).toBe(
      "archived",
    );
  });

  it("attaches legal documents for owners / admins only; a change resets a pending review", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(
      { ...entity("Set Papers Co"), vatNumber: "300000000000003", crNumber: "1010101010" },
      as,
    );
    const patch = (p: object) =>
      tenancy.updateBusinessEntity({ idempotencyKey: idem(), id: e.id, patch: p }, as);

    // Only the caller's own entity_document uploads attach.
    expect(await code(patch({ documentIds: [await upload("document")] }))).toBe("invalid_argument");
    const admin = authAs({ tenantID: A.tenantId, grants: [grant("admin", A.rootPath)] });
    // Someone else's upload can't be attached by the owner's request.
    expect(await code(patch({ documentIds: [await upload("entity_document", admin)] }))).toBe(
      "not_found",
    );

    const licence = await upload("entity_document");
    const withDoc = await patch({ documentIds: [licence] });
    expect(withDoc.documents).toEqual([
      { id: licence, name: "trade-licence.pdf", mime: "application/pdf", sizeBytes: 5 },
    ]);
    expect(
      (await tenancy.businessEntities(as)).entities.find((x) => x.id === e.id)!.documents,
    ).toHaveLength(1);
    // Owners / admins download it; a coach never sees it exists.
    expect((await files.downloadUrl({ fileId: licence }, { authData: admin })).file.id).toBe(
      licence,
    );
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(await code(files.downloadUrl({ fileId: licence }, { authData: coach }))).toBe(
      "not_found",
    );

    await patch({ iban: "AE07 0331 2345 6789 0123 456" });
    await tenancy.requestEntityVerification({ idempotencyKey: idem(), id: e.id }, as);
    // Re-sending the same list keeps the review; a new document resets it.
    expect((await patch({ documentIds: [licence] })).verificationStatus).toBe("pending");
    const vat = await upload("entity_document");
    const both = await patch({ documentIds: [vat, licence] });
    expect(both.documents?.map((d) => d.id)).toEqual([vat, licence]);
    expect(both.verificationStatus).toBe("unverified");
    // Removing one keeps the other (the dropped file leaves platform/files); omitting the list keeps it.
    expect((await patch({ documentIds: [licence] })).documents?.map((d) => d.id)).toEqual([
      licence,
    ]);
    expect(await code(files.downloadUrl({ fileId: vat }, { authData: admin }))).toBe("not_found");
    expect((await files.downloadUrl({ fileId: licence }, { authData: admin })).file.id).toBe(
      licence,
    );
    expect((await patch({ address: "Dammam" })).documents?.map((d) => d.id)).toEqual([licence]);
    expect(
      await code(patch({ documentIds: Array.from({ length: 11 }, (_, i) => `${licence}${i}`) })),
    ).toBe("invalid_argument");
  });

  it("keeps the account private to owners and admins", async () => {
    const desk = authAs({ tenantID: A.tenantId, grants: [grant("front_desk", A.rootPath)] });
    const as = { authData: desk };
    expect(await code(tenancy.businessEntities(as))).toBe("permission_denied");
    expect(await code(tenancy.account(as))).toBe("permission_denied");
    expect(await code(tenancy.renameAccount({ idempotencyKey: idem(), name: "X" }, as))).toBe(
      "permission_denied",
    );
  });

  it("namespaces settings pages by tenant", async () => {
    const key = "tenant:general";
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key, values: { timezone: "Asia/Dubai" } },
      { authData: A.owner },
    );
    expect((await tenancy.scopeSettings({ key }, { authData: A.owner })).values).toEqual({
      timezone: "Asia/Dubai",
    });
    expect((await tenancy.scopeSettings({ key }, { authData: A2.owner })).values).toEqual({});
  });

  it("write then read: saves merge, a read returns every value, a replay does not write", async () => {
    const as = { authData: A.owner };
    const key = "tenant:wallets";
    expect((await tenancy.scopeSettings({ key }, as)).values).toEqual({});
    const one = await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key, values: { name: "Elite", open: true } },
      as,
    );
    expect(one.values).toEqual({ name: "Elite", open: true });
    expect((await tenancy.scopeSettings({ key }, as)).values).toEqual({
      name: "Elite",
      open: true,
    });
    const k = idem();
    const two = await tenancy.saveScopeSettings(
      { idempotencyKey: k, key, values: { tags: ["a", "b"], limit: 5 } },
      as,
    );
    const merged = { name: "Elite", open: true, tags: ["a", "b"], limit: 5 };
    expect(two).toEqual({ key, values: merged });
    expect(await tenancy.scopeSettings({ key }, as)).toEqual({ key, values: merged });
    expect(
      await tenancy.saveScopeSettings({ idempotencyKey: k, key, values: { limit: 99 } }, as),
    ).toEqual(two);
    expect((await tenancy.scopeSettings({ key }, as)).values.limit).toBe(5);
    // Another academy reads its own (empty) page, never A's.
    expect((await tenancy.scopeSettings({ key }, { authData: A2.owner })).values).toEqual({});
  });

  it("write then read at a node: the page lives at that node only", async () => {
    const as = { authData: A.owner };
    const key = `${A.rootScopeId}:website`;
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key, values: { headline: "Join us" } },
      as,
    );
    expect((await tenancy.scopeSettings({ key }, as)).values).toEqual({ headline: "Join us" });
    expect((await tenancy.scopeSettings({ key: "tenant:website" }, as)).values).toEqual({});
  });

  it("a page that is not a coded settings page is invalid_argument, never an empty read", async () => {
    const as = { authData: A.owner };
    expect(await code(tenancy.scopeSettings({ key: "tenant:e2e-nopage" }, as))).toBe(
      "invalid_argument",
    );
    expect(
      await code(
        tenancy.saveScopeSettings(
          { idempotencyKey: idem(), key: "tenant:e2e-nopage", values: { a: 1 } },
          as,
        ),
      ),
    ).toBe("invalid_argument");
  });
});
