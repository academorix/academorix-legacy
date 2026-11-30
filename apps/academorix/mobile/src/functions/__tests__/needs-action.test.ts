import type { ExpenseView } from "@academorix/api";
import type { Approval } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  approvalItem,
  decisionStep,
  expenseItem,
  needsAction,
  previewText,
  slaState,
} from "../needs-action.function";

const approval = (over: Partial<Approval> = {}): Approval => ({
  id: "refund:rfd_1",
  kind: "refund",
  sourceId: "rfd_1",
  title: "Refund",
  summary: "Term fee",
  requestedByName: "Front desk",
  requestedAt: "2026-10-20T08:00:00.000Z",
  amount: { amountMinor: 25_000, currency: "AED" },
  athlete: null,
  href: "/front-desk/approvals",
  overdue: false,
  priority: "normal",
  can: { decide: true, blocker: null },
  noteRequiredToReject: true,
  ...over,
});

const expense = (over: Partial<ExpenseView> = {}): ExpenseView =>
  ({
    id: "exp_1",
    category: { id: "cat_1", name: "Equipment", code: "EQP" },
    payee: { kind: "vendor", vendorId: "ven_1", name: "Sports Co" },
    description: "Cones",
    total: { amountMinor: 600_000, currency: "AED" },
    status: "submitted",
    submittedByName: "Coach",
    submittedAt: "2026-10-19T08:00:00.000Z",
    overThreshold: true,
    can: { decide: true, pay: false, blocker: null },
    ...over,
  }) as ExpenseView;

describe("needsAction", () => {
  it("merges approvals and submitted expenses, oldest first", () => {
    const rows = needsAction(
      [
        approval(),
        approval({ id: "leave:lv_1", kind: "leave", requestedAt: "2026-10-18T08:00:00.000Z" }),
      ],
      [expense(), expense({ id: "exp_2", status: "approved" })],
    );
    expect(rows.map((r) => r.id)).toEqual(["leave:lv_1", "exp_1", "refund:rfd_1"]);
  });

  it("takes the SLA from the approval kind and none for expenses", () => {
    const [a] = needsAction([approval()], []);
    expect(a!.dueAt).toBe("2026-10-22T08:00:00.000Z"); // refund: 48 h
    expect(needsAction([], [expense()])[0]!.dueAt).toBeNull();
  });

  it("asks to confirm only an expense over the academy threshold (OD-12)", () => {
    const rows = needsAction(
      [approval()],
      [expense(), expense({ id: "exp_3", overThreshold: false })],
    );
    expect(rows.find((r) => r.id === "exp_1")!.confirmAmount).toBe(true);
    expect(rows.find((r) => r.id === "exp_3")!.confirmAmount).toBe(false);
    expect(rows.find((r) => r.type === "approval")!.confirmAmount).toBe(false);
  });

  it("keeps the server's blocker", () => {
    const [e] = needsAction(
      [],
      [expense({ can: { decide: false, pay: false, blocker: "Over your limit" } })],
    );
    expect(e!.decide).toBe(false);
    expect(e!.blocker).toBe("Over your limit");
  });
});

describe("slaState", () => {
  const item = { requestedAt: "2026-10-20T00:00:00.000Z", dueAt: "2026-10-22T00:00:00.000Z" };
  it("is on time, due soon in the last quarter, then overdue", () => {
    expect(slaState(item, new Date("2026-10-21T00:00:00.000Z"))).toBe("on_time");
    expect(slaState(item, new Date("2026-10-21T13:00:00.000Z"))).toBe("due_soon");
    expect(slaState(item, new Date("2026-10-22T00:00:01.000Z"))).toBe("overdue");
    expect(slaState({ ...item, dueAt: null }, new Date())).toBeNull();
  });
});

describe("decisionStep", () => {
  const ok = { decide: true, confirmAmount: false };
  it("blocks when the server says no", () => {
    expect(decisionStep({ ...ok, decide: false }, true, "")).toBe("blocked");
    expect(decisionStep({ ...ok, decide: false }, false, "why")).toBe("blocked");
  });
  it("needs a reason to reject", () => {
    expect(decisionStep(ok, false, "  ")).toBe("reason_required");
    expect(decisionStep(ok, false, "Duplicate")).toBe("send");
  });
  it("confirms the amount over the threshold before approving", () => {
    expect(decisionStep({ ...ok, confirmAmount: true }, true, "")).toBe("confirm_amount");
    expect(decisionStep(ok, true, "")).toBe("send");
  });
});

describe("previewText (F44): the Today and Inbox previews carry no child, document type or free text", () => {
  const item = (kind: Approval["kind"], title: string, summary: string) =>
    approvalItem(approval({ kind, title, summary }));

  it("play up, transfer, document, discount and leave show the kind only", () => {
    for (const [kind, title, summary] of [
      ["playing_up", "Play up · Sara Ali", "→ U14 · fast learner"],
      ["transfer", "Transfer · Sara Ali", "U12 → U14 · from 2026-11-20"],
      ["document", "Verify passport · Sara Ali", "Passport · expires 2027-01-01 · added by Mum"],
      ["discount", "Discount AED 50 · Ali family", "sibling"],
      ["leave", "Leave · Omar", "2026-11-20 → 2026-11-22 · surgery"],
    ] as const) {
      const p = previewText(item(kind, title, summary), "Kind word");
      expect(p).toEqual({ title: "Kind word", subtitle: "" });
      expect(JSON.stringify(p)).not.toMatch(/Sara|Ali|passport|Passport|surgery|Omar/);
    }
  });

  it("a coach clash keeps its time title but never its summary (a free-text reason)", () => {
    const p = previewText(
      item("schedule_conflict", "Coach clash · 18:00–19:00", "Hall · sick child"),
      "Clash",
    );
    expect(p).toEqual({ title: "Coach clash · 18:00–19:00", subtitle: "Clash" });
  });

  it("a refund and an extra session carry no person, so they keep their text", () => {
    expect(previewText(item("refund", "Refund AED 250 · ord_1", "To the card"), "Refund")).toEqual({
      title: "Refund AED 250 · ord_1",
      subtitle: "To the card",
    });
    expect(
      previewText(
        item("extra_session", "Extra session · attended 2026-11-10", "Approve to invoice"),
        "Extra",
      ).title,
    ).toBe("Extra session · attended 2026-11-10");
  });

  it("an expense shows its category, never the payee and the description", () => {
    const e = expenseItem({
      id: "exp_1",
      category: { id: "c", name: "Equipment", code: "EQP" },
      payee: { kind: "vendor", vendorId: "v", name: "Sports Co" },
      description: "Boots for Sara",
      submittedByName: "Coach",
      submittedAt: "2026-10-21T08:00:00.000Z",
      total: { amountMinor: 1000, currency: "AED" },
      overThreshold: false,
      can: { decide: true, blocker: null },
      status: "submitted",
    } as unknown as ExpenseView);
    expect(previewText(e, "Expense")).toEqual({ title: "Equipment", subtitle: "Expense" });
  });

  it("falls back to the kind word when a safe title is empty", () => {
    expect(previewText(item("refund", "", ""), "Refund")).toEqual({
      title: "Refund",
      subtitle: "Refund",
    });
  });
});
