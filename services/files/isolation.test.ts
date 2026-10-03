import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import type { AuthData } from "../lib/auth-data";
import { getOrm } from "./orm";
import { newPublicId } from "@academorix/db";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's files;
 * RLS is fail-closed. File metadata is tenant-scoped; the bucket path includes tenant.
 */
describe("files isolation", () => {
  let tenantA: string;
  let tenantB: string;
  let ownerA: AuthData;
  let ownerB: AuthData;
  let slotIdA: string;
  let fileRefIdA: string;

  beforeAll(async () => {
    // Create tenant A
    const slugA = testSlug("fa");
    const tA = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Files A group",
      slug: slugA,
      name: "Files A academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    tenantA = tA.tenantId;
    ownerA = authAs({
      tenantID: tenantA,
      grants: [grant("owner", tA.rootPath)],
      name: "Owner A",
    });

    // Create tenant B
    const slugB = testSlug("fb");
    const tB = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Files B group",
      slug: slugB,
      name: "Files B academy",
      businessType: "academy",
      brandColor: "#654321",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    tenantB = tB.tenantId;
    ownerB = authAs({
      tenantID: tenantB,
      grants: [grant("owner", tB.rootPath)],
      name: "Owner B",
    });

    // Create a file slot for tenant A
    const slotA = await files.createFileSlot({
      idempotencyKey: idem(),
      category: "athlete_document",
      context: {
        athleteId: newPublicId("athlete"),
        documentId: newPublicId("document"),
      },
      allowedMimeTypes: ["application/pdf", "image/jpeg"],
      maxSizeBytes: 10 * 1024 * 1024,
      retentionDays: 365,
    }, { authData: ownerA });

    slotIdA = slotA.id;

    // Upload a file to the slot
    const fileRefA = await files.registerFileUpload({
      idempotencyKey: idem(),
      slotId: slotIdA,
      filename: "passport.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024 * 100,
      sha256: "abc123",
      uploadedBy: ownerA.userID,
    }, { authData: ownerA });

    fileRefIdA = fileRefA.id;
  });

  it("list: B's staff see none of A's file slots", async () => {
    const slotsB = await files.listFileSlots({
      category: null,
      context: null,
    }, { authData: ownerB });

    expect(slotsB.slots.map(s => s.id)).not.toContain(slotIdA);
    expect(slotsB.slots).toHaveLength(0);
  });

  it("get: B reading A's file slot is not_found", async () => {
    await expect(
      files.getFileSlot({ id: slotIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("list: B's staff see none of A's file refs", async () => {
    const filesB = await files.listFiles({
      slotId: null,
      category: null,
    }, { authData: ownerB });

    expect(filesB.files.map(f => f.id)).not.toContain(fileRefIdA);
    expect(filesB.files).toHaveLength(0);
  });

  it("get: B reading A's file ref is not_found", async () => {
    await expect(
      files.getFile({ id: fileRefIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B deleting A's file is not_found", async () => {
    await expect(
      files.deleteFile({
        idempotencyKey: idem(),
        id: fileRefIdA,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("download: B getting A's file download URL is not_found", async () => {
    await expect(
      files.getDownloadUrl({ id: fileRefIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's files, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(tenantA, async () => {
      const slotsA = await orm.em.findAll("FileSlotRow", {});
      expect(slotsA.length).toBeGreaterThan(0);
      expect(slotsA.map(s => s.id)).toContain(slotIdA);
    });

    await withTenant(tenantB, async () => {
      const slotsB = await orm.em.findAll("FileSlotRow", {});
      expect(slotsB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert a file for tenant A's slot", async () => {
    await withTenant(tenantB, async () => {
      const orm = await getOrm();
      const file = orm.em.create("FileRefRow", {
        id: fileRefIdA,
        tenantId: tenantA, // Wrong tenant
        slotId: slotIdA,
        filename: "hacked.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        sha256: "def456",
        uploadedBy: ownerB.userID,
        uploadedAt: new Date(),
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
