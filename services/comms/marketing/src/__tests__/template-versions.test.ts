import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import type { MarketingContent } from "@academorix/domain";
import { marketing } from "~encore/clients";
import { idem } from "../../../../lib/testing";
import { buildTestWorld, type TestWorld } from "../../../../academy/people/src/__tests__/testing";
import { TemplateVersionRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

describe("template versions", () => {
  let world: TestWorld;

  beforeAll(async () => {
    world = await buildTestWorld();
  });

  it("creates template with version 1", async () => {
    const content: MarketingContent = {
      default: { en: { subject: "Test", body: "Hello {{first_name}}" } },
    };

    const result = await marketing.createMarketingTemplate(
      {
        name: "Test Template",
        channels: ["email"],
        content,
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    expect(result.version).toBe(1);
    expect(result.name).toBe("Test Template");

    const versions = await marketing.templateVersions(
      { templateId: result.id },
      { authData: world.owner },
    );
    expect(versions.items).toHaveLength(1);
    expect(versions.items[0]!.version).toBe(1);
  });

  it("increments version on content change", async () => {
    const created = await marketing.createMarketingTemplate(
      {
        name: "Test Template",
        channels: ["email"],
        content: { default: { en: { subject: "V1", body: "Version 1" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    const updated = await marketing.updateMarketingTemplate(
      {
        templateId: created.id,
        content: { default: { en: { subject: "V2", body: "Version 2" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    expect(updated.version).toBe(2);

    const versions = await marketing.templateVersions(
      { templateId: created.id },
      { authData: world.owner },
    );
    expect(versions.items).toHaveLength(2);
    expect(versions.items[0]!.version).toBe(2);
    expect(versions.items[1]!.version).toBe(1);
  });

  it("does not increment version on archive/unarchive", async () => {
    const created = await marketing.createMarketingTemplate(
      {
        name: "Test Template",
        channels: ["email"],
        content: { default: { en: { subject: "Test", body: "Body" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    const archived = await marketing.updateMarketingTemplate(
      {
        templateId: created.id,
        archived: true,
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    expect(archived.version).toBe(1);

    const versions = await marketing.templateVersions(
      { templateId: created.id },
      { authData: world.owner },
    );
    expect(versions.items).toHaveLength(1);
  });

  it("increments version on name change", async () => {
    const created = await marketing.createMarketingTemplate(
      {
        name: "Original Name",
        channels: ["email"],
        content: { default: { en: { subject: "Test", body: "Body" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    const updated = await marketing.updateMarketingTemplate(
      {
        templateId: created.id,
        name: "New Name",
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    expect(updated.version).toBe(2);
    expect(updated.name).toBe("New Name");

    const versions = await marketing.templateVersions(
      { templateId: created.id },
      { authData: world.owner },
    );
    expect(versions.items).toHaveLength(2);
  });

  it("restores a previous version", async () => {
    const created = await marketing.createMarketingTemplate(
      {
        name: "Test Template",
        channels: ["email"],
        content: { default: { en: { subject: "V1", body: "Version 1" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    await marketing.updateMarketingTemplate(
      {
        templateId: created.id,
        content: { default: { en: { subject: "V2", body: "Version 2" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    const restored = await marketing.restoreTemplateVersion(
      {
        templateId: created.id,
        version: 1,
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    expect(restored.version).toBe(3);
    expect(restored.content.default.en?.subject).toBe("V1");

    const versions = await marketing.templateVersions(
      { templateId: created.id },
      { authData: world.owner },
    );
    expect(versions.items).toHaveLength(3);
  });

  it("lists versions in descending order", async () => {
    const created = await marketing.createMarketingTemplate(
      {
        name: "Test Template",
        channels: ["email"],
        content: { default: { en: { subject: "V1", body: "Version 1" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    await marketing.updateMarketingTemplate(
      {
        templateId: created.id,
        content: { default: { en: { subject: "V2", body: "Version 2" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    await marketing.updateMarketingTemplate(
      {
        templateId: created.id,
        content: { default: { en: { subject: "V3", body: "Version 3" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    const versions = await marketing.templateVersions(
      { templateId: created.id },
      { authData: world.owner },
    );
    expect(versions.items).toHaveLength(3);
    expect(versions.items[0]!.version).toBe(3);
    expect(versions.items[1]!.version).toBe(2);
    expect(versions.items[2]!.version).toBe(1);
  });

  it("preview returns rendered HTML", async () => {
    const created = await marketing.createMarketingTemplate(
      {
        name: "Test Template",
        channels: ["email"],
        content: { default: { en: { subject: "Hello", body: "Hi {{first_name}}" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    const preview = await marketing.previewTemplate(
      {
        templateId: created.id,
        channel: "email",
      },
      { authData: world.owner },
    );

    expect(preview.html).toContain("Sample");
    expect(preview.text).toContain("Sample");
    expect(preview.html).toContain("Unsubscribe");
  });

  it("the ORM holds every version of one template as its own row (the entity key is template and version)", async () => {
    const created = await marketing.createMarketingTemplate(
      {
        name: "Two versions",
        channels: ["email"],
        content: { default: { en: { subject: "V1", body: "Version 1" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );
    await marketing.updateMarketingTemplate(
      {
        templateId: created.id,
        content: { default: { en: { subject: "V2", body: "Version 2" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );
    // Both rows of the template load in one read and stay two entities; with the key on the template alone the
    // identity map would have folded them into one.
    // (The table has no tenant column, row security isolates it through the template, so the ORM's tenant filter is off.)
    const rows = await withTenant(await getOrm(), world.owner, (em) =>
      em.find(
        TemplateVersionRow,
        { templateId: created.id as never },
        { filters: { tenant: false } },
      ),
    );
    expect(rows.map((r) => r.version).sort()).toEqual([1, 2]);
    expect(new Set(rows.map((r) => r.content.default?.en?.subject)).size).toBe(2);
  });

  it("isolates versions by tenant", async () => {
    const worldB = await buildTestWorld();

    const created = await marketing.createMarketingTemplate(
      {
        name: "Template A",
        channels: ["email"],
        content: { default: { en: { subject: "A", body: "A" } } },
        idempotencyKey: idem(),
      },
      { authData: world.owner },
    );

    // Tenant B should not see tenant A's template versions
    const code = async (p: Promise<unknown>) => {
      try {
        await p;
        return "ok";
      } catch (e) {
        return (e as { code?: string }).code ?? String(e);
      }
    };

    expect(
      await code(
        marketing.templateVersions({ templateId: created.id }, { authData: worldB.owner }),
      ),
    ).toBe("not_found");
  });
});
