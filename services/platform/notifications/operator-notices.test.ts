import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import {
  budgetNoticeCopy,
  cleanBudgetParams,
  eraseOperatorNotices,
  renderOperatorNotice,
  usdFromMicros,
} from "./operator-notices";

/*
 * The operator in-app inbox (ACA-2271): platform notices that belong to no academy. One notice per
 * (operator, dedupe key); each operator reads and marks only their own; numbers only; worded in the
 * reader's language on read (en, ar, ru).
 */

const alert = (threshold: number, month = "2026-11") => ({
  month,
  threshold,
  spendMicros: threshold === 100 ? 200_000_000 : 160_500_000,
  capMicros: 200_000_000,
});

describe("operator notices: deliver, read, mark", () => {
  it("records one notice per operator and key; a repeat adds nothing", async () => {
    const a = newPublicId("user");
    const b = newPublicId("user");
    const key = `ai-budget:2026-11:80:${newPublicId("user")}`;
    const first = await notifications.deliverOperatorNotices({
      kind: "ai_budget_alert",
      userIds: [a, b, a],
      dedupeKey: key,
      params: alert(80),
    });
    expect(first.created).toBe(2);
    const again = await notifications.deliverOperatorNotices({
      kind: "ai_budget_alert",
      userIds: [a, b],
      dedupeKey: key,
      params: alert(80),
    });
    expect(again.created).toBe(0);
    const list = await notifications.listOperatorNotices({ userId: a, locale: "en" });
    expect(list.unread).toBe(1);
    expect(list.notices).toHaveLength(1);
    expect(list.notices[0]).toMatchObject({
      kind: "ai_budget_alert",
      title: "80% of this month's platform AI budget used",
      href: "/ai-spend",
      readAt: null,
    });
    expect(list.notices[0]!.id).toMatch(/^ntf_/);
    expect(list.notices[0]!.body).toContain("US$160.50 of US$200.00 (80%)");
  });

  it("an operator sees and marks only their own notices", async () => {
    const mine = newPublicId("user");
    const theirs = newPublicId("user");
    const key = `ai-budget:2026-10:100:${mine}`;
    await notifications.deliverOperatorNotices({
      kind: "ai_budget_alert",
      userIds: [mine],
      dedupeKey: key,
      params: alert(100, "2026-10"),
    });
    await notifications.deliverOperatorNotices({
      kind: "ai_budget_alert",
      userIds: [theirs],
      dedupeKey: key,
      params: alert(100, "2026-10"),
    });
    const other = await notifications.listOperatorNotices({ userId: theirs });
    const id = other.notices[0]!.id;
    // Marking another operator's notice id changes nothing.
    expect((await notifications.markOperatorNotices({ userId: mine, ids: [id] })).marked).toBe(0);
    expect((await notifications.listOperatorNotices({ userId: theirs })).unread).toBe(1);
    expect((await notifications.markOperatorNotices({ userId: theirs, ids: [id] })).marked).toBe(1);
    // Idempotent: marking again changes nothing.
    expect((await notifications.markOperatorNotices({ userId: theirs, ids: [id] })).marked).toBe(0);
    expect((await notifications.listOperatorNotices({ userId: mine })).unread).toBe(1);
    expect((await notifications.markOperatorNotices({ userId: mine, all: true })).marked).toBe(1);
    const read = await notifications.listOperatorNotices({ userId: mine, locale: "ar" });
    expect(read.unread).toBe(0);
    expect(read.notices[0]!.readAt).not.toBeNull();
    expect(read.notices[0]!.title).toBe("نفدت ميزانية الذكاء الاصطناعي للمنصة لهذا الشهر");
  });

  it("refuses anything but numbers and codes, an unknown kind or a bad id", async () => {
    const u = newPublicId("user");
    await expect(
      notifications.deliverOperatorNotices({
        kind: "ai_budget_alert",
        userIds: [u],
        dedupeKey: "k",
        params: { ...alert(80), month: "Academy Falcons" },
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      notifications.deliverOperatorNotices({
        kind: "ai_budget_alert",
        userIds: [u],
        dedupeKey: "k",
        params: alert(90),
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      notifications.deliverOperatorNotices({
        kind: "ai_budget_alert",
        userIds: ["not-a-user"],
        dedupeKey: "k",
        params: alert(80),
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      notifications.deliverOperatorNotices({
        kind: "ai_budget_alert",
        userIds: [u],
        dedupeKey: " ",
        params: alert(80),
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(notifications.listOperatorNotices({ userId: "nope" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("an account erasure deletes the operator's notices", async () => {
    const u = newPublicId("user");
    await notifications.deliverOperatorNotices({
      kind: "ai_budget_alert",
      userIds: [u],
      dedupeKey: `erase:${u}`,
      params: alert(80),
    });
    expect(await eraseOperatorNotices(u)).toBe(1);
    expect((await notifications.listOperatorNotices({ userId: u })).notices).toEqual([]);
    expect(await eraseOperatorNotices(u)).toBe(0);
  });
});

describe("operator notice words (pure)", () => {
  it("numbers only, in en, ar and ru; anything else is English", () => {
    const p = cleanBudgetParams(alert(80))!;
    expect(usdFromMicros(1_234_567_890_000)).toBe("1,234,567.89");
    expect(budgetNoticeCopy(p, "en")).toEqual({
      title: "80% of this month's platform AI budget used",
      body: "Platform AI spend for 2026-11: US$160.50 of US$200.00 (80%). New AI questions stop at 100% until the 1st (UTC), or until the limit is raised in Flags.",
    });
    expect(budgetNoticeCopy(p, "ar").body).toContain("160.50 دولار أمريكي");
    expect(budgetNoticeCopy(p, "ru").title).toBe(
      "Использовано 80% месячного бюджета платформы на ИИ",
    );
    expect(budgetNoticeCopy(p, "fr")).toEqual(budgetNoticeCopy(p, "en"));
    expect(budgetNoticeCopy(p, "ar-AE")).toEqual(budgetNoticeCopy(p, "ar"));
  });

  it("checks the params and drops a stored notice that no longer reads", () => {
    expect(cleanBudgetParams({ ...alert(80), spendMicros: 1.5 })).toBeNull();
    expect(cleanBudgetParams({ ...alert(80), capMicros: -1 })).toBeNull();
    expect(cleanBudgetParams({ ...alert(80), month: "2026-13" })).toBeNull();
    expect(cleanBudgetParams(null)).toBeNull();
    const row = {
      id: "0194f3c2-0000-7000-8000-000000000001",
      created_at: new Date("2026-11-20T10:00:00Z"),
      read_at: null,
    };
    expect(renderOperatorNotice({ ...row, kind: "other", params: alert(80) }, "en")).toBeNull();
    expect(
      renderOperatorNotice({ ...row, kind: "ai_budget_alert", params: { month: "x" } }, "en"),
    ).toBeNull();
    expect(
      renderOperatorNotice(
        { ...row, kind: "ai_budget_alert", params: JSON.stringify(alert(100)) },
        "ru",
      ),
    ).toMatchObject({ title: "Месячный бюджет платформы на ИИ исчерпан", readAt: null });
  });
});
