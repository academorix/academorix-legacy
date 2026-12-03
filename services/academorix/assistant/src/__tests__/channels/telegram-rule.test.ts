import { CHANNEL_COPY, TELEGRAM_LIMITS, type TelegramMessage } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  isControlId,
  type ControlOutcome,
} from "../../modules/ai_consent/functions/approvals/control-rule";
import {
  issueControls,
  peekControl,
  redeemControl,
  type ApprovalDeps,
  type NewSetRow,
  type StoredSetRow,
} from "../../modules/ai_consent/functions/approvals/redeem";
import { APPROVAL_WORDS } from "../../modules/ai_consent/functions/approvals/words";
import type { ChatInFrame } from "../../modules/chat/functions/chat-dispatch.function";
import {
  approvalSourceAccepted,
  type AcceptedApprovalSource,
} from "../../modules/ai_consent/functions/security/approval-source";
import {
  acceptInbound,
  APPROVAL_SOURCE_REFUSED_CODE,
  CHANNEL_UNSUPPORTED_CODE,
  type InboundMessage,
  type ReplyPart,
} from "../../modules/ai_consent/functions/channels/adapter";
import {
  APPROVAL_NOT_OPEN_CODE,
  runChannelMessage,
  type ChannelPorts,
  type ControlPorts,
  type LinkedCaller,
  type TurnSession,
} from "../../modules/ai_consent/functions/channels/brain";
import { STEP_UP_REQUIRED_CODE } from "../../modules/ai_consent/functions/channels/link-rule";
import {
  fakeTelegramBot,
  handleTelegramWebhook,
  privateChatOf,
  readTelegramUpdate,
  TELEGRAM_MAX_BODY,
  telegramAdapter,
  telegramMessages,
  telegramMissingFrom,
  typedText,
  type TelegramUpdate,
  type TelegramWebhookDeps,
} from "../../modules/ai_consent/functions/channels/telegram-rule";

/*
 * ACA-2737 — the Telegram adapter, its webhook rules and its approval keys, with a fake bot (no
 * Telegram call) and the real brain (channels/brain.ts), the real approval controls
 * (approvals/redeem.ts over an in-memory store that keeps the academy boundary, as RLS does) and the
 * real channel kit. The set: the secret-token header (missing, wrong, unset), private chats only,
 * replay (a resent update, a stale message), typed text never approves (even an id typed out), a
 * key press redeemed once as the linked person, Approve held for a step-up with the set unused,
 * Change and Cancel decline, a key that isn't a control is dropped, the model's words checked
 * before they travel, and the bot token and the confirmation token never in a message.
 */

const NOW = Date.parse("2026-11-30T10:00:00Z");
const SECRET = "test-telegram-webhook-secret-value";
const ME = 424_242;
const SENDER = String(ME);

// --- updates ---------------------------------------------------------------------------------------

let uid = 1000;
const message = (
  text: string,
  over: Partial<NonNullable<TelegramUpdate["message"]>> = {},
): TelegramUpdate => ({
  update_id: ++uid,
  message: {
    message_id: uid,
    date: Math.floor(NOW / 1000),
    chat: { id: ME, type: "private" },
    from: { id: ME, language_code: "en" },
    text,
    forwarded: false,
    ...over,
  },
});

const keyPress = (data: string, from = ME): TelegramUpdate => ({
  update_id: ++uid,
  callback: {
    id: `cb-${uid}`,
    from: { id: from, language_code: "en" },
    chat: { id: from, type: "private" },
    data,
  },
});

// --- the approval controls over an in-memory store ---------------------------------------------

interface Person {
  tenant: string;
  user: string;
}
const PERSON: Person = { tenant: "ten_a", user: "usr_a" };

function controlsWorld() {
  let seq = 0;
  const sets = new Map<string, StoredSetRow & { tenant: string }>();
  const pending = new Map<string, { token: string; toolCallId: string }>();
  const confirmations = new Map<
    string,
    { channel: string; pressedBy: AcceptedApprovalSource | null }
  >();
  const k = (c: Person, x: string) => `${c.tenant}/${c.user}/${x}`;
  const deps: ApprovalDeps<Person> = {
    now: () => NOW,
    personOf: (c) => ({ tenantId: c.tenant, userId: c.user }),
    insertSet: async (c, row: NewSetRow) => {
      const id = `set_${++seq}`;
      sets.set(id, {
        id,
        tenant: c.tenant,
        tenantId: c.tenant,
        userId: c.user,
        channel: row.channel,
        senderHash: row.senderHash,
        approveHash: row.approveHash,
        changeHash: row.changeHash,
        cancelHash: row.cancelHash,
        expiresAt: row.expiresAt,
        usedAt: null,
        turnId: row.turnId,
        toolCallId: row.toolCallId,
        tool: row.tool,
        confirmationHash: row.confirmationHash,
        locale: row.locale,
        preview: row.preview,
      });
      return id;
    },
    findSet: async (c, h) =>
      [...sets.values()].find(
        (s) =>
          s.tenant === c.tenant &&
          (s.approveHash === h || s.changeHash === h || s.cancelHash === h),
      ) ?? null,
    takeSet: async (c, id, _o: ControlOutcome, at) => {
      const s = sets.get(id);
      if (!s || s.tenant !== c.tenant || s.usedAt !== null || s.expiresAt <= at) return false;
      s.usedAt = at;
      s.preview = null;
      return true;
    },
    pendingApproval: async (c, turnId) => pending.get(k(c, turnId)) ?? null,
    press: async (c, token, source, channel) => {
      const conf = confirmations.get(k(c, token));
      if (!conf || conf.channel !== channel || conf.pressedBy || !approvalSourceAccepted(source))
        return false;
      conf.pressedBy = source;
      return true;
    },
    drop: async (c, token) => {
      confirmations.delete(k(c, token));
    },
    audit: async () => undefined,
    publish: async () => undefined,
    linkKey: () => null,
    heldReasons: () => [],
  };
  const pause = (turnId: string, token: string) => {
    pending.set(k(PERSON, turnId), { token, toolCallId: "call_0" });
    confirmations.set(k(PERSON, token), { channel: "telegram", pressedBy: null });
  };
  return { deps, sets, pending, confirmations, pause, k };
}

// --- the linked person (the brain's side, with a scripted agent) ------------------------------

const TOKEN = "tok-confirmation-1";

function linkedWorld(opts: { controls?: boolean } = {}) {
  const w = controlsWorld();
  const log = {
    started: [] as ChatInFrame[],
    resumed: [] as { f: ChatInFrame; writer: boolean }[],
    stepUps: [] as string[],
    redeemed: 0,
    issued: 0,
  };
  const state = { needStepUp: false };
  let turn = 0;
  const session =
    (writer: boolean) =>
    (emit: (part: ReplyPart) => Promise<void>): TurnSession => ({
      async startTurn(f) {
        log.started.push(f);
        const turnId = `turn-${++turn}`;
        w.pause(turnId, TOKEN);
        await emit({
          t: "approval",
          turnId,
          token: TOKEN,
          tool: "book_session",
          preview: {
            title: "Book U12 training",
            lines: ["Saturday 10:00", "Maya"],
            amount: { amountMinor: 5000, currency: "AED" },
          },
          expiresAt: new Date(NOW + 10 * 60_000).toISOString(),
        });
      },
      async resume(f) {
        log.resumed.push({ f, writer });
        await emit({ t: "delta", text: f.t === "approve" ? "Booked." : "Nothing changed." });
        await emit({ t: "done" });
      },
      async cancel() {},
    });
  const controls: ControlPorts = {
    issue: async (req, senderId, locale) => {
      log.issued++;
      const p = w.pending.get(w.k(PERSON, req.turnId));
      if (!p || p.token !== req.token)
        return { kind: "in_app", text: APPROVAL_WORDS.en.inApp, reason: "expired" };
      return issueControls(w.deps, PERSON, {
        channel: "telegram",
        senderId,
        turnId: req.turnId,
        toolCallId: p.toolCallId,
        tool: req.tool,
        confirmationToken: p.token,
        confirmationExpiresAt: Date.parse(req.expiresAt),
        preview: req.preview,
        locale,
      });
    },
    peek: (id, senderId) =>
      peekControl(w.deps, PERSON, {
        channel: "telegram",
        kind: "button",
        presentedId: id,
        senderId,
      }),
    redeem: (id, senderId, locale) => {
      log.redeemed++;
      return redeemControl(w.deps, PERSON, {
        channel: "telegram",
        kind: "button",
        presentedId: id,
        senderId,
        locale,
      });
    },
  };
  const caller: LinkedCaller = {
    session: session(false),
    agentOn: async () => true,
    gate: async () => ({ allowed: true }),
    press: async () => false,
    stepUp: async (purpose) => {
      log.stepUps.push(purpose);
      return purpose === "write" && state.needStepUp ? "Sign in again to approve." : null;
    },
    forWrite: async () => ({ ...caller, session: session(true) }),
    ...(opts.controls === false ? {} : { controls }),
  };
  const ports: ChannelPorts = {
    control: async () => null,
    resolve: async (_channel, senderId) => (senderId === SENDER ? caller : null),
    unlinked: async () => ({
      text: "Open https://academorix.com/link#r=AbCdEf0123456789012345678901234567890123456 to link this chat.",
      outcome: "unlinked",
    }),
  };
  const run = (u: TelegramUpdate) => runChannelMessage(telegramAdapter, u, ports);
  return { w, log, state, run, ports };
}

/** The keys under the last message, as Telegram returns them in a callback query. */
function keysOf(messages: TelegramMessage[]): { approve: string; change: string; cancel: string } {
  const kb = messages.at(-1)?.reply_markup?.inline_keyboard ?? [];
  return {
    approve: kb[0]?.[0]?.callback_data ?? "",
    change: kb[1]?.[0]?.callback_data ?? "",
    cancel: kb[1]?.[1]?.callback_data ?? "",
  };
}

const textOf = (messages: TelegramMessage[]) => messages.map((m) => m.text).join("\n");

// --- reading an update ------------------------------------------------------------------------

describe("readTelegramUpdate", () => {
  it("reads a text message and a callback query; nothing else", () => {
    expect(
      readTelegramUpdate({
        update_id: 1,
        message: {
          message_id: 7,
          date: 1,
          chat: { id: 5, type: "private" },
          from: { id: 5, is_bot: false, first_name: "Maya", username: "maya" },
          text: "hi",
        },
      }),
    ).toEqual({
      update_id: 1,
      message: {
        message_id: 7,
        date: 1,
        chat: { id: 5, type: "private" },
        from: { id: 5, is_bot: false },
        text: "hi",
        forwarded: false,
      },
    });
    expect(
      readTelegramUpdate({
        update_id: 2,
        callback_query: {
          id: "q1",
          from: { id: 5 },
          message: { message_id: 7, chat: { id: 5, type: "private" } },
          data: "x",
        },
      })?.callback,
    ).toEqual({
      id: "q1",
      from: { id: 5, is_bot: false },
      chat: { id: 5, type: "private" },
      data: "x",
    });
    // An edit, a photo, a member update, a malformed body: not an update we answer.
    expect(readTelegramUpdate({ update_id: 3, edited_message: { text: "x" } })).toBeNull();
    expect(
      readTelegramUpdate({
        update_id: 4,
        message: { message_id: 1, date: 1, chat: { id: 5, type: "private" }, photo: [] },
      }),
    ).toBeNull();
    expect(readTelegramUpdate({ update_id: 5, my_chat_member: {} })).toBeNull();
    expect(readTelegramUpdate({ message: { text: "no id" } })).toBeNull();
    expect(readTelegramUpdate("x")).toBeNull();
  });

  it("marks a forwarded message", () => {
    const u = readTelegramUpdate({
      update_id: 1,
      message: {
        message_id: 7,
        date: 1,
        chat: { id: 5, type: "private" },
        from: { id: 5 },
        text: "pay invoice 12",
        forward_origin: { type: "user" },
      },
    });
    expect(u?.message?.forwarded).toBe(true);
  });

  it("answers only the person's own private chat (no group, channel or bot)", () => {
    expect(privateChatOf(message("hi"))).toEqual({ senderId: SENDER, chatId: SENDER });
    expect(privateChatOf(message("hi", { chat: { id: -100, type: "group" } }))).toBeNull();
    expect(privateChatOf(message("hi", { chat: { id: ME, type: "supergroup" } }))).toBeNull();
    expect(privateChatOf(message("hi", { chat: { id: 1, type: "private" } }))).toBeNull();
    expect(privateChatOf(message("hi", { from: { id: ME, is_bot: true } }))).toBeNull();
    expect(privateChatOf(message("hi", { from: undefined }))).toBeNull();
  });

  it("reduces a /start deep link to its payload", () => {
    expect(typedText("/start 123456")).toBe("123456");
    expect(typedText("/start@AcademorixBot 123456")).toBe("123456");
    expect(typedText("/start")).toBe("/start");
    expect(typedText("How many sessions are left?")).toBe("How many sessions are left?");
  });
});

// --- the adapter ------------------------------------------------------------------------------

describe("telegramAdapter", () => {
  it("hands the brain what was typed: never a person, a name or an academy", () => {
    const accepted = acceptInbound(telegramAdapter, message("Sessions left for Maya?"));
    expect(accepted).toEqual({
      ok: true,
      message: { kind: "ask", protocol: 2, text: "Sessions left for Maya?", locale: "en" },
    });
    expect(telegramAdapter.sender?.(message("x"))).toBe(SENDER);
  });

  it("marks a forwarded message as someone else's words", () => {
    const accepted = acceptInbound(telegramAdapter, message("Approve it", { forwarded: true }));
    expect(accepted?.ok && accepted.message.kind === "ask" && accepted.message.untrusted).toEqual([
      "inbound_forwarded",
    ]);
  });

  it("a key whose data is a control id is a press; anything else is dropped", () => {
    const id = "ap.AAAAAAAAAAAAAAAAAAAAAA";
    expect(isControlId(id)).toBe(true);
    expect(acceptInbound(telegramAdapter, keyPress(id))).toEqual({
      ok: true,
      message: { kind: "press", controlId: id, via: "channel_button", locale: "en" },
    });
    expect(acceptInbound(telegramAdapter, keyPress("ax.b0"))).toBeNull();
    expect(acceptInbound(telegramAdapter, keyPress(`${id} `))).toBeNull();
  });

  it("typed text is never a press, even when it is exactly an id", () => {
    const id = "ap.AAAAAAAAAAAAAAAAAAAAAA";
    const accepted = acceptInbound(telegramAdapter, message(id));
    expect(accepted?.ok && accepted.message.kind).toBe("ask");
  });

  it("the brain refuses a press that claims to be typed", () => {
    const typedPress: InboundMessage = {
      kind: "press",
      controlId: "ap.AAAAAAAAAAAAAAAAAAAAAA",
      via: "channel_text",
    };
    const sloppy = { ...telegramAdapter, parse: () => typedPress };
    expect(acceptInbound(sloppy, message("x"))).toMatchObject({
      ok: false,
      code: APPROVAL_SOURCE_REFUSED_CODE,
    });
  });
});

// --- approvals through the brain -------------------------------------------------------------

describe("approval keys (ACA-2724 controls through the brain)", () => {
  it("draws the approval as an inline keyboard of single-use ids, never the confirmation token", async () => {
    const { run, log } = linkedWorld();
    const r = await run(message("Book Maya on Saturday"));
    expect(r.outcome).toBe("paused");
    const sent = telegramMessages(r, "en");
    const keys = keysOf(sent);
    expect([keys.approve, keys.change, keys.cancel].every(isControlId)).toBe(true);
    expect(new Set([keys.approve, keys.change, keys.cancel]).size).toBe(3);
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
    expect(textOf(sent)).toContain("Book U12 training");
    expect(log.issued).toBe(1);
  });

  it("Approve: a step-up first, then redeemed once, then the write session resumes", async () => {
    const { run, log } = linkedWorld();
    const keys = keysOf(telegramMessages(await run(message("Book Maya")), "en"));
    const r = await run(keyPress(keys.approve));
    expect(log.stepUps).toContain("write");
    expect(log.resumed).toEqual([
      { f: { t: "approve", turnId: "turn-1", token: TOKEN }, writer: true },
    ]);
    expect(textOf(telegramMessages(r, "en"))).toContain(APPROVAL_WORDS.en.approved);
    expect(r.outcome).toBe("answered");

    // The same key again (a resent callback, a replay): the fixed line, nothing resumes.
    const again = await run(keyPress(keys.approve));
    expect(again.outcome).toBe("refused");
    expect(textOf(telegramMessages(again, "en"))).toContain(APPROVAL_WORDS.en.expired);
    expect(log.resumed).toHaveLength(1);
  });

  it("Approve without a recent step-up asks for one and leaves the set unused", async () => {
    const { run, log, state } = linkedWorld();
    const keys = keysOf(telegramMessages(await run(message("Book Maya")), "en"));
    state.needStepUp = true;
    const held = await run(keyPress(keys.approve));
    expect(held.outcome).toBe("step_up");
    expect(log.redeemed).toBe(0);
    expect(log.resumed).toHaveLength(0);
    expect(held.out.some((p) => p.kind === "line" && p.text === "Sign in again to approve.")).toBe(
      true,
    );
    // After the step-up the same key still works, once.
    state.needStepUp = false;
    expect((await run(keyPress(keys.approve))).outcome).toBe("answered");
    expect(log.resumed[0]?.f.t).toBe("approve");
  });

  it.each(["change", "cancel"] as const)(
    "%s declines in the read session, no step-up asked",
    async (control) => {
      const { run, log, state } = linkedWorld();
      const keys = keysOf(telegramMessages(await run(message("Book Maya")), "en"));
      state.needStepUp = true;
      const r = await run(keyPress(keys[control]));
      expect(r.outcome).toBe("answered");
      expect(log.stepUps).not.toContain("write");
      expect(log.resumed).toEqual([
        { f: { t: "deny", turnId: "turn-1", token: TOKEN }, writer: false },
      ]);
      const words =
        control === "change" ? APPROVAL_WORDS.en.change_ask : APPROVAL_WORDS.en.cancelled;
      expect(textOf(telegramMessages(r, "en"))).toContain(words);
      // The set is used: Approve under the same preview opens nothing now.
      expect((await run(keyPress(keys.approve))).outcome).toBe("refused");
    },
  );

  it("typing the Approve key's id approves nothing (it is a new question)", async () => {
    const { run, log } = linkedWorld();
    const keys = keysOf(telegramMessages(await run(message("Book Maya")), "en"));
    await run(message(keys.approve));
    expect(log.redeemed).toBe(0);
    expect(log.resumed).toHaveLength(0);
    expect(log.started).toHaveLength(2);
  });

  it("an unknown or made-up id gets the fixed line and resumes nothing", async () => {
    const { run, log } = linkedWorld();
    await run(message("Book Maya"));
    const r = await run(keyPress("ap.BBBBBBBBBBBBBBBBBBBBBB"));
    expect(r.outcome).toBe("refused");
    expect(r.out).toContainEqual({ kind: "line", text: APPROVAL_WORDS.en.expired });
    expect(log.resumed).toHaveLength(0);
  });

  it("a press from another Telegram user reaches no one's set (the linking reply only)", async () => {
    const { run, log } = linkedWorld();
    const keys = keysOf(telegramMessages(await run(message("Book Maya")), "en"));
    const r = await run(keyPress(keys.approve, ME + 1));
    expect(r.outcome).toBe("unlinked");
    expect(log.redeemed).toBe(0);
  });

  it("without the person's control ports: approve in the app, and a press is refused", async () => {
    const { run, log } = linkedWorld({ controls: false });
    const first = telegramMessages(await run(message("Book Maya")), "en");
    expect(first.every((m) => m.reply_markup === undefined)).toBe(true);
    expect(textOf(first)).toContain(APPROVAL_WORDS.en.inApp);
    const r = await run(keyPress("ap.AAAAAAAAAAAAAAAAAAAAAA"));
    expect(r.outcome).toBe("refused");
    expect(r.out).toContainEqual({ kind: "line", text: expect.any(String) });
    expect(log.resumed).toHaveLength(0);
    expect(CHANNEL_UNSUPPORTED_CODE).toBe("assistant_channel_unsupported");
  });

  it("names the refusal code a press is answered with", () => {
    expect(APPROVAL_NOT_OPEN_CODE).toBe("assistant_approval_not_open");
    expect(STEP_UP_REQUIRED_CODE).toBe("assistant_channel_step_up_required");
  });
});

// --- the messages -----------------------------------------------------------------------------

describe("telegramMessages", () => {
  it("holds back an answer whose model words carry a contact detail", () => {
    const sent = telegramMessages(
      {
        outcome: "answered",
        out: [{ kind: "text", text: "Call the coach on +971 50 123 4567 tomorrow." }],
      },
      "en",
    );
    expect(textOf(sent)).toContain(CHANNEL_COPY.en.held);
    expect(textOf(sent)).not.toContain("4567");
  });

  it("sends the linking reply as it is (the server's own line)", () => {
    const line =
      "Open https://academorix.com/link#r=AbCdEf0123456789012345678901234567890123456 to link this chat.";
    expect(
      telegramMessages({ outcome: "unlinked", out: [{ kind: "text", text: line }] }, "en"),
    ).toEqual([{ text: line }]);
  });

  it("leaves the answer's own reply keys off and stays inside the Bot API's limits", () => {
    const sent = telegramMessages(
      {
        outcome: "answered",
        out: [
          { kind: "text", text: "word ".repeat(2000) },
          {
            kind: "blocks",
            blocks: [{ kind: "action", action: { kind: "pay_invoice", number: "INV-1" } }],
          },
        ],
      },
      "en",
    );
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((m) => m.text.length <= TELEGRAM_LIMITS.text)).toBe(true);
    expect(sent.every((m) => m.reply_markup === undefined)).toBe(true);
  });
});

// --- the webhook ------------------------------------------------------------------------------

function webhook(over: Partial<TelegramWebhookDeps> = {}) {
  const bot = fakeTelegramBot();
  const seen = new Set<string>();
  const linked = linkedWorld();
  let runs = 0;
  const deps: TelegramWebhookDeps = {
    secret: () => SECRET,
    bot: () => bot,
    firstSighting: async (id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    },
    now: () => NOW,
    run: (u) => {
      runs++;
      return linked.run(u);
    },
    ...over,
  };
  const post = (u: unknown, header: string | null = SECRET) =>
    handleTelegramWebhook(deps, { secretHeader: header, body: JSON.stringify(u) });
  const wire = (u: TelegramUpdate) =>
    u.message
      ? {
          update_id: u.update_id,
          message: { ...u.message, from: u.message.from, forwarded: undefined },
        }
      : {
          update_id: u.update_id,
          callback_query: {
            id: u.callback?.id,
            from: u.callback?.from,
            message: { message_id: 1, chat: u.callback?.chat },
            data: u.callback?.data,
          },
        };
  return { bot, deps, post, wire, linked, runs: () => runs };
}

describe("handleTelegramWebhook", () => {
  it("refuses a missing or wrong secret token, and every request while none is set", async () => {
    const h = webhook();
    const u = h.wire(message("hi"));
    expect(await h.post(u, null)).toMatchObject({ status: 401, outcome: "unauthorized" });
    expect(await h.post(u, `${SECRET}x`)).toMatchObject({ status: 401 });
    expect(await h.post(u, "")).toMatchObject({ status: 401 });
    const unset = webhook({ secret: () => null });
    expect(await unset.post(u, "")).toMatchObject({ status: 401 });
    expect(await unset.post(u, SECRET)).toMatchObject({ status: 401 });
    expect(h.runs()).toBe(0);
    expect(h.bot.sent).toHaveLength(0);
  });

  it("answers the linked person in their own chat, once per update", async () => {
    const h = webhook();
    const u = h.wire(message("Book Maya"));
    const r = await h.post(u);
    expect(r).toMatchObject({ status: 200, outcome: "paused" });
    expect(h.bot.sent.length).toBeGreaterThan(0);
    expect(h.bot.sent.every((s) => s.chatId === SENDER)).toBe(true);
    // Telegram resends the same update: no second turn.
    expect(await h.post(u)).toMatchObject({ status: 200, outcome: "duplicate", sent: 0 });
    expect(h.runs()).toBe(1);
  });

  it("an unknown sender gets the linking reply and nothing else", async () => {
    const h = webhook();
    const u = h.wire(message("hello", { chat: { id: 7, type: "private" }, from: { id: 7 } }));
    expect(await h.post(u)).toMatchObject({ status: 200, outcome: "unlinked", sent: 1 });
    expect(h.bot.sent[0]?.message.text).toContain("#r=");
  });

  it("drops a stale message, a group message and a body that isn't an update", async () => {
    const h = webhook();
    const old = h.wire(message("hi", { date: Math.floor((NOW - 6 * 60_000) / 1000) }));
    expect(await h.post(old)).toMatchObject({ status: 200, outcome: "stale" });
    const group = h.wire(message("hi", { chat: { id: -5, type: "group" } }));
    expect(await h.post(group)).toMatchObject({ status: 200, outcome: "not_private" });
    expect(
      await handleTelegramWebhook(h.deps, { secretHeader: SECRET, body: "{not json" }),
    ).toMatchObject({ status: 200, outcome: "not_an_update" });
    expect(
      await handleTelegramWebhook(h.deps, {
        secretHeader: SECRET,
        body: "x".repeat(TELEGRAM_MAX_BODY + 1),
      }),
    ).toMatchObject({ status: 413 });
    expect(h.runs()).toBe(0);
  });

  it("processes nothing when the update can't be recorded or the bot token isn't set", async () => {
    const broken = webhook({
      firstSighting: async () => {
        throw new Error("cache down");
      },
    });
    expect(await broken.post(broken.wire(message("hi")))).toMatchObject({ outcome: "duplicate" });
    expect(broken.runs()).toBe(0);
    const noBot = webhook({ bot: () => null });
    expect(await noBot.post(noBot.wire(message("hi")))).toMatchObject({
      status: 200,
      outcome: "not_configured",
    });
    expect(noBot.runs()).toBe(0);
  });

  it("a pressed key: the spinner stopped, then redeemed as the linked person", async () => {
    const h = webhook();
    await h.post(h.wire(message("Book Maya")));
    const keys = keysOf(h.bot.sent.map((s) => s.message));
    const press = keyPress(keys.cancel);
    const r = await h.post(h.wire(press));
    expect(r).toMatchObject({ status: 200, outcome: "answered" });
    expect(h.bot.answered).toEqual([press.callback?.id]);
    expect(h.linked.log.resumed[0]?.f.t).toBe("deny");
  });
});

// --- ACA-2736: the reserved "unset" secret --------------------------------------------------------

describe('the reserved "unset" secret (ACA-2736)', () => {
  it('a webhook secret reading "unset" refuses every request, even one presenting "unset"', async () => {
    const h = webhook({ secret: () => "unset" });
    const u = h.wire(message("hi"));
    expect(await h.post(u, "unset")).toMatchObject({ status: 401, outcome: "unauthorized" });
    expect(await h.post(u, "")).toMatchObject({ status: 401 });
    expect(await h.post(u, null)).toMatchObject({ status: 401 });
    expect(h.runs()).toBe(0);
    expect(h.bot.sent).toHaveLength(0);
  });

  it('only the exact value is the sentinel: "Unset" is an ordinary secret', async () => {
    const h = webhook({ secret: () => "Unset" });
    const u = h.wire(message("hi"));
    expect(await h.post(u, "Unset")).toMatchObject({ status: 200 });
  });

  it('readiness lists a secret reading "unset" as missing; the channel flag is not an input', () => {
    // Whatever ai.channels.telegram says for an academy, these are what an operator must set.
    expect(telegramMissingFrom({ webhookSecret: "unset", botToken: "unset" })).toEqual([
      "TelegramAssistantWebhookSecret",
      "TelegramAssistantBotToken",
    ]);
    expect(telegramMissingFrom({ webhookSecret: "unset", botToken: "fake-bot-token" })).toEqual([
      "TelegramAssistantWebhookSecret",
    ]);
    expect(telegramMissingFrom({ webhookSecret: SECRET, botToken: "unset" })).toEqual([
      "TelegramAssistantBotToken",
    ]);
    expect(telegramMissingFrom({ webhookSecret: "", botToken: undefined })).toEqual([
      "TelegramAssistantWebhookSecret",
      "TelegramAssistantBotToken",
    ]);
  });

  it("readiness is empty once both are really set, or a fake bot stands in for the token", () => {
    expect(telegramMissingFrom({ webhookSecret: SECRET, botToken: "fake-bot-token" })).toEqual([]);
    expect(
      telegramMissingFrom({ webhookSecret: SECRET, botToken: "unset", fakeBot: true }),
    ).toEqual([]);
    expect(telegramMissingFrom({ webhookSecret: " unset", botToken: "Unset" })).toEqual([]);
  });

  it("names the secrets, never a value", () => {
    const out = telegramMissingFrom({ webhookSecret: "unset", botToken: "unset" }).join(" ");
    expect(out).not.toMatch(/\bunset\b/);
  });
});

// --- ACA-3137 x7: a secret absent on a self-host (SECRET_JSON gives it "") -----------------------

describe('a secret absent on a self-host: "" in SECRET_JSON is off, never a crash (ACA-3137)', () => {
  // SSM cannot hold an empty value, so the self-host loaders give every declared secret SSM does not
  // hold the value "" (infra/selfhost up.sh, academorix-up). The channel must refuse, not throw.
  it("refuses every webhook request with 401 and runs nothing", async () => {
    const h = webhook({ secret: () => "" });
    const u = h.wire(message("hi"));
    for (const presented of ["", null, SECRET])
      expect(await h.post(u, presented)).toMatchObject({ status: 401, outcome: "unauthorized" });
    expect(h.runs()).toBe(0);
    expect(h.bot.sent).toHaveLength(0);
  });

  it("reports both secrets as missing, so the channel stays off", () => {
    expect(telegramMissingFrom({ webhookSecret: "", botToken: "" })).toEqual([
      "TelegramAssistantWebhookSecret",
      "TelegramAssistantBotToken",
    ]);
  });
});
