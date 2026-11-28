import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION, aiCreditMonth } from "@academorix/domain";
import { afterEach, describe, expect, it } from "vitest";
import { ai, config, notifications, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { AI_MONTHLY_BUDGET_REACHED } from "./budget";
import {
  budgetAlertCopy,
  budgetNoticeKey,
  notifyBudgetAlert,
  percentUsed,
  setBudgetAlertDepsForTests,
  usd,
  type BudgetAlertDeps,
} from "./budget-alerts";
import { getOrm } from "./orm";

/*
 * The platform spend ceiling's operator alert (CTO 2026-11-25, option A): at 80% and 100% of
 * `ai.budget.monthlyCapMicros`, once each per month, an email to the roster's `billing` /
 * `platform_config` operators only (support.listOperators → identity.supportContacts →
 * notifications.sendTransactionalEmail). Numbers only. With Resend unset (`encore test`) the
 * account door answers `skipped` and nothing fails. The same operators get one Ops inbox notice per
 * month and threshold (ACA-2271, notifications.deliverOperatorNotices); either channel failing
 * leaves the other alone.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const globalFlag = (key: string, value: number | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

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
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  const owner = as("owner");
  await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, { authData: owner });
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: owner },
  );
  return { ...t, as };
}

const gen = (who: AuthData) =>
  ai.generate(
    { capability: "coach.brief", system: "Be brief.", prompt: "Summarise the week" },
    { authData: who },
  );

const sql = async (q: string, params: unknown[] = []) =>
  (await getOrm()).em.fork().getConnection().execute(q, params);

async function setSpend(micros: number) {
  await sql(
    `INSERT INTO ai_platform_spend (month, cost_micros, updated_at) VALUES (?, ?, now())
     ON CONFLICT (month) DO UPDATE SET cost_micros = EXCLUDED.cost_micros`,
    [aiCreditMonth(), micros],
  );
}

/** A roster: two eligible operators (en, ar) and two who must get nothing. */
const BILLING = newPublicId("user");
const CONFIG = newPublicId("user");
const SUPPORT_ONLY = newPublicId("user");
const RELEASES = newPublicId("user");
const ROSTER = [
  { userId: BILLING, capabilities: ["billing"] },
  { userId: CONFIG, capabilities: ["support", "platform_config"] },
  { userId: SUPPORT_ONLY, capabilities: ["support"] },
  { userId: RELEASES, capabilities: ["releases", "roster", "verification_review"] },
];
const ADDRESS: Record<string, { email: string; locale: string | null }> = {
  [BILLING]: { email: "billing-op@example.test", locale: "en" },
  [CONFIG]: { email: "config-op@example.test", locale: "ar" },
  [SUPPORT_ONLY]: { email: "support-op@example.test", locale: "en" },
  [RELEASES]: { email: "releases-op@example.test", locale: null },
};
const fakeRoster: Pick<BudgetAlertDeps, "operators" | "contacts"> = {
  operators: async () => ROSTER,
  contacts: async (ids) => ids.map((userId) => ({ userId, ...ADDRESS[userId]! })),
};

type Mail = Parameters<BudgetAlertDeps["send"]>[0];

afterEach(() => setBudgetAlertDepsForTests(null));

describe("platform budget alert email (billing / platform_config operators only)", () => {
  it("80% emails each eligible operator once, 100% once more, nothing repeats in the month", async () => {
    const sent: Mail[] = [];
    setBudgetAlertDepsForTests({
      ...fakeRoster,
      send: async (m) => {
        sent.push(m);
        return { status: "sent" };
      },
    });
    const A = await academy("aid1e");
    await sql("DELETE FROM ai_platform_budget_alerts WHERE month = ?", [aiCreditMonth()]);
    await globalFlag("ai.budget.monthlyCapMicros", 1_000_000); // US$1
    try {
      await setSpend(799_999);
      await gen(A.as("coach")); // crosses 80%
      expect(sent.map((m) => m.to).sort()).toEqual([
        "billing-op@example.test",
        "config-op@example.test",
      ]);
      const month = aiCreditMonth();
      expect(sent.map((m) => m.idempotencyKey).sort()).toEqual(
        [`ai-budget:${month}:80:${BILLING}`, `ai-budget:${month}:80:${CONFIG}`].sort(),
      );
      const en = sent.find((m) => m.to === "billing-op@example.test")!;
      expect(en.subject).toBe("Academorix AI: 80% of this month's platform AI budget used");
      expect(en.text).toContain(`Platform AI spend for ${month} has reached 80%`);
      expect(en.text).toContain("of US$1.00");
      const ar = sent.find((m) => m.to === "config-op@example.test")!;
      expect(ar.subject).toContain("80%");
      expect(ar.text).toContain("دولار أمريكي");
      // The Ops inbox: one notice each for the eligible operators, none for the others.
      const inbox = await notifications.listOperatorNotices({ userId: BILLING, locale: "en" });
      expect(inbox.unread).toBe(1);
      expect(inbox.notices[0]).toMatchObject({
        kind: "ai_budget_alert",
        title: "80% of this month's platform AI budget used",
      });
      expect((await notifications.listOperatorNotices({ userId: CONFIG })).unread).toBe(1);
      expect((await notifications.listOperatorNotices({ userId: SUPPORT_ONLY })).notices).toEqual(
        [],
      );
      expect((await notifications.listOperatorNotices({ userId: RELEASES })).notices).toEqual([]);

      await gen(A.as("coach")); // still past 80%: nothing more
      expect(sent).toHaveLength(2);

      await setSpend(999_999);
      await gen(A.as("coach")); // crosses 100%
      expect(sent).toHaveLength(4);
      expect(
        sent
          .slice(2)
          .map((m) => m.idempotencyKey)
          .sort(),
      ).toEqual([`ai-budget:${month}:100:${BILLING}`, `ai-budget:${month}:100:${CONFIG}`].sort());
      expect((await notifications.listOperatorNotices({ userId: BILLING })).unread).toBe(2);
      expect(sent.find((m) => m.idempotencyKey.endsWith(`:100:${BILLING}`))!.subject).toBe(
        "Academorix AI: this month's platform AI budget is used up",
      );

      // Refused from here on, and no alert goes out again this month.
      await expect(gen(A.as("coach"))).rejects.toMatchObject({
        code: "resource_exhausted",
        message: AI_MONTHLY_BUDGET_REACHED,
      });
      await globalFlag("ai.budget.monthlyCapMicros", 2_000_000);
      await setSpend(1_999_999);
      await gen(A.as("coach")); // past 100% of the raised ceiling: the month's alerts were sent
      expect(sent).toHaveLength(4);
      // No operator without billing / platform_config was ever emailed.
      expect(
        sent.some((m) => m.to.startsWith("support-op") || m.to.startsWith("releases-op")),
      ).toBe(false);
    } finally {
      await globalFlag("ai.budget.monthlyCapMicros", null);
    }
  });

  it("through the real account door with Resend unset: each send is skipped and nothing fails", async () => {
    setBudgetAlertDepsForTests(fakeRoster);
    const out = await notifyBudgetAlert({
      month: "2026-11",
      threshold: 80,
      spendMicros: 160_000_000,
      capMicros: 200_000_000,
    });
    expect(out.map((r) => r.userId).sort()).toEqual([BILLING, CONFIG].sort());
    expect(out.map((r) => r.status)).toEqual(["skipped", "skipped"]);
  });

  it("never throws: a roster or send failure is logged and answers what was sent", async () => {
    setBudgetAlertDepsForTests({
      operators: async () => {
        throw new Error("support unavailable");
      },
    });
    await expect(
      notifyBudgetAlert({ month: "2026-11", threshold: 100, spendMicros: 1, capMicros: 1 }),
    ).resolves.toEqual([]);
    setBudgetAlertDepsForTests({
      ...fakeRoster,
      send: async () => {
        throw new Error("provider down");
      },
    });
    const out = await notifyBudgetAlert({
      month: "2026-11",
      threshold: 100,
      spendMicros: 1,
      capMicros: 1,
    });
    expect(out.map((r) => r.status)).toEqual(["failed", "failed"]);
  });

  it("the inbox and the email: one failing leaves the other; a repeat adds no notice", async () => {
    const asked: { ids: string[]; key: string }[] = [];
    setBudgetAlertDepsForTests({
      ...fakeRoster,
      inbox: async (ids, a) => {
        asked.push({ ids, key: budgetNoticeKey(a) });
        throw new Error("notifications unavailable");
      },
    });
    const a = { month: "2026-09", threshold: 80 as const, spendMicros: 8, capMicros: 10 };
    const out = await notifyBudgetAlert(a);
    expect(out.map((r) => r.status)).toEqual(["skipped", "skipped"]);
    expect(asked).toEqual([{ ids: [BILLING, CONFIG], key: "ai-budget:2026-09:80" }]);

    setBudgetAlertDepsForTests({
      ...fakeRoster,
      send: async () => {
        throw new Error("provider down");
      },
    });
    const b = { ...a, month: "2026-08" };
    expect((await notifyBudgetAlert(b)).map((r) => r.status)).toEqual(["failed", "failed"]);
    await notifyBudgetAlert(b); // a retry: the inbox keeps one notice
    const notes = (await notifications.listOperatorNotices({ userId: BILLING })).notices;
    expect(notes.filter((n) => n.body.includes("2026-08"))).toHaveLength(1);
  });

  it("an empty roster sends nothing; the real collaborators never throw", async () => {
    setBudgetAlertDepsForTests({ operators: async () => [] });
    await expect(
      notifyBudgetAlert({ month: "2026-11", threshold: 80, spendMicros: 8, capMicros: 10 }),
    ).resolves.toEqual([]);
    setBudgetAlertDepsForTests(null);
    await expect(
      notifyBudgetAlert({ month: "2026-11", threshold: 80, spendMicros: 8, capMicros: 10 }),
    ).resolves.toBeInstanceOf(Array);
  });

  it("the copy carries numbers only: percentage, spend, ceiling, month", () => {
    const a = {
      month: "2026-11",
      threshold: 80 as const,
      spendMicros: 160_500_000,
      capMicros: 200_000_000,
    };
    expect(usd(200_000_000)).toBe("200.00");
    expect(usd(160_509_999)).toBe("160.50");
    expect(usd(1_234_567_890_000)).toBe("1,234,567.89");
    expect(percentUsed(160_500_000, 200_000_000)).toBe(80);
    expect(budgetAlertCopy(a, "en")).toEqual({
      subject: "Academorix AI: 80% of this month's platform AI budget used",
      text: "Platform AI spend for 2026-11 has reached 80% of the monthly limit: US$160.50 of US$200.00. New AI questions stop at 100% until the 1st (UTC), or until the limit is raised in Ops → Flags (ai.budget.monthlyCapMicros).",
    });
    expect(
      budgetAlertCopy({ ...a, threshold: 100, spendMicros: 200_000_000 }, "ar").text,
    ).toContain("100%");
    // Unknown or missing language: English.
    expect(budgetAlertCopy(a, null)).toEqual(budgetAlertCopy(a, "ru"));
  });
});
