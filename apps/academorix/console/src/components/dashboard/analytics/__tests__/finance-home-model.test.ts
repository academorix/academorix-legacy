import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextPayout, nextPayoutsByCurrency, worstOverdue } from "../finance-home-model";

const p = (
  id: string,
  status: string,
  arrivalDate: string,
  createdAt = "2026-11-01T00:00:00Z",
) => ({
  id,
  status,
  arrivalDate,
  createdAt,
  amount: { amountMinor: 1000, currency: "AED" },
});

describe("nextPayoutsByCurrency", () => {
  it("is the earliest arrival in each currency, never across them", () => {
    const usd = { ...p("u", "pending", "2026-11-25"), amount: { amountMinor: 5, currency: "USD" } };
    const list = [p("a", "pending", "2026-11-20"), usd, p("b", "pending", "2026-11-18")];
    assert.deepEqual(
      nextPayoutsByCurrency(list).map((x) => x.id),
      ["b", "u"],
    );
  });
});

describe("nextPayout", () => {
  it("is the one on its way that arrives first", () => {
    const list = [
      p("a", "paid", "2026-11-10"),
      p("b", "in_transit", "2026-11-20"),
      p("c", "pending", "2026-11-18"),
    ];
    assert.equal(nextPayout(list)?.id, "c");
  });
  it("breaks a tie on the earlier creation", () => {
    const list = [
      p("a", "pending", "2026-11-18", "2026-11-05T00:00:00Z"),
      p("b", "pending", "2026-11-18", "2026-11-02T00:00:00Z"),
    ];
    assert.equal(nextPayout(list)?.id, "b");
  });
  it("is null when nothing is on its way (paid, failed and cancelled do not count)", () => {
    assert.equal(nextPayout([p("a", "paid", "2026-11-10"), p("b", "failed", "2026-11-12")]), null);
    assert.equal(nextPayout([]), null);
  });
});

describe("worstOverdue", () => {
  const l = (invoiceId: string, daysOverdue: number, amountDueMinor: number) => ({
    invoiceId,
    daysOverdue,
    amountDueMinor,
  });
  it("orders by days overdue, then amount, and takes the limit", () => {
    const out = worstOverdue(
      [l("a", 10, 500), l("b", 40, 100), l("c", 40, 900), l("d", 5, 9999)],
      3,
    );
    assert.deepEqual(
      out.map((x) => x.invoiceId),
      ["c", "b", "a"],
    );
  });
  it("leaves out what is not overdue or owes nothing", () => {
    assert.deepEqual(worstOverdue([l("a", 0, 500), l("b", 3, 0)], 5), []);
  });
});
