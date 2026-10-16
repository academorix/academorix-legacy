import { newPublicId } from "@academorix/db";
import { ACADEMY_PLANS } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { authAs, idem } from "../../lib/testing";
import { deliverIntent, emailFor } from "./core";
import { onTrialNurture, TRIAL_REPLY_TO } from "./trial";

/*
 * The trial emails: each tip renders in the recipient's language (Arabic right-to-left, Russian
 * readers get the English copy) with UTM-tagged links; the day-14 reminder is the sequence's
 * "choose your plan" email, the day-10 one is unchanged; a tip goes once per (recipient, step);
 * the recipient can turn tips off (category `tips` is not mandatory) but not the reminder.
 */

const academy = { name: "Elite Sports Academy", logoUrl: null };
const note = (key: string, data: Record<string, unknown>) => {
  const [category, kind] = key.split(".") as [string, string];
  return { category, kind, title: "T", body: "B", data, deepLink: null } as unknown as Parameters<
    typeof emailFor
  >[0];
};
const tip = (step: string, day: number) =>
  note("tips.trial_tip", { step, day, trialEndsAt: "2026-11-17T09:00:00Z" });

describe("trial emails", () => {
  it("a tip in the recipient's language, links tagged d<day>-<lang>", async () => {
    const en = await emailFor(tip("athletes", 1), academy, { name: "Reem Saleh", locale: "en" });
    expect(en.subject).toBe("Bring your spreadsheet");
    expect(en.html).toContain("Hi Reem,");
    expect(en.html).toContain(
      "/people/athletes/import?utm_source=email&amp;utm_medium=lifecycle&amp;utm_campaign=trial&amp;utm_content=d1-en",
    );
    expect(en.html).toContain("academorix.com/demo?utm_source=email");
    expect(en.html).toContain("Manage notifications");

    const ar = await emailFor(tip("athletes", 1), academy, { name: "ريم صالح", locale: "ar" });
    expect(ar.subject).toBe("أحضر ملف الإكسل");
    expect(ar.html).toContain('dir="rtl"');
    expect(ar.html).toContain("utm_content=d1-ar");
    expect(ar.html).toContain("academorix.com/ar/demo");

    const ru = await emailFor(tip("invoice", 12), academy, { name: "Ivan", locale: "ru" });
    expect(ru.subject).toBe("Send one invoice, and let it do the chasing");
    expect(ru.html).toContain("utm_content=d12-en");
  });

  it("the day-14 reminder is the sequence's last email; day 10 keeps the reminder template", async () => {
    const data = { daysLeft: 2, trialEndsAt: "2026-11-17T09:00:00Z" };
    const last = await emailFor(note("account.trial_reminder", { ...data, day: 14 }), academy, {
      name: "Reem",
      locale: "en",
    });
    expect(last.subject).toBe("Your trial ends in 2 days. Nothing will be deleted.");
    expect(last.html).toContain("utm_content=d14-en");
    expect(last.html).not.toContain("Manage notifications"); // mandatory account notice
    const p = (id: "starter" | "pro" | "business") => ACADEMY_PLANS[id].monthlyPriceMinor / 100;
    expect(last.text).toContain(
      `Starter ${p("starter")} · Pro ${p("pro")} · Business ${p("business")}`,
    );

    const ten = await emailFor(note("account.trial_reminder", { ...data, day: 10 }), academy, {
      name: "Reem",
      locale: "en",
    });
    expect(ten.subject).toBe("Your Academorix trial ends in 2 days");
  });

  it("goes once per recipient and step, by email only, with replies to the team", async () => {
    const tenantId = newPublicId("tenant");
    const owner = newPublicId("user");
    const msg = {
      version: 1 as const,
      tenantId,
      step: "session" as const,
      day: 3,
      trialEndsAt: new Date(Date.now() + 11 * 86_400_000).toISOString(),
      recipientUserIds: [owner, owner],
      occurredAt: new Date().toISOString(),
    };
    expect(await onTrialNurture(msg)).toBe(1);
    expect(await onTrialNurture(msg)).toBe(0); // redelivery / cron re-run
    expect(TRIAL_REPLY_TO).toBe("hello@academorix.com");
  });

  it("honours the preference: tips can be turned off, unlike account notices", async () => {
    const tenantId = newPublicId("tenant");
    const userId = newPublicId("user");
    await notifications.updateNotificationPreferences(
      { idempotencyKey: idem(), patch: { matrix: { tips: { email: false } } } },
      { authData: authAs({ tenantID: tenantId, userID: userId }) },
    );
    const intent = (category: "tips" | "account") =>
      ({
        category,
        kind: category === "tips" ? "trial_tip" : "trial_reminder",
        dedupeKey: `k-${category}`,
        recipientUserId: userId,
        title: "T",
        body: "B",
        createdAt: new Date().toISOString(),
        channels: ["email"],
        data: { step: "coach", day: 7, daysLeft: 2, trialEndsAt: new Date().toISOString() },
      }) as unknown as Parameters<typeof deliverIntent>[1];
    const email = (r: Awaited<ReturnType<typeof deliverIntent>>) =>
      r.decisions.find((d) => d.channel === "email");
    expect(email(await deliverIntent(tenantId, intent("tips")))).toMatchObject({
      action: "skip",
      reason: "muted",
    });
    expect(email(await deliverIntent(tenantId, intent("account")))?.action).not.toBe("skip");
  });
});
