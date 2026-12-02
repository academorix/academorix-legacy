import { describe, expect, it } from "vitest";

import {
  AI_MESSAGE_CHANNELS,
  AI_USAGE_CHANNELS,
  CHANNEL_MESSAGE_KINDS,
  CHANNEL_PRICES,
  CHANNEL_PRICE_VERSION,
  channelCostsView,
  channelUsageLines,
  cleanRefId,
  isMessageKind,
  MAX_MESSAGES_PER_SEND,
  messageCostMicros,
  microsToMinor,
  outsideCallsView,
  outsideClientOf,
  PERSONAL_TOKEN_CLIENT,
  sentKindOf,
  usageChannelOf,
} from "../functions/channel-metering-rule";

describe("the channel a model call served (ACA-2751)", () => {
  it("is the app when the caller names none, and one of the words otherwise", () => {
    expect(usageChannelOf(undefined)).toBe("in_app");
    expect(usageChannelOf(null)).toBe("in_app");
    expect(usageChannelOf("")).toBe("in_app");
    for (const c of AI_USAGE_CHANNELS) expect(usageChannelOf(c)).toBe(c);
  });

  it("refuses any other word instead of guessing (the call is refused before anything is spent)", () => {
    for (const v of ["WhatsApp", "sms", "mcp", " whatsapp", 3, {}, ["email"]])
      expect(usageChannelOf(v)).toBeNull();
  });

  it("covers every chat app and the morning brief", () => {
    expect([...AI_USAGE_CHANNELS].sort()).toEqual(
      ["apple", "brief", "email", "in_app", "telegram", "whatsapp"].sort(),
    );
  });
});

describe("what a sent message costs", () => {
  it("prices every kind of every message channel, in whole micro-US$", () => {
    for (const channel of AI_MESSAGE_CHANNELS)
      for (const kind of CHANNEL_MESSAGE_KINDS[channel]) {
        const price = CHANNEL_PRICES[channel][kind];
        expect(Number.isInteger(price)).toBe(true);
        expect(price).toBeGreaterThanOrEqual(0);
      }
    expect(CHANNEL_PRICE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("charges WhatsApp's templates outside the window, never its session messages", () => {
    expect(messageCostMicros("whatsapp", "session", 3)).toBe(0);
    expect(messageCostMicros("whatsapp", "utility_template", 1)).toBe(15_700);
    expect(messageCostMicros("whatsapp", "utility_template", 2)).toBe(31_400);
  });

  it("prices email per message and Telegram and Apple at nothing", () => {
    expect(messageCostMicros("email", "message", 1)).toBe(100);
    expect(messageCostMicros("telegram", "message", 5)).toBe(0);
    expect(messageCostMicros("apple", "message", 5)).toBe(0);
  });

  it("counts whole messages, never a negative or a runaway number", () => {
    expect(messageCostMicros("email", "message", -4)).toBe(0);
    expect(messageCostMicros("email", "message", 2.9)).toBe(200);
    expect(messageCostMicros("email", "message", 10_000)).toBe(100 * MAX_MESSAGES_PER_SEND);
  });

  it("knows each channel's kinds only", () => {
    expect(isMessageKind("whatsapp", "utility_template")).toBe(true);
    expect(isMessageKind("email", "utility_template")).toBe(false);
    expect(isMessageKind("telegram", "session")).toBe(false);
    expect(isMessageKind("apple", 1)).toBe(false);
  });

  it("shows money as integer US cents, rounded half up from the exact micro-US$", () => {
    expect(microsToMinor(0)).toBe(0);
    expect(microsToMinor(-10)).toBe(0);
    expect(microsToMinor(4_999)).toBe(0);
    expect(microsToMinor(5_000)).toBe(1);
    expect(microsToMinor(15_700)).toBe(2);
    expect(microsToMinor(1_000_000)).toBe(100);
    for (const m of [1, 333, 15_700, 987_654])
      expect(Number.isInteger(microsToMinor(m))).toBe(true);
  });

  it("maps how a reply went out to the kind it is billed as; nothing sent records nothing", () => {
    expect(sentKindOf("whatsapp", "session")).toBe("session");
    expect(sentKindOf("whatsapp", "template")).toBe("utility_template");
    expect(sentKindOf("whatsapp", "none")).toBeNull();
    expect(sentKindOf("telegram", "session")).toBe("message");
    expect(sentKindOf("email", "template")).toBe("message");
    expect(sentKindOf("apple", "none")).toBeNull();
  });

  it("takes a printable id of at most 200 characters as one send's key", () => {
    expect(cleanRefId("wamid.HBgM123")).toBe("wamid.HBgM123");
    expect(cleanRefId("  run-1  ")).toBe("run-1");
    for (const v of ["", "a b", "x".repeat(201), null, 7, "line\nbreak"])
      expect(cleanRefId(v)).toBeNull();
  });
});

describe("outside assistants are counted, never charged", () => {
  it("keeps the app's id and public name; a call with no app counts under the personal token", () => {
    expect(outsideClientOf("https://claude.ai/oauth/client", "Claude")).toEqual({
      clientId: "https://claude.ai/oauth/client",
      clientName: "Claude",
    });
    expect(outsideClientOf(null, "Claude")).toEqual({
      clientId: PERSONAL_TOKEN_CLIENT,
      clientName: null,
    });
    expect(outsideClientOf("has space", null).clientId).toBe(PERSONAL_TOKEN_CLIENT);
    expect(outsideClientOf("cli_1", "  Chat\n  GPT  ").clientName).toBe("Chat GPT");
    expect(outsideClientOf("cli_1", "x".repeat(200)).clientName).toHaveLength(80);
  });

  it("adds up calls and refusals per app, most used first; members only in the academy view", () => {
    const rows = [
      { userId: "usr_a", clientId: "cli_claude", clientName: "Claude", calls: 4, refused: 1 },
      { userId: "usr_b", clientId: "cli_claude", clientName: "Claude", calls: 2, refused: 0 },
      { userId: "usr_a", clientId: "cli_gpt", clientName: null, calls: 9, refused: 3 },
    ];
    const academy = outsideCallsView(rows, { countMembers: true });
    expect(academy.calls).toBe(15);
    expect(academy.refused).toBe(4);
    expect(academy.byClient).toEqual([
      { clientId: "cli_gpt", clientName: null, calls: 9, refused: 3, members: 1 },
      { clientId: "cli_claude", clientName: "Claude", calls: 6, refused: 1, members: 2 },
    ]);
    const mine = outsideCallsView(rows.slice(0, 1), { countMembers: false });
    expect(mine.byClient[0]?.members).toBe(0);
    expect(JSON.stringify(academy)).not.toContain("usr_");
  });
});

describe("usage by channel", () => {
  const rows = [
    { channel: "in_app", userId: "usr_a", credits: 4, questions: 1 },
    { channel: "whatsapp", userId: "usr_b", credits: 2, questions: 1 },
    { channel: "brief", userId: "usr_a", credits: 1, questions: 1 },
    { channel: "whatsapp", userId: "usr_a", credits: 4, questions: 1 },
  ];

  it("folds credits and questions per channel, in channel order, with members for the academy", () => {
    expect(channelUsageLines(rows, { tokenPriced: true, countMembers: true })).toEqual([
      { channel: "in_app", questions: 1, credits: 4, members: 1 },
      { channel: "whatsapp", questions: 2, credits: 6, members: 2 },
      { channel: "brief", questions: 1, credits: 1, members: 1 },
    ]);
  });

  it("counts one credit per question while token pricing is off (the legacy unit)", () => {
    expect(channelUsageLines(rows, { tokenPriced: false, countMembers: false })).toEqual([
      { channel: "in_app", questions: 1, credits: 1, members: 0 },
      { channel: "whatsapp", questions: 2, credits: 2, members: 0 },
      { channel: "brief", questions: 1, credits: 1, members: 0 },
    ]);
  });

  it("never loses credits to an unknown channel word: they count as the app's", () => {
    const lines = channelUsageLines([{ channel: "pager", userId: "u", credits: 5, questions: 1 }], {
      tokenPriced: true,
      countMembers: false,
    });
    expect(lines).toEqual([{ channel: "in_app", questions: 1, credits: 5, members: 0 }]);
  });

  it("shows nothing when nothing was used", () => {
    expect(channelUsageLines([], { tokenPriced: true, countMembers: true })).toEqual([]);
  });
});

describe("message costs per academy", () => {
  it("adds up messages and money per channel and kind, total rounded once", () => {
    const view = channelCostsView([
      { channel: "whatsapp", kind: "utility_template", messages: 1, costMicros: 15_700 },
      { channel: "whatsapp", kind: "utility_template", messages: 1, costMicros: 15_700 },
      { channel: "whatsapp", kind: "session", messages: 7, costMicros: 0 },
      { channel: "email", kind: "message", messages: 30, costMicros: 3_000 },
      { channel: "email", kind: "message", messages: 30, costMicros: 3_000 },
    ]);
    expect(view.currency).toBe("USD");
    expect(view.lines).toEqual([
      { channel: "whatsapp", kind: "session", messages: 7, amountMinor: 0 },
      { channel: "whatsapp", kind: "utility_template", messages: 2, amountMinor: 3 },
      { channel: "email", kind: "message", messages: 60, amountMinor: 1 },
    ]);
    // 31,400 + 6,000 = 37,400 micro-US$ → 4 cents (each line rounds on its own; the total once).
    expect(view.totalMinor).toBe(4);
  });

  it("drops rows whose channel or kind is not a known word", () => {
    const view = channelCostsView([
      { channel: "sms", kind: "message", messages: 1, costMicros: 50_000 },
      { channel: "email", kind: "utility_template", messages: 1, costMicros: 50_000 },
    ]);
    expect(view).toEqual({ currency: "USD", totalMinor: 0, lines: [] });
  });
});
