import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, finance } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import { careFiles } from "../../../../../../platform/files/src/modules/files/services/bucket";
import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan";
import { makeWorld, type World } from "../../../../../commerce/src/__tests__/test-world";

/* Row 15.30: a vendor's papers and a recurring expense's contract are finance_document uploads. */

let W: World;
beforeAll(async () => {
  W = await makeWorld("fdoc");
});

async function upload(by: AuthData, purpose: string): Promise<string> {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose,
      name: "contract.pdf",
      mime: "application/pdf",
      sizeBytes: 5,
    },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", W.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "application/pdf" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: W.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime: "application/pdf",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code,
  );

describe("finance documents", () => {
  it("a vendor keeps its papers; finance staff open them, a family can't; wrong uploads are refused", async () => {
    const owner = { authData: W.owner };
    const wrong = await upload(W.owner, "document");
    expect(
      await code(
        finance.saveVendor(
          { idempotencyKey: idem(), name: "Landlord", taxNumber: null, documentFileIds: [wrong] },
          owner,
        ),
      ),
    ).toBe("invalid_argument");

    const licence = await upload(W.owner, "finance_document");
    const v = await finance.saveVendor(
      { idempotencyKey: idem(), name: "Landlord", taxNumber: null, documentFileIds: [licence] },
      owner,
    );
    expect(v.documentFileIds).toEqual([licence]);
    expect(
      (await files.downloadUrl({ fileId: licence }, { authData: W.finance })).url,
    ).toBeTruthy();
    expect(await code(files.downloadUrl({ fileId: licence }, { authData: W.family }))).toBe(
      "not_found",
    );
    // An edit without the field keeps the papers; an explicit list replaces them.
    const kept = await finance.saveVendor(
      { idempotencyKey: idem(), id: v.id, name: "Landlord LLC", taxNumber: null },
      owner,
    );
    expect(kept.documentFileIds).toEqual([licence]);
    const cleared = await finance.saveVendor(
      {
        idempotencyKey: idem(),
        id: v.id,
        name: "Landlord LLC",
        taxNumber: null,
        documentFileIds: [],
      },
      owner,
    );
    expect(cleared.documentFileIds).toEqual([]);

    const cat = await finance.saveCategory(
      { idempotencyKey: idem(), code: "rent", name: "Rent", vatReclaimable: true },
      owner,
    );
    const lease = await upload(W.owner, "finance_document");
    const r = await finance.saveRecurringExpense(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat.id,
        payee: { kind: "vendor", vendorId: v.id },
        description: "Office rent",
        totalMinor: 5_000,
        vatRateBps: 0,
        cadence: "monthly",
        startsOn: new Date().toISOString().slice(0, 10),
        endsOn: null,
        documentFileIds: [lease],
      },
      owner,
    );
    expect(r.documentFileIds).toEqual([lease]);
  });
});
