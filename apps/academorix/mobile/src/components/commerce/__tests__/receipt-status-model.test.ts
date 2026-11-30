import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { CONFIRM_POLL_MAX, CONFIRM_POLL_MS, receiptStatus } from "../receipt-status-model";

describe("receiptStatus", () => {
  it("a wallet-only payment is paid as soon as the request returns", () => {
    expect(receiptStatus(0, null)).toBe("paid");
    expect(receiptStatus(0, 12_000)).toBe("paid");
  });

  it("a card part is confirming until the refreshed invoice reads nothing due", () => {
    expect(receiptStatus(5_000, null)).toBe("confirming");
    expect(receiptStatus(5_000, 5_000)).toBe("confirming");
    expect(receiptStatus(5_000, 1)).toBe("confirming");
  });

  it("a card part is paid once the invoice reads nothing due", () => {
    expect(receiptStatus(5_000, 0)).toBe("paid");
  });

  it("a card part whose polls ran out with an amount still due is unconfirmed, never confirming for ever", () => {
    expect(receiptStatus(5_000, 5_000, true)).toBe("unconfirmed");
    expect(receiptStatus(5_000, null, true)).toBe("unconfirmed");
  });

  it("exhausted polls never override a settled invoice or a wallet-only payment", () => {
    expect(receiptStatus(5_000, 0, true)).toBe("paid");
    expect(receiptStatus(0, 9_000, true)).toBe("paid");
  });

  it("there is no part payment: the screen pays the whole amount due (wallet + card)", () => {
    const src = readFileSync(
      join(
        fileURLToPath(new URL(".", import.meta.url)),
        "..",
        "..",
        "..",
        "src",
        "app",
        "pay-split.tsx",
      ),
      "utf8",
    );
    expect(src).toContain("const onCard = due - fromWallet;");
  });

  it("keeps refreshing every 5 s for at most two minutes", () => {
    expect(CONFIRM_POLL_MS).toBe(5_000);
    expect(CONFIRM_POLL_MS * CONFIRM_POLL_MAX).toBe(120_000);
  });
});

describe("pay-split receipt wiring", () => {
  const src = readFileSync(
    join(
      fileURLToPath(new URL(".", import.meta.url)),
      "..",
      "..",
      "..",
      "src",
      "app",
      "pay-split.tsx",
    ),
    "utf8",
  );

  it("takes the receipt status from the model and the refreshed invoice, not from the answer alone", () => {
    expect(src).toContain("receiptStatus(");
    expect(src).toContain("quote.data?.amountDue.amountMinor");
    expect(src).toContain("setPollsExhausted(true)");
    expect(src).toContain('status === "unconfirmed"');
    expect(src).toContain("void refresh().then(() => setPollsExhausted(true))");
    expect(src).toContain("mobile.pay.receipt.notConfirmed");
  });

  it("the success toast and the receipt title say Paid only when the status is paid", () => {
    expect(src).toContain("mobile.pay.receipt.confirming");
    expect(src).toMatch(/status === "paid"/);
  });

  it("refreshes the money reads while the receipt is confirming", () => {
    expect(src).toContain("CONFIRM_POLL_MS");
    expect(src).toContain("CONFIRM_POLL_MAX");
  });
});
