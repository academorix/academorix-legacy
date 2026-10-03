import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { studio } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import type { AuthData } from "../lib/auth-data";
import { getOrm } from "./orm";
import { newPublicId } from "@academorix/db";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's studio
 * assets (photos, videos, templates); RLS is fail-closed.
 */
describe("studio isolation", () => {
  let tenantA: string;
  let tenantB: string;
  let ownerA: AuthData;
  let ownerB: AuthData;
  let assetIdA: string;
  let templateIdA: string;

  beforeAll(async () => {
    // Create tenant A
    const slugA = testSlug("sa");
    const tA = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Studio A group",
      slug: slugA,
      name: "Studio A academy",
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
    const slugB = testSlug("sb");
    const tB = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Studio B group",
      slug: slugB,
      name: "Studio B academy",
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

    // Upload an asset for tenant A
    const assetA = await studio.uploadAsset({
      idempotencyKey: idem(),
      filename: "photo.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1024 * 500,
      sha256: "abc123",
      category: "event_photo",
      context: {
        eventId: newPublicId("event"),
      },
      tags: ["team", "training"],
      uploadedBy: ownerA.userID,
    }, { authData: ownerA });

    assetIdA = assetA.id;

    // Create a template for tenant A
    const templateA = await studio.createTemplate({
      idempotencyKey: idem(),
      name: "Certificate Template A",
      type: "certificate",
      design: {
        background: assetIdA,
        layout: "landscape",
        fields: ["name", "date", "achievement"],
      },
      variables: ["name", "date", "achievement"],
    }, { authData: ownerA });

    templateIdA = templateA.id;
  });

  it("list: B's staff see none of A's assets", async () => {
    const assetsB = await studio.listAssets({
      category: null,
      context: null,
      tags: null,
    }, { authData: ownerB });

    expect(assetsB.assets.map(a => a.id)).not.toContain(assetIdA);
    expect(assetsB.assets).toHaveLength(0);
  });

  it("get: B reading A's asset is not_found", async () => {
    await expect(
      studio.getAsset({ id: assetIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("list: B's staff see none of A's templates", async () => {
    const templatesB = await studio.listTemplates({
      type: null,
    }, { authData: ownerB });

    expect(templatesB.templates.map(t => t.id)).not.toContain(templateIdA);
    expect(templatesB.templates).toHaveLength(0);
  });

  it("get: B reading A's template is not_found", async () => {
    await expect(
      studio.getTemplate({ id: templateIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B updating A's asset is not_found", async () => {
    await expect(
      studio.updateAsset({
        idempotencyKey: idem(),
        id: assetIdA,
        tags: ["hacked"],
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete: B deleting A's asset is not_found", async () => {
    await expect(
      studio.deleteAsset({
        idempotencyKey: idem(),
        id: assetIdA,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("render: B rendering A's template is not_found", async () => {
    await expect(
      studio.renderTemplate({
        idempotencyKey: idem(),
        templateId: templateIdA,
        variables: {
          name: "Test",
          date: "2026-01-01",
          achievement: "Test",
        },
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's assets, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(tenantA, async () => {
      const assetsA = await orm.em.findAll("AssetRow", {});
      expect(assetsA.length).toBeGreaterThan(0);
      expect(assetsA.map(a => a.id)).toContain(assetIdA);
    });

    await withTenant(tenantB, async () => {
      const assetsB = await orm.em.findAll("AssetRow", {});
      expect(assetsB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert an asset for tenant A", async () => {
    await withTenant(tenantB, async () => {
      const orm = await getOrm();
      const asset = orm.em.create("AssetRow", {
        id: assetIdA,
        tenantId: tenantA, // Wrong tenant
        filename: "hacked.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 1024,
        sha256: "def456",
        category: "event_photo",
        uploadedBy: ownerB.userID,
        uploadedAt: new Date(),
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
