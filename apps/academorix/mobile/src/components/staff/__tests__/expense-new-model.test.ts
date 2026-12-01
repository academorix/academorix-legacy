import { describe, expect, it } from "vitest";

import { attemptFor } from "#components/shop/checkout-attempt";
import {
  amountToMinor,
  bpsLabel,
  canSubmitExpense,
  expenseBody,
  expenseProblems,
  expenseRequest,
  localDay,
  normaliseAmountText,
  receiptRef,
  receiptToDiscard,
  vatPreview,
  type ExpenseFields,
} from "../expense-new-model";

const policy = { receiptRequiredOverMinor: 10_000 };
const ready: ExpenseFields = {
  branchId: "scp_1",
  categoryId: "exc_1",
  amountText: "52.50",
  currency: "AED",
  vatRateBps: 500,
  incurredOn: "2026-11-16",
  description: "Match balls",
  hasReceipt: false,
};

describe("amountToMinor", () => {
  it("turns typed text into integer minor units without floats", () => {
    expect(amountToMinor("52.50", "AED")).toBe(5250);
    expect(amountToMinor("52,5", "AED")).toBe(5250);
    expect(amountToMinor("0.07", "AED")).toBe(7);
    expect(amountToMinor("1000", "AED")).toBe(100_000);
    expect(amountToMinor("19.99", "AED")).toBe(1999);
  });

  it("refuses empty, zero, junk and too many decimals", () => {
    expect(amountToMinor("", "AED")).toBeNull();
    expect(amountToMinor("0", "AED")).toBeNull();
    expect(amountToMinor("0.00", "AED")).toBeNull();
    expect(amountToMinor("12.345", "AED")).toBeNull();
    expect(amountToMinor("abc", "AED")).toBeNull();
    expect(amountToMinor("-5", "AED")).toBeNull();
  });

  it("refuses a number beyond the safe integer range", () => {
    expect(amountToMinor("99999999999999999999", "AED")).toBeNull();
  });

  it("reads Arabic-Indic digits and separators", () => {
    expect(normaliseAmountText("٥٢٫٥٠")).toBe("52.50");
    expect(amountToMinor("٥٢٫٥٠", "AED")).toBe(5250);
  });
});

describe("bpsLabel", () => {
  it("writes basis points as a percentage with whole-number steps", () => {
    expect(bpsLabel(0)).toBe("0");
    expect(bpsLabel(500)).toBe("5");
    expect(bpsLabel(1500)).toBe("15");
    expect(bpsLabel(750)).toBe("7.5");
    expect(bpsLabel(525)).toBe("5.25");
  });
});

describe("localDay", () => {
  it("is the local calendar day with zero padding", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(localDay(new Date(2026, 10, 17, 0, 1))).toBe("2026-11-17");
  });
});

describe("expenseProblems", () => {
  const today = "2026-11-17";

  it("is empty for a ready claim under the receipt limit", () => {
    expect(expenseProblems(ready, today, policy)).toEqual([]);
  });

  it("lists what is missing in reading order", () => {
    const p = expenseProblems(
      {
        ...ready,
        branchId: null,
        categoryId: null,
        amountText: "",
        vatRateBps: null,
        description: " a ",
      },
      today,
      policy,
    );
    expect(p).toEqual(["branch", "category", "amount", "vat", "description"]);
  });

  it("refuses a date in the future, accepts today", () => {
    expect(expenseProblems({ ...ready, incurredOn: "2026-11-18" }, today, policy)).toEqual([
      "dateFuture",
    ]);
    expect(expenseProblems({ ...ready, incurredOn: "2026-11-17" }, today, policy)).toEqual([]);
    expect(expenseProblems({ ...ready, incurredOn: "" }, today, policy)).toEqual(["date"]);
  });

  it("needs a receipt only above the academy's limit", () => {
    expect(expenseProblems({ ...ready, amountText: "100.00" }, today, policy)).toEqual([]);
    expect(expenseProblems({ ...ready, amountText: "100.01" }, today, policy)).toEqual(["receipt"]);
    expect(
      expenseProblems({ ...ready, amountText: "100.01", hasReceipt: true }, today, policy),
    ).toEqual([]);
  });

  it("a zero VAT rate is a chosen rate, not a missing one", () => {
    expect(expenseProblems({ ...ready, vatRateBps: 0 }, today, policy)).toEqual([]);
  });
});

describe("canSubmitExpense", () => {
  it("needs no problem, a connection and nothing pending", () => {
    expect(canSubmitExpense({ problems: [], online: true, pending: false })).toBe(true);
    expect(canSubmitExpense({ problems: ["amount"], online: true, pending: false })).toBe(false);
    expect(canSubmitExpense({ problems: [], online: false, pending: false })).toBe(false);
    expect(canSubmitExpense({ problems: [], online: true, pending: true })).toBe(false);
  });
});

describe("vatPreview", () => {
  it("splits a VAT-inclusive total with the shared integer rule", () => {
    const v = vatPreview(10_500, 500);
    expect(v).toEqual({ netMinor: 10_000, vatMinor: 500 });
    expect(v!.netMinor + v!.vatMinor).toBe(10_500);
  });

  it("is all net at a zero rate and null while a part is missing", () => {
    expect(vatPreview(5250, 0)).toEqual({ netMinor: 5250, vatMinor: 0 });
    expect(vatPreview(null, 500)).toBeNull();
    expect(vatPreview(5250, null)).toBeNull();
  });
});

describe("the request and its idempotency key", () => {
  const input = {
    branchId: "scp_1",
    categoryId: "exc_1",
    staffId: "stf_1",
    description: "  Match balls ",
    incurredOn: "2026-11-16",
    totalMinor: 5250,
    vatRateBps: 500,
    receipt: null,
  };

  it("pays the member themself and trims the description", () => {
    const r = expenseRequest(input);
    expect(r.payee).toEqual({ kind: "staff", staffId: "stf_1" });
    expect(r.description).toBe("Match balls");
    expect(r.totalMinor).toBe(5250);
  });

  it("maps an uploaded file to the finance FileRef", () => {
    expect(
      receiptRef({ id: "fil_1", name: "receipt.jpg", mime: "image/jpeg", sizeBytes: 9 }),
    ).toEqual({ fileId: "fil_1", name: "receipt.jpg", contentType: "image/jpeg", sizeBytes: 9 });
  });

  it("keeps the key for the same body after no answer, renews it for a changed body", () => {
    const body = expenseBody(expenseRequest(input));
    const first = attemptFor({ key: "", body: null, reusable: false }, body, () => "k1");
    const unanswered = { ...first, reusable: true };
    expect(attemptFor(unanswered, body, () => "k2").key).toBe("k1");
    const changed = expenseBody(expenseRequest({ ...input, totalMinor: 5251 }));
    expect(attemptFor(unanswered, changed, () => "k2").key).toBe("k2");
    // After a final answer the next press is a new request even with the same body.
    expect(attemptFor({ ...first, reusable: false }, body, () => "k3").key).toBe("k3");
  });

  it("a receipt or none is a different body, but a new upload of the same claim is not", () => {
    const withReceipt = (fileId: string) =>
      expenseBody(
        expenseRequest({
          ...input,
          receipt: { fileId, name: "r.jpg", contentType: "image/jpeg", sizeBytes: 1 },
        }),
      );
    expect(expenseBody(expenseRequest(input))).not.toBe(withReceipt("fil_1"));
    // A claim sent again after a lost answer with the receipt uploaded afresh is still one claim.
    expect(withReceipt("fil_1")).toBe(withReceipt("fil_2"));
  });
});

describe("receiptToDiscard (F43)", () => {
  it("an abandoned claim's local receipt is deleted", () => {
    expect(receiptToDiscard("file:///cache/pending/receipt.jpg", false)).toBe(
      "file:///cache/pending/receipt.jpg",
    );
  });

  it("a sent claim has nothing left to delete (it was removed when sent)", () => {
    expect(receiptToDiscard("file:///cache/pending/receipt.jpg", true)).toBeNull();
  });

  it("no photo, or a stored reference, is not a local file", () => {
    expect(receiptToDiscard(null, false)).toBeNull();
    expect(receiptToDiscard("fil_123", false)).toBeNull();
  });
});
