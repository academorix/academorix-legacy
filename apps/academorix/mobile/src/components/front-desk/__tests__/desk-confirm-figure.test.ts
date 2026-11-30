/**
 * The desk payment's Confirm button never names the invoice's amount due for cash: the till rounds
 * cash (the server's rule), so the figure that will be taken is only known after the payment is
 * recorded, and the receipt shows that one (`deskTaken`). A card payment is exact and keeps its figure.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../..", import.meta.url));
const screen = readFileSync(
  join(root, "src", "src", "app", "staff", "(desk)", "payment.tsx"),
  "utf8",
);

describe("desk payment Confirm", () => {
  it("names no figure for cash and says the till rounds", () => {
    expect(screen).toContain('method === "cash"');
    expect(screen).toContain('t("mobile.desk.payment.confirmCash")');
    expect(screen).toContain('t("mobile.desk.payment.cashRounding")');
  });

  it("the button label is the one computed confirm label, not a hand-built amountDue label", () => {
    expect(screen).toContain("accessibilityLabel={confirmLabel}");
    expect(screen).not.toMatch(
      /accessibilityLabel=\{t\("mobile\.desk\.payment\.confirm", \{ amount: formatMoney\(due\) \}\)\}/,
    );
  });

  it("the receipt still reads the server's settled figure only", () => {
    expect(screen).toContain("buildDeskReceipt(recorded");
  });
});
