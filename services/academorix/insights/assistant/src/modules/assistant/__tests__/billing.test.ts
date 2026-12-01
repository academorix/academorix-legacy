import { describe, expect, it } from "vitest";

import { billingActions, billingFacts } from "../functions/context.function";

/*
 * Spec 058 E.42: the billing assistant's facts are an allow-list over the payer's own wallet
 * and invoices — first names only, no payer / lot / booking / session ids, amounts formatted
 * from integer minor units (the model never does the arithmetic).
 */

type Children = Parameters<typeof billingFacts>[0];
type Invoices = Parameters<typeof billingFacts>[1];

const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });

const children = [
  {
    athleteId: "ath_one",
    athleteName: "Tariq Nasser",
    thisCycle: { included: 8, used: 3, reserved: 1, available: 4, cycleEnd: "2026-10-31" },
    available: 9,
    reserved: 1,
    lots: [
      {
        id: "egr_secret",
        source: "pack",
        units: 10,
        available: 5,
        reserved: 0,
        consumed: 5,
        forfeited: 0,
        expired: 0,
        validFrom: "2026-09-01",
        expiresOn: "2026-11-30",
        cycleStart: null,
        cycleEnd: null,
        isExpired: false,
        expiringSoon: false,
      },
      {
        id: "egr_old",
        source: "pack",
        units: 4,
        available: 0,
        reserved: 0,
        consumed: 2,
        forfeited: 0,
        expired: 2,
        validFrom: "2026-01-01",
        expiresOn: "2026-03-01",
        cycleStart: null,
        cycleEnd: null,
        isExpired: true,
        expiringSoon: false,
      },
    ],
    reservations: [
      {
        bookingId: "sbk_secret",
        sessionId: "evt_secret",
        status: "reserved",
        source: "payg",
        units: 0,
        amount: aed(7_500),
        cancelDeadline: "2026-10-25T08:00:00.000Z",
      },
    ],
    history: [],
  },
] as unknown as Children;

const invoices = [
  {
    id: "inv_secret",
    number: "INV-0042",
    membershipId: null,
    athleteId: "ath_one",
    payerUserId: "usr_payer_secret",
    status: "open",
    issuedOn: "2026-10-01",
    dueOn: "2026-10-15",
    lines: [
      {
        description: "10-session pack — Tariq Nasser",
        quantity: 1,
        unit: aed(80_000),
        total: aed(80_000),
      },
    ],
    subtotal: aed(80_000),
    discount: aed(0),
    tax: aed(4_000),
    total: aed(84_000),
    amountDue: aed(84_000),
    paidOn: null,
    scopeId: "scp_secret",
    orderId: null,
    issuerEntityId: null,
    rateBps: 500,
  },
] as unknown as Invoices;

describe("billingFacts", () => {
  const ctx = billingFacts(children, invoices);
  const json = JSON.stringify(ctx.facts);

  it("names children by first name only, in lines too", () => {
    expect(json).toContain('"firstName":"Tariq"');
    expect(json).toContain('"child":"Tariq"');
    expect(json).toContain("10-session pack — Tariq");
    expect(json).not.toContain("Nasser");
  });

  it("never carries an id the model doesn't need", () => {
    for (const id of ["egr_", "sbk_", "evt_", "inv_secret", "usr_", "scp_"])
      expect(json).not.toContain(id);
  });

  it("formats money from minor units and keeps the tax rate", () => {
    const f = ctx.facts as {
      invoices: { total: string; amountDue: string; taxRatePercent: number }[];
      children: { reservations: { amount: string | null }[]; lots: unknown[] }[];
    };
    expect(f.invoices[0]!.total).toMatch(/840/);
    expect(f.invoices[0]!.taxRatePercent).toBe(5);
    expect(f.children[0]!.reservations[0]!.amount).toMatch(/75/);
  });

  it("leaves spent or expired lots out and counts the records", () => {
    const f = ctx.facts as { children: { lots: unknown[] }[] };
    expect(f.children[0]!.lots).toHaveLength(1);
    expect(ctx.records).toBe(2);
  });
});

describe("billingFacts with per-child AI consent (C9, review F7)", () => {
  const second = {
    ...children[0]!,
    athleteId: "ath_two",
    athleteName: "Omar Nasser",
  } as Children[number];
  const omarInvoice = {
    ...invoices[0]!,
    id: "inv_omar",
    number: "INV-0043",
    athleteId: "ath_two",
    lines: [
      {
        description: "U10 football monthly fee — OMAR",
        quantity: 1,
        unit: aed(45_000),
        total: aed(45_000),
      },
    ],
  } as Invoices[number];
  const family = {
    ...invoices[0]!,
    id: "inv_family",
    number: "INV-0044",
    athleteId: null,
  } as Invoices[number];

  it("drops a child's invoices whole when the child has no AI consent, and counts them", () => {
    const ctx = billingFacts(
      [children[0]!, second],
      [...invoices, omarInvoice, family],
      new Set(["ath_one"]),
    );
    const json = JSON.stringify(ctx.facts);
    const f = ctx.facts as { invoices: { number: string }[]; invoicesWithoutAiConsent?: number };
    expect(f.invoices.map((i) => i.number)).toEqual(["INV-0042", "INV-0044"]);
    expect(f.invoicesWithoutAiConsent).toBe(1);
    // Not masked and sent: nothing of the invoice is there (a differently spelt name either).
    expect(json).not.toContain("INV-0043");
    expect(json).not.toContain("monthly fee");
    expect(json).not.toContain("OMAR");
    expect(json).not.toContain("Omar");
    expect(json).not.toContain("450");
  });

  it("no consent for anyone: only family-level invoices and the counts", () => {
    const f = billingFacts([children[0]!, second], [...invoices, omarInvoice, family], new Set())
      .facts as {
      invoices: { number: string }[];
      invoicesWithoutAiConsent?: number;
      childrenWithoutAiConsent?: number;
    };
    expect(f.invoices.map((i) => i.number)).toEqual(["INV-0044"]);
    expect(f.invoicesWithoutAiConsent).toBe(2);
    expect(f.childrenWithoutAiConsent).toBe(2);
  });
});

describe("billingFacts name filter (review R3)", () => {
  const line = (description: string, minor = 10_000) => ({
    description,
    quantity: 1,
    unit: aed(minor),
    total: aed(minor),
  });
  const familyLevel = {
    ...invoices[0]!,
    id: "inv_family_r3",
    number: "INV-0050",
    athleteId: null,
    lines: [
      line("Kit order — LINA NASSER"),
      line("Family registration"),
      line("Sibling discount for lina"),
      line("Bus pass — Tariq"),
    ],
  } as Invoices[number];
  const tariqInvoice = {
    ...invoices[0]!,
    lines: [line("10-session pack — tariq nasser, shared with LINA")],
  } as Invoices[number];
  // Lina has no AI consent and no session balance: she is known only from the family.
  const family = [
    { athleteId: "ath_one", name: "Tariq Nasser" },
    { athleteId: "ath_lina", name: "Lina Nasser" },
  ];
  const ctx = billingFacts(children, [tariqInvoice, familyLevel], new Set(["ath_one"]), family);
  const f = ctx.facts as {
    invoices: {
      number: string;
      lines: { description: string }[];
      linesWithoutAiConsent?: number;
    }[];
  };

  it("drops a family-level line that names a child without consent, in any letter case", () => {
    const fam = f.invoices.find((i) => i.number === "INV-0050")!;
    expect(fam.lines.map((l) => l.description)).toEqual([
      "Family registration",
      "Bus pass — Tariq",
    ]);
    expect(fam.linesWithoutAiConsent).toBe(2);
    expect(JSON.stringify(ctx.facts)).not.toMatch(/lina/i);
  });

  it("matches names case-insensitively in a consented child's lines too", () => {
    const own = f.invoices.find((i) => i.number === "INV-0042")!;
    expect(own.lines[0]!.description).toBe("10-session pack — Tariq, shared with a child");
    expect(own.linesWithoutAiConsent).toBeUndefined();
  });

  it("keeps every line when every child of the family has consent", () => {
    const all = billingFacts(children, [familyLevel], new Set(["ath_one", "ath_lina"]), family)
      .facts as typeof f;
    expect(all.invoices[0]!.lines).toHaveLength(4);
    expect(all.invoices[0]!.linesWithoutAiConsent).toBeUndefined();
  });
});

describe("billingActions", () => {
  const inv = (id: string, status: string, due: number, dueOn: string) =>
    ({
      ...invoices[0]!,
      id,
      number: id.toUpperCase(),
      status,
      dueOn,
      amountDue: aed(due),
    }) as Invoices[number];

  it("offers to pay open invoices with something due, oldest first, at most three", () => {
    const actions = billingActions([
      inv("inv_c", "issued", 1_000, "2026-10-20"),
      inv("inv_paid", "paid", 0, "2026-09-01"),
      inv("inv_a", "overdue", 2_000, "2026-09-15"),
      inv("inv_void", "void", 5_000, "2026-09-01"),
      inv("inv_b", "partially_paid", 500, "2026-10-01"),
      inv("inv_d", "issued", 700, "2026-11-01"),
    ]);
    expect(actions.map((a) => a.invoiceId)).toEqual(["inv_a", "inv_b", "inv_c"]);
    expect(actions[0]).toEqual({
      kind: "pay_invoice",
      invoiceId: "inv_a",
      number: "INV_A",
      amountDue: aed(2_000),
    });
  });
});
