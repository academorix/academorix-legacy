import { describe, expect, it } from "vitest";

import {
  cardDataWithin,
  isMcpCard,
  isRecordId,
  MCP_CARD_KINDS,
  MCP_CARD_MAX_LINES,
  MCP_CARD_MAX_ROWS,
  MCP_CARD_RESULT_META,
  MCP_CARD_TOOLS,
  MCP_CARD_URI,
  mcpApprovalCard,
  mcpCardFor,
  mcpCardKindFor,
  mcpCardKindOfUri,
  mcpCardOfMeta,
  mcpCardValues,
  mcpReadCard,
  recordIdsIn,
  withoutRecordIds,
  type McpCard,
  type McpCardSource,
} from "../ai-mcp-cards";

/*
 * ACA-2727 done-when: the cards carry no record id beyond handles and no data the tool itself
 * doesn't return. Every fixture below is shaped like the tool's real model facts (agent/tools,
 * mcp/billing-tools.ts).
 */

const result = (
  structuredContent: unknown,
  text = JSON.stringify(structuredContent),
): McpCardSource => ({
  content: [{ type: "text", text }],
  structuredContent,
});

const TRENDS = {
  asOf: "2026-11-29",
  attendance: { ratePercentLast30Days: 87, changeInPoints: -3, athletesWithFallingAttendance: 4 },
  collections: {
    collectedThisMonth: "AED 12,400.00",
    invoicedThisMonth: "AED 15,000.00",
    collectedPercent: 83,
  },
  arrears: { total: "AED 2,600.00", olderThan60Days: "AED 900.00", payers: 3 },
  capacity: { occupancyPercent: 71, rosterFillPercent: 64, fullSquads: 2 },
};

const OVERDUE = {
  count: 2,
  totalDue: "AED 1,050.00",
  byAge: { upTo30Days: 1, from31To60Days: 1, over60Days: 0 },
  invoicesOfAthletesWithoutAiConsent: 1,
  invoices: [
    {
      handle: "h_AbCdEfGhIjKlMnOp",
      number: "INV-0042",
      payer: "Huda",
      athlete: "Maya",
      team: "U10 Falcons",
      amountDue: "AED 700.00",
      daysOverdue: 40,
      remindedOn: "2026-11-20",
    },
    {
      handle: "h_QrStUvWxYzAbCdEf",
      number: "INV-0050",
      payer: null,
      athlete: null,
      team: null,
      amountDue: "AED 350.00",
      daysOverdue: 12,
      remindedOn: null,
    },
  ],
};

const OCCUPANCY = {
  from: "2026-10-30T00:00:00.000Z",
  to: "2026-11-29T00:00:00.000Z",
  totals: { usedMinutes: 900, availableMinutes: 1800, percentUsed: 50, hireCount: 3 },
  spaces: [
    { space: "Pitch 1", usedMinutes: 600, availableMinutes: 900, percentUsed: 67, hireCount: 2 },
    { space: "Hall", usedMinutes: 300, availableMinutes: 900, percentUsed: 33, hireCount: 1 },
  ],
};

const SCHEDULE = {
  today: [
    {
      title: "U10 training",
      kind: "training",
      status: "scheduled",
      team: "U10 Falcons",
      startsAt: "2026-11-29T15:00:00.000Z",
      venue: "Pitch 1",
      opponent: null,
      rsvp: { going: 9, notGoing: 1, unknown: 2 },
      handle: "h_1234567890abcdef",
    },
  ],
  nextSevenDays: [
    {
      title: "Match vs Eagles",
      kind: "match",
      status: "scheduled",
      team: "U12 Hawks",
      startsAt: "2026-12-01T16:00:00.000Z",
      venue: "evt_9fK2mQ7xLp",
      opponent: "Eagles",
      rsvp: { going: 11, notGoing: 0, unknown: 1 },
      handle: "h_fedcba0987654321",
    },
  ],
};

describe("which tools show a card", () => {
  it("every write shows the approval preview; read tools only when they opted in", () => {
    expect(mcpCardKindFor("book_session", "write")).toBe("approval");
    expect(mcpCardKindFor("send_payment_reminder", "write")).toBe("approval");
    expect(mcpCardKindFor("academy_trends", "read")).toBe("kpis");
    expect(mcpCardKindFor("venue_occupancy", "read")).toBe("chart");
    expect(mcpCardKindFor("overdue_invoices", "read")).toBe("table");
    expect(mcpCardKindFor("session_details", "read")).toBeNull();
    expect(mcpCardKindFor("toString", "read")).toBeNull();
  });

  it("each card has one ui:// resource, and only those URIs name a card", () => {
    for (const k of MCP_CARD_KINDS) {
      expect(MCP_CARD_URI[k]).toBe(`ui://academorix/${k}`);
      expect(mcpCardKindOfUri(MCP_CARD_URI[k])).toBe(k);
    }
    expect(mcpCardKindOfUri("ui://academorix/other")).toBeNull();
    expect(mcpCardKindOfUri("https://academorix.com/kpis")).toBeNull();
    expect(mcpCardKindOfUri(42)).toBeNull();
  });

  it("an opted-in read tool never maps to the approval preview", () => {
    for (const k of Object.values(MCP_CARD_TOOLS)) expect(k).not.toBe("approval");
  });
});

describe("record ids", () => {
  it("knows an Academorix id from a handle or a word with an underscore", () => {
    expect(isRecordId("ath_01HZX3")).toBe(true);
    expect(isRecordId("evt_9fK2mQ7xLp")).toBe(true);
    expect(isRecordId("h_AbCdEfGhIjKlMnOp")).toBe(false);
    expect(isRecordId("possible_duplicate")).toBe(false);
    expect(isRecordId("differs_from_plan_price")).toBe(false);
    expect(isRecordId("INV-0042")).toBe(false);
  });

  it("cuts ids out of text and finds every one left anywhere", () => {
    expect(withoutRecordIds("Booked (sbk_7Hq2LmZ).")).toBe("Booked (…).");
    expect(withoutRecordIds("Remind Huda about INV-0042")).toBe("Remind Huda about INV-0042");
    expect(recordIdsIn({ a: ["x ath_1", { b: "h_AbCdEfGhIjKlMnOp" }] })).toEqual(["ath_1"]);
  });
});

describe("read cards", () => {
  it("academy_trends → KPIs from the returned figures, with the change in points", () => {
    const card = mcpReadCard("academy_trends", TRENDS);
    expect(card).toEqual({
      kind: "kpis",
      title: "academy_trends",
      asOf: "2026-11-29",
      figures: [
        { label: "attendanceRate", value: 87, format: "percent", changePoints: -3 },
        { label: "fallingAttendance", value: 4, format: "number" },
        { label: "collectedThisMonth", value: "AED 12,400.00", format: "text" },
        { label: "collectedPercent", value: 83, format: "percent" },
        { label: "arrears", value: "AED 2,600.00", format: "text" },
        { label: "occupancy", value: 71, format: "percent" },
        { label: "fullSquads", value: 2, format: "number" },
      ],
    });
  });

  it("academy_trends without money (a role that can't see it) leaves the money figures out", () => {
    const noMoney = { asOf: TRENDS.asOf, attendance: TRENDS.attendance, capacity: TRENDS.capacity };
    const card = mcpReadCard("academy_trends", noMoney);
    expect(card?.kind).toBe("kpis");
    expect(card ? mcpCardValues(card) : []).not.toContain("AED 2,600.00");
    expect(card ? mcpCardValues(card) : []).toContain(87);
  });

  it("overdue_invoices → a table of the listed fields, the summary and the held-back count", () => {
    const card = mcpReadCard("overdue_invoices", OVERDUE);
    expect(card?.kind).toBe("table");
    if (card?.kind !== "table") return;
    expect(card.columns.map((c) => c.key)).toEqual([
      "number",
      "payer",
      "athlete",
      "team",
      "amountDue",
      "daysOverdue",
      "remindedOn",
    ]);
    expect(card.rows[0]?.cells).toEqual({
      number: "INV-0042",
      payer: "Huda",
      athlete: "Maya",
      team: "U10 Falcons",
      amountDue: "AED 700.00",
      daysOverdue: 40,
      remindedOn: "2026-11-20",
    });
    expect(card.rows[1]?.cells.payer).toBeNull();
    expect(card.summary.map((f) => f.value)).toEqual([2, "AED 1,050.00"]);
    expect(card.withheld).toBe(1);
    expect(card.more).toBe(0);
  });

  it("never shows a handle: the card names no record", () => {
    const reads: [string, unknown][] = [
      ["overdue_invoices", OVERDUE],
      ["my_schedule", SCHEDULE],
    ];
    for (const [tool, s] of reads) {
      const card = mcpReadCard(tool, s);
      expect(JSON.stringify(card)).not.toMatch(/h_[A-Za-z0-9_-]{16}/);
    }
  });

  it("my_schedule: a value that is a record id is no value", () => {
    const card = mcpReadCard("my_schedule", SCHEDULE);
    expect(card?.kind).toBe("table");
    if (card?.kind !== "table") return;
    expect(card.rows).toHaveLength(2);
    expect(card.rows[1]?.cells.venue).toBeNull();
    expect(recordIdsIn(card)).toEqual([]);
  });

  it("venue_occupancy → a bar per space in percent, with the totals", () => {
    const card = mcpReadCard("venue_occupancy", OCCUPANCY);
    expect(card).toEqual({
      kind: "chart",
      title: "venue_occupancy",
      series: "percentUsed",
      format: "percent",
      points: [
        { label: "Pitch 1", value: 67 },
        { label: "Hall", value: 33 },
      ],
      summary: [
        { label: "percentUsedTotal", value: 50, format: "percent" },
        { label: "hires", value: 3, format: "number" },
      ],
    });
  });

  it("unusual_invoices: only the known reasons, as reason keys", () => {
    const card = mcpReadCard("unusual_invoices", {
      count: 1,
      invoices: [
        {
          handle: "h_AbCdEfGhIjKlMnOp",
          number: "INV-7",
          payer: "Omar",
          issuedOn: "2026-11-02",
          status: "open",
          subtotal: "AED 400.00",
          total: "AED 420.00",
          planPrice: "AED 350.00",
          reasons: ["differs_from_plan_price", "made_up"],
        },
      ],
    });
    expect(card?.kind === "table" ? card.rows[0]?.cells.reasons : null).toBe(
      "differs_from_plan_price",
    );
  });

  it("child_balances and explain_charges read the billing tools' own shapes", () => {
    const balances = mcpReadCard("child_balances", {
      children: [{ firstName: "Maya", sessionsAvailable: 6, sessionsReserved: 2, lots: [] }],
    });
    expect(balances?.kind === "table" ? balances.rows[0]?.cells : null).toEqual({
      firstName: "Maya",
      sessionsAvailable: 6,
      sessionsReserved: 2,
    });
    const charges = mcpReadCard("explain_charges", {
      invoices: [
        {
          number: "INV-0042",
          child: "Maya",
          status: "open",
          issuedOn: "2026-11-01",
          dueOn: "2026-11-15",
          total: "AED 700.00",
          amountDue: "AED 700.00",
          lines: [],
        },
      ],
      invoicesWithoutAiConsent: 2,
    });
    expect(charges?.kind === "table" ? charges.withheld : null).toBe(2);
  });

  it("caps a table at the page size and counts the rest", () => {
    const invoices = Array.from({ length: MCP_CARD_MAX_ROWS + 5 }, (_, i) => ({
      number: `INV-${i}`,
      amountDue: "AED 1.00",
      daysOverdue: i,
    }));
    const card = mcpReadCard("overdue_invoices", { count: invoices.length, invoices });
    expect(card?.kind === "table" ? [card.rows.length, card.more] : null).toEqual([
      MCP_CARD_MAX_ROWS,
      5,
    ]);
  });

  it("anything that isn't the tool's shape draws nothing it can't read", () => {
    expect(mcpReadCard("academy_trends", "not an object")).toBeNull();
    expect(mcpReadCard("academy_trends", {})).toBeNull();
    expect(mcpReadCard("session_details", { title: "x" })).toBeNull();
    const t = mcpReadCard("overdue_invoices", { invoices: [1, "x", { daysOverdue: "12" }] });
    expect(t?.kind === "table" ? t.rows.map((r) => r.cells.daysOverdue) : null).toEqual([null]);
  });
});

describe("the approval preview", () => {
  const waiting = (text: string): McpCardSource => ({
    content: [{ type: "text", text }],
    structuredContent: {
      preview: { title: "Send 2 reminders" },
      confirmationToken: "cfm_secret",
      needsConfirmation: true,
      approveIn: "academorix",
    },
  });

  it("shows the server's preview lines and never the token or the approval sentence", () => {
    const card = mcpApprovalCard(
      waiting(
        'Send 2 payment reminders\nINV-0042 · Huda\nINV-0050\n\nApprove it in Academorix. confirmationToken "abc" works once, for 15 minutes.',
      ),
    );
    expect(card).toEqual({
      kind: "approval",
      state: "waiting",
      title: "Send 2 payment reminders",
      lines: ["INV-0042 · Huda", "INV-0050"],
    });
    expect(JSON.stringify(card)).not.toContain("abc");
    expect(JSON.stringify(card)).not.toContain("cfm_secret");
  });

  it("a record id in the preview text is cut", () => {
    const card = mcpApprovalCard(
      waiting("Cancel booking sbk_7Hq2LmZ?\n\nApprove it in Academorix."),
    );
    expect(card?.kind === "approval" ? card.title : null).toBe("Cancel booking …?");
  });

  it("once it ran, the card says done and carries nothing of the result", () => {
    const card = mcpApprovalCard(
      result({ id: "sbk_7Hq2LmZ", status: "booked", cancelledAt: null }, "Booked (sbk_7Hq2LmZ)."),
    );
    expect(card).toEqual({ kind: "approval", state: "done", title: null, lines: [] });
  });

  it("caps the lines", () => {
    const text = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const card = mcpApprovalCard(waiting(text));
    expect(card?.kind === "approval" ? card.lines.length : 0).toBe(MCP_CARD_MAX_LINES);
  });

  it("an error result has no card", () => {
    expect(mcpApprovalCard({ content: [{ type: "text", text: "No" }], isError: true })).toBeNull();
    expect(mcpCardFor("academy_trends", "read", { ...result(TRENDS), isError: true })).toBeNull();
  });
});

describe("the guarantee: no data the tool didn't return", () => {
  const cases: [string, "read" | "write", McpCardSource][] = [
    ["academy_trends", "read", result(TRENDS)],
    ["overdue_invoices", "read", result(OVERDUE)],
    ["venue_occupancy", "read", result(OCCUPANCY)],
    ["my_schedule", "read", result(SCHEDULE)],
    [
      "send_payment_reminder",
      "write",
      {
        content: [
          { type: "text", text: "Send 1 reminder\nINV-0042 · Huda\n\nApprove it in Academorix." },
        ],
        structuredContent: { needsConfirmation: true, confirmationToken: "t" },
      },
    ],
  ];

  it.each(cases)("%s: every value is in the result, and no id", (tool, kind, r) => {
    const card = mcpCardFor(tool, kind, r);
    expect(card).not.toBeNull();
    if (!card) return;
    expect(cardDataWithin(card, r)).toBe(true);
    expect(recordIdsIn(card)).toEqual([]);
    expect(isMcpCard(card)).toBe(true);
  });

  it("catches a card that adds a value", () => {
    const card: McpCard = {
      kind: "kpis",
      title: "academy_trends",
      asOf: null,
      figures: [{ label: "arrears", value: "AED 99,999.00", format: "text" }],
    };
    expect(cardDataWithin(card, result(TRENDS))).toBe(false);
    const n: McpCard = {
      ...card,
      figures: [{ label: "fullSquads", value: 31337, format: "number" }],
    };
    expect(cardDataWithin(n, result(TRENDS))).toBe(false);
  });
});

describe("the view reads the card back strictly", () => {
  it("round-trips every card through _meta", () => {
    const card = mcpReadCard("overdue_invoices", OVERDUE);
    expect(mcpCardOfMeta({ [MCP_CARD_RESULT_META]: card })).toEqual(card);
  });

  it("refuses anything else", () => {
    expect(mcpCardOfMeta(undefined)).toBeNull();
    expect(
      mcpCardOfMeta({ [MCP_CARD_RESULT_META]: { kind: "html", html: "<script>" } }),
    ).toBeNull();
    expect(
      mcpCardOfMeta({
        [MCP_CARD_RESULT_META]: {
          kind: "kpis",
          title: "academy_trends",
          asOf: null,
          figures: [{ label: "x" }],
        },
      }),
    ).toBeNull();
    expect(isMcpCard({ kind: "approval", state: "approved", title: null, lines: [] })).toBe(false);
  });
});
