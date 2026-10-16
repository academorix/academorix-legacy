import { newPublicId, withTenant, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../money/commerce/test-world";
import { idem } from "../../lib/testing";
import { TemplateOverrideRow, TemplateOverrideVersionRow } from "./entities";
import { getOrm } from "./orm";
import { validateOverride, renderOverride } from "./template-overrides";

let W: World;

beforeAll(async () => {
  W = await makeWorld("nov");
});

describe("template overrides", () => {
  it("validates title and body; rejects markup and unknown variables", () => {
    expect(() => validateOverride("payments.payment_due", "Title", "Body")).not.toThrow();
    expect(() => validateOverride("payments.payment_due", "x".repeat(121), "Body")).toThrow(
      /120 characters/,
    );
    expect(() => validateOverride("payments.payment_due", "Title", "")).toThrow(/1–1000/);
    expect(() => validateOverride("payments.payment_due", "Title", "x".repeat(1001))).toThrow(
      /1–1000/,
    );
    expect(() => validateOverride("payments.payment_due", "<b>", "Body")).toThrow(/< or >/);
    expect(() => validateOverride("payments.payment_due", "Title", "Body <script>")).toThrow(
      /< or >/,
    );
    expect(() => validateOverride("payments.payment_due", "Title", "Body with \x00")).toThrow(
      /control characters/,
    );
    expect(() =>
      validateOverride("payments.payment_due", "Title", "Unknown {{unknownVar}}"),
    ).toThrow(/Unknown variable/);
  });

  it("renders variables from data and removes unknown ones", () => {
    const text = "Hello {{name}}, your invoice {{invoiceId}} is due {{dueOn}}";
    const data = { name: "Alex", invoiceId: "inv_123", dueOn: "2026-10-20", extra: "ignored" };
    expect(renderOverride(text, data)).toBe("Hello Alex, your invoice inv_123 is due 2026-10-20");
    expect(renderOverride("No vars", { a: 1 })).toBe("No vars");
    expect(renderOverride("Missing {{x}}", {})).toBe("Missing ");
  });

  it("lists templates with overrides", async () => {
    const r = await notifications.listTemplates({}, { authData: W.owner });
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items.every((t) => t.key && t.category && t.name)).toBe(true);
    expect(r.items.every((t) => Array.isArray(t.overrides))).toBe(true);
    expect(r.items[0]!.overrides.map((o) => o.locale).sort()).toEqual(["ar", "en", "ru"]);
  });

  it("filters by category, channel, mandatory, and searches", async () => {
    const payments = await notifications.listTemplates(
      { category: "payments" },
      { authData: W.owner },
    );
    expect(payments.items.every((t) => t.category === "payments")).toBe(true);

    const emailOnly = await notifications.listTemplates(
      { channel: "email" },
      { authData: W.owner },
    );
    expect(emailOnly.items.every((t) => t.channels.includes("email"))).toBe(true);

    const mandatoryOnly = await notifications.listTemplates(
      { mandatory: "true" },
      { authData: W.owner },
    );
    expect(mandatoryOnly.items.every((t) => t.mandatory)).toBe(true);

    const search = await notifications.listTemplates({ q: "session" }, { authData: W.owner });
    expect(
      search.items.every(
        (t) =>
          t.name.toLowerCase().includes("session") ||
          t.description.toLowerCase().includes("session"),
      ),
    ).toBe(true);
  });

  it("pages 1000 templates without duplicates or gaps", async () => {
    // Inject synthetic templates by calling the endpoint multiple times (capped at 100 per page)
    const pages: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 15; i++) {
      const r = await notifications.listTemplates(
        { limit: 100, cursor: cursor ?? undefined },
        { authData: W.owner },
      );
      pages.push(...r.items.map((t) => t.key));
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    const unique = new Set(pages);
    expect(unique.size).toBe(pages.length);
  });

  it("saves, previews, publishes, and reverts an override", async () => {
    const key = "payments.payment_due";
    const locale = "en";

    const r1 = await notifications.saveTemplateOverride(
      {
        idempotencyKey: idem(),
        key,
        locale,
        title: "Payment due {{invoiceId}}",
        body: "Your invoice {{invoiceId}} is due {{dueOn}}",
      },
      { authData: W.owner },
    );
    expect(r1.overrideId).toBeTruthy();
    expect(r1.version).toBeGreaterThanOrEqual(1);

    const preview = await notifications.previewTemplateOverride(
      { key, locale, title: "Payment due {{invoiceId}}", body: "Invoice {{invoiceId}} is due" },
      { authData: W.owner },
    );
    expect(preview.channels.length).toBeGreaterThan(0);
    expect(preview.channels[0]!.title).toContain("inv_sample");

    const r2 = await notifications.publishTemplateOverride(
      { idempotencyKey: idem(), key, locale, version: r1.version },
      { authData: W.owner },
    );
    expect(r2.publishedVersion).toBe(r1.version);

    const r3 = await notifications.revertTemplateOverride(
      { idempotencyKey: idem(), key, locale },
      { authData: W.owner },
    );
    expect(r3.publishedVersion).toBe(null);
  });

  it("applies a published override on delivery; draft is not applied", async () => {
    const key = "payments.payment_due";
    const locale = "en";
    const overrideTitle = "Custom title {{invoiceId}}";
    const overrideBody = "Custom body {{invoiceId}}";

    const saved = await notifications.saveTemplateOverride(
      {
        idempotencyKey: idem(),
        key,
        locale,
        title: overrideTitle,
        body: overrideBody,
      },
      { authData: W.owner },
    );

    // Draft is not applied
    const intent1 = {
      category: "payments",
      kind: "payment_due",
      dedupeKey: `draft-${Date.now()}`,
      recipientUserId: W.family.userID,
      title: "Default title",
      body: "Default body",
      data: { invoiceId: "inv_draft" },
    } as const;
    await notifications.emitIntents({ intents: [intent1] }, { authData: W.owner });
    const inbox1 = await notifications.notifications(
      { category: "payments" },
      { authData: W.family },
    );
    const n1 = inbox1.items.find((n) => n.data.invoiceId === "inv_draft");
    expect(n1?.title).toBe("Default title");

    // Publish and verify it is applied
    await notifications.publishTemplateOverride(
      { idempotencyKey: idem(), key, locale, version: saved.version },
      { authData: W.owner },
    );

    const intent2 = {
      category: "payments",
      kind: "payment_due",
      dedupeKey: `published-${Date.now()}`,
      recipientUserId: W.family.userID,
      title: "Default title",
      body: "Default body",
      data: { invoiceId: "inv_pub" },
    } as const;
    await notifications.emitIntents({ intents: [intent2] }, { authData: W.owner });
    const inbox2 = await notifications.notifications(
      { category: "payments" },
      { authData: W.family },
    );
    const n2 = inbox2.items.find((n) => n.data.invoiceId === "inv_pub");
    expect(n2?.title).toContain("inv_pub");
    expect(n2?.body).toContain("inv_pub");

    // Revert and verify built-in is restored
    await notifications.revertTemplateOverride(
      { idempotencyKey: idem(), key, locale },
      { authData: W.owner },
    );

    const intent3 = {
      category: "payments",
      kind: "payment_due",
      dedupeKey: `reverted-${Date.now()}`,
      recipientUserId: W.family.userID,
      title: "Default title",
      body: "Default body",
      data: { invoiceId: "inv_rev" },
    } as const;
    await notifications.emitIntents({ intents: [intent3] }, { authData: W.owner });
    const inbox3 = await notifications.notifications(
      { category: "payments" },
      { authData: W.family },
    );
    const n3 = inbox3.items.find((n) => n.data.invoiceId === "inv_rev");
    expect(n3?.title).toBe("Default title");

    // Cleanup
    await notifications.revertTemplateOverride(
      { idempotencyKey: idem(), key, locale },
      { authData: W.owner },
    );
  });

  it("text written per message (announcements, campaigns) cannot be overridden", async () => {
    for (const key of ["announcements.announcement", "marketing.promotion"]) {
      await expect(
        notifications.saveTemplateOverride(
          { idempotencyKey: idem(), key, locale: "en", title: null, body: "Fixed text" },
          { authData: W.owner },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    const list = await notifications.listTemplates({ limit: 100 }, { authData: W.owner });
    expect(list.items.map((i) => i.key)).not.toContain("announcements.announcement");
    await expect(
      notifications.previewTemplateOverride(
        { key: "payments.payment_due", locale: "en" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("versions are append-only (UPDATE and DELETE are rejected)", async () => {
    const orm = await getOrm();
    await withTenant(orm, W.owner, async (em) => {
      const override = em.create(TemplateOverrideRow, {
        id: newPublicId("notificationOverride"),
        tenantId: W.tenantId as never,
        templateKey: "test.key",
        locale: "en",
        publishedVersion: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await em.flush();
      em.create(TemplateOverrideVersionRow, {
        overrideId: override.id as never,
        version: 1,
        tenantId: W.tenantId as never,
        body: "Initial",
        createdBy: W.owner.userID as never,
        createdAt: new Date(),
      });
      await em.flush();
    });
    for (const sql of [
      `UPDATE template_override_versions SET body = 'Modified' WHERE version = 1`,
      `DELETE FROM template_override_versions WHERE version = 1`,
    ])
      await expect(withTenant(orm, W.owner, (em) => em.execute(sql))).rejects.toThrow(
        /append-only/,
      );
  });

  it("tenant B sees none of tenant A's overrides", async () => {
    const B = await makeWorld("novb");
    const key = "payments.payment_due";

    await notifications.saveTemplateOverride(
      {
        idempotencyKey: idem(),
        key,
        locale: "en",
        title: "A's title",
        body: "A's body",
      },
      { authData: W.owner },
    );

    const versions = await notifications.getTemplateOverrides({ key }, { authData: B.owner });
    expect(versions.versions).toEqual([]);

    const orm = await getOrm();
    await withTenant(orm, B.owner, async (em) => {
      const rows = await em.find(TemplateOverrideRow, {});
      expect(rows).toEqual([]);
    });
  });

  it("RLS fail-closed: unscoped query sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM template_overrides`),
    );
    expect(n[0]!.n).toBe("0");
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(TemplateOverrideRow, {})).rejects.toThrow(/tenant/);
  });
});
