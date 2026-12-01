import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { idem } from "#lib/testing";
import { renderCopy } from "../services/copy.service";
import { getOrm } from "../../../database/orm";

const KEY = "schedule.session_changed";
const moved = {
  category: "schedule",
  kind: "session_changed",
  title: "Moved: U12 Training",
  body: "Now 2026-10-20 17:00.",
  data: { title: "U12 Training", startsAt: "2026-10-20T17:00:00Z" },
};

describe("notification copy (2.47)", () => {
  let A: World;
  let B: World;

  beforeAll(async () => {
    A = await makeWorld("ca");
    B = await makeWorld("cb");
    await notifications.saveTemplateCopy(
      {
        idempotencyKey: idem(),
        key: KEY,
        locale: "ar",
        channel: "push",
        status: "published",
        subject: "تغيير الموعد: {{title}}",
        body: "الموعد الجديد {{startsAt}}",
      },
      { authData: A.owner },
    );
  });

  it("an Arabic override reaches an ar recipient; an en recipient gets the default", async () => {
    const orm = await getOrm();
    const as = (locale: "ar" | "en") => async () => ({ locale, academyName: "A" });
    const ar = await withTenant(orm, A.owner, (em) => renderCopy(em, moved, "push", as("ar")));
    expect(ar).toEqual({
      title: "تغيير الموعد: U12 Training",
      body: "الموعد الجديد 2026-10-20 17:00",
      overridden: true,
    });
    const en = await withTenant(orm, A.owner, (em) => renderCopy(em, moved, "push", as("en")));
    expect(en).toMatchObject({ title: moved.title, body: moved.body, overridden: false });
  });

  it("another academy is unaffected (isolation)", async () => {
    const orm = await getOrm();
    const b = await withTenant(orm, B.owner, (em) =>
      renderCopy(em, moved, "push", async () => ({ locale: "ar", academyName: "B" })),
    );
    expect(b).toMatchObject({ title: moved.title, body: moved.body, overridden: false });
    const view = await notifications.templateCopy(
      { key: KEY, locale: "ar" },
      { authData: B.owner },
    );
    expect(view.channels.every((c) => !c.draft && !c.published)).toBe(true);
  });

  it("GET shows the published copy with a filled preview and the allowed variables", async () => {
    const v = await notifications.templateCopy({ key: KEY, locale: "ar" }, { authData: A.owner });
    const push = v.channels.find((c) => c.channel === "push")!;
    expect(push.published?.preview.subject).toBe("تغيير الموعد: U12 Training");
    expect(v.variables.map((x) => x.name)).toContain("startsAt");
    expect(v.canEdit).toBe(true);
  });

  it("refuses a variable the key does not list, an unknown key and a family caller", async () => {
    const base = { key: KEY, locale: "en", channel: "sms", status: "published" as const };
    await expect(
      notifications.saveTemplateCopy(
        { ...base, idempotencyKey: idem(), body: "Hi {{guardianPhone}}" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      notifications.saveTemplateCopy(
        { ...base, key: "nope.nope", idempotencyKey: idem(), body: "Hi" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      notifications.saveTemplateCopy(
        { ...base, idempotencyKey: idem(), body: "Hi" },
        { authData: A.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("a draft does not send; publish replaces it; removed returns to the default", async () => {
    const save = (status: "draft" | "published" | "removed", body = "Draft {{title}}") =>
      notifications.saveTemplateCopy(
        { idempotencyKey: idem(), key: KEY, locale: "en", channel: "sms", status, body },
        { authData: A.owner },
      );
    const orm = await getOrm();
    const sms = () =>
      withTenant(orm, A.owner, (em) =>
        renderCopy(em, moved, "sms", async () => ({ locale: "en", academyName: "A" })),
      );
    await save("draft");
    expect((await sms()).overridden).toBe(false);
    const pub = await save("published", "Moved: {{title}}");
    const row = pub.channels.find((c) => c.channel === "sms")!;
    expect(row.draft).toBeNull();
    expect(row.published?.subject).toBeNull();
    expect((await sms()).body).toBe("Moved: U12 Training");
    await save("removed");
    expect((await sms()).overridden).toBe(false);
  });

  it("the template list says which wording each academy sends (ACA-379, spec 051 §52)", async () => {
    const a = await notifications.adminNotificationSettings({ authData: A.owner });
    expect(a.templates.find((t) => t.key === KEY)?.copy).toBe("published");
    expect(a.templates.filter((t) => t.key !== KEY).every((t) => t.copy === "standard")).toBe(true);
    // Isolation: A's copy is not B's.
    const b = await notifications.adminNotificationSettings({ authData: B.owner });
    expect(b.templates.find((t) => t.key === KEY)?.copy).toBe("standard");
    // A draft alone reads "draft".
    await notifications.saveTemplateCopy(
      {
        idempotencyKey: idem(),
        key: KEY,
        locale: "en",
        channel: "push",
        status: "draft",
        subject: "Moved: {{title}}",
        body: "Now {{startsAt}}",
      },
      { authData: B.owner },
    );
    const b2 = await notifications.adminNotificationSettings({ authData: B.owner });
    expect(b2.templates.find((t) => t.key === KEY)?.copy).toBe("draft");
  });
});
