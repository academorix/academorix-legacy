import { fromPublicId, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { careFiles } from "../../../../../../files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../../files/src/modules/files/actions/scan.action";

/*
 * Row 12.33: a business entity's legal documents download from every academy of its account
 * (files keep them under the uploading academy), for owners / admins only, never another account.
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
let B: Awaited<ReturnType<typeof academy>>;
let Other: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("edua", null);
  B = await academy("edub", A.accountId);
  Other = await academy("eduo", null);
});

describe("entity document download across an account's academies", () => {
  it("signs for owners / admins of any academy of the account, never a coach or another account", async () => {
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "entity_document",
        name: "vat-certificate.pdf",
        mime: "application/pdf",
        sizeBytes: 5,
      },
      { authData: A.owner },
    );
    const key = `${fromPublicId("tenant", A.tenantId)}/${fromPublicId("file", up.file.id)}`;
    await careFiles.upload(key, Buffer.from("12345"), { contentType: "application/pdf" });
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: up.file.id },
      { authData: A.owner },
    );
    await onFileUploaded({
      version: 1,
      dedupeKey: up.file.id,
      tenantId: A.tenantId,
      fileId: up.file.id,
      purpose: "entity_document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: 5,
      occurredAt: new Date().toISOString(),
    });
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Edu Papers Co",
        country: "SA",
        type: "company",
        vatNumber: "300000000000003",
        crNumber: "1010101010",
        address: "Riyadh",
      },
      { authData: A.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { documentIds: [up.file.id] } },
      { authData: A.owner },
    );
    const req = { entityId: e.id, fileId: up.file.id };

    // The uploading academy, and its sibling (files alone answers not_found there).
    expect((await tenancy.entityDocumentUrl(req, { authData: A.owner })).url).toMatch(/^http/);
    expect(await code(files.downloadUrl({ fileId: up.file.id }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect((await tenancy.entityDocumentUrl(req, { authData: B.owner })).url).toMatch(/^http/);

    const coach = authAs({ tenantID: B.tenantId, grants: [grant("coach", B.rootPath)] });
    expect(await code(tenancy.entityDocumentUrl(req, { authData: coach }))).toBe(
      "permission_denied",
    );
    expect(await code(tenancy.entityDocumentUrl(req, { authData: Other.owner }))).toBe("not_found");
    // Only a file the entity lists.
    expect(
      await code(
        tenancy.entityDocumentUrl(
          { entityId: e.id, fileId: newPublicId("file") },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });
});
