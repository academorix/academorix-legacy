import { createHmac } from "node:crypto";

import { APPLE_LIMITS, CHANNEL_COPY, type AppleMessage } from "@academorix/domain";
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
import {
  BRIEF_CHANNELS,
  BRIEF_SENDABLE_CHANNELS,
} from "../../modules/ai_consent/functions/brief/rules";
import type { ChatInFrame } from "../../modules/chat/functions/chat-dispatch.function";
import {
  approvalSourceAccepted,
  type AcceptedApprovalSource,
} from "../../modules/ai_consent/functions/security/approval-source";
import {
  acceptInbound,
  APPROVAL_SOURCE_REFUSED_CODE,
  IDENTITY_REFUSED_CODE,
  type InboundMessage,
  type ReplyPart,
} from "../../modules/ai_consent/functions/channels/adapter";
import {
  appleAdapter,
  appleMessages,
  appleMissingFrom,
  APPLE_MAX_BODY,
  fakeAppleProvider,
  handleAppleWebhook,
  readAppleEvent,
  type AppleEvent,
  type AppleWebhookDeps,
} from "../../modules/ai_consent/functions/channels/apple-rule";
import {
  runChannelMessage,
  type ChannelPorts,
  type ControlPorts,
  type LinkedCaller,
  type TurnSession,
} from "../../modules/ai_consent/functions/channels/brain";

/*
 * ACA-2739 — the Apple Messages for Business adapter, its webhook rules and its list-picker
 * approvals, with a fake provider (no MSP is called; the MSP is owner step ACA-2757) and the real
 * brain (channels/brain.ts), the real approval controls (approvals/redeem.ts over an in-memory store
 * that keeps the academy boundary, as RLS does) and the real channel kit. The set: the MSP's
 * signature (missing, wrong, unset secret, a changed body), replay (a resent message, a stale one),
 * no proactive message (replies only to the conversation being answered, nothing for a typing
 * indicator or a close, never a brief channel), typed text never approves (even an id typed out,
 * even a picker reply's text), a pick redeemed once as the linked person, Approve held for a step-up
 * with the set unused, Change and Cancel decline, a pick that isn't a control is dropped, the
 * flag / gate refusing, another conversation reaching no one's set, the model's words checked
 * before they travel, and the confirmation token never in a message.
 */

const NOW = Date.parse("2026-11-30T10:00:00Z");
const SECRET = "test-apple-msp-webhook-secret-value";
const SENDER = "urn:mbid:AQAAY2FwcGxlLXRlc3Qtb3BhcXVlLWlkLTE";
const OTHER = "urn:mbid:AQAAY2FwcGxlLXRlc3Qtb3BhcXVlLWlkLTI";

// --- messages -------------------------------------------------------------------------------------

let seq = 1000;
const text = (body: string, over: Partial<AppleEvent> = {}): AppleEvent => ({
  id: `msg-${++seq}`,
  sourceId: SENDER,
  sentAt: NOW,
  kind: "text",
  text: body,
  locale: "en_US",
  attachments: 0,
  ...over,
});

const pick = (identifier: string, sourceId = SENDER): AppleEvent => ({
  id: `msg-${++seq}`,
  sourceId,
  sentAt: NOW,
  kind: "pick",
  picked: identifier,
  locale: "en_US",
  attachments: 0,
});

/** The event as the MSP posts it (Apple's message fields). */
const wire = (e: AppleEvent, extra: Record<string, unknown> = {}) =>
  e.kind === "text"
    ? {
        id: e.id,
        type: "text",
        sourceId: e.sourceId,
        destinationId: "urn:biz:academorix",
        sentAt: new Date(e.sentAt).toISOString(),
        locale: e.locale,
        body: e.text,
        ...extra,
      }
    : {
        id: e.id,
        type: "interactive",
        sourceId: e.sourceId,
        destinationId: "urn:biz:academorix",
        sentAt: new Date(e.sentAt).toISOString(),
        locale: e.locale,
        body: "Picked",
        interactiveData: {
          data: {
            listPicker: { sections: [{ title: "Approve?", items: [{ identifier: e.picked }] }] },
          },
        },
        ...extra,
      };

const sign = (body: string, secret = SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

// --- the approval controls over an in-memory store ------------------------------------------------

interface Person {
  tenant: string;
  user: string;
}
const PERSON: Person = { tenant: "ten_a", user: "usr_a" };

function controlsWorld() {
  let n = 0;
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
      const id = `set_${++n}`;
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
    confirmations.set(k(PERSON, token), { channel: "apple", pressedBy: null });
  };
  return { deps, sets, pending, confirmations, pause, k };
}

// --- the linked person (the brain's side, with a scripted agent) ----------------------------------

const TOKEN = "tok-confirmation-1";

function linkedWorld(opts: { controls?: boolean; gate?: boolean } = {}) {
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
        channel: "apple",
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
      peekControl(w.deps, PERSON, { channel: "apple", kind: "button", presentedId: id, senderId }),
    redeem: (id, senderId, locale) => {
      log.redeemed++;
      return redeemControl(w.deps, PERSON, {
        channel: "apple",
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
    gate: async () =>
      opts.gate === false
        ? { allowed: false, code: "assistant_channel_off", message: "Not available here." }
        : { allowed: true },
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
  const run = (e: AppleEvent) => runChannelMessage(appleAdapter, e, ports);
  return { w, log, state, run, ports };
}

/** The identifiers of the approval list picker's items, as Apple returns the one picked. */
function itemsOf(messages: AppleMessage[]): { approve: string; change: string; cancel: string } {
  const last = messages.at(-1);
  const items = last?.type === "listPicker" ? (last.listPicker.sections[0]?.items ?? []) : [];
  return {
    approve: items[0]?.identifier ?? "",
    change: items[1]?.identifier ?? "",
    cancel: items[2]?.identifier ?? "",
  };
}

const textOf = (messages: AppleMessage[]) =>
  messages.map((m) => (m.type === "text" ? m.body : m.receivedMessage.title)).join("\n");

// --- reading a message ----------------------------------------------------------------------------

describe("readAppleEvent", () => {
  it("reads a text message and a one-item list-picker reply; nothing else", () => {
    expect(
      readAppleEvent({
        id: "m1",
        type: "text",
        sourceId: SENDER,
        destinationId: "urn:biz:x",
        sentAt: "2026-11-30T10:00:00Z",
        locale: "en_US",
        body: "Sessions left?",
        intent: "ten_b",
        group: "usr_b",
      }),
    ).toEqual({
      id: "m1",
      sourceId: SENDER,
      sentAt: NOW,
      kind: "text",
      text: "Sessions left?",
      locale: "en_US",
      attachments: 0,
    });
    const reply = readAppleEvent(wire(pick("ap.AAAAAAAAAAAAAAAAAAAAAA")));
    expect(reply).toMatchObject({ kind: "pick", picked: "ap.AAAAAAAAAAAAAAAAAAAAAA" });
    expect(reply?.text).toBeUndefined();
    // Typing, a close, a receipt, a malformed body: not a message we answer.
    for (const type of ["typing_start", "typing_end", "close", "receipt"])
      expect(readAppleEvent({ ...wire(text("x")), type })).toBeNull();
    expect(
      readAppleEvent({ type: "text", sourceId: SENDER, sentAt: NOW, body: "no id" }),
    ).toBeNull();
    expect(readAppleEvent({ ...wire(text("x")), sourceId: "has space" })).toBeNull();
    expect(readAppleEvent({ ...wire(text("x")), sourceId: "" })).toBeNull();
    expect(readAppleEvent({ ...wire(text("x")), sentAt: "yesterday-ish" })).toBeNull();
    expect(readAppleEvent("x")).toBeNull();
  });

  it("an attachment alone is never read; with text, only the text is", () => {
    const only = { ...wire(text("x")), body: "￼", attachments: [{ name: "IMG.jpg" }] };
    expect(readAppleEvent(only)).toBeNull();
    const both = {
      ...wire(text("x")),
      body: "￼ What is this?",
      attachments: [{ name: "IMG.jpg", url: "https://msp.invalid/a" }],
    };
    expect(readAppleEvent(both)).toMatchObject({ text: "What is this?", attachments: 1 });
  });

  it("a reply picking none or more than one item is not a press", () => {
    const base = wire(pick("ap.AAAAAAAAAAAAAAAAAAAAAA"));
    const items = (ids: string[]) => ({
      ...base,
      interactiveData: {
        data: {
          listPicker: { sections: [{ items: ids.map((identifier) => ({ identifier })) }] },
        },
      },
    });
    expect(readAppleEvent(items([]))).toBeNull();
    expect(
      readAppleEvent(items(["ap.AAAAAAAAAAAAAAAAAAAAAA", "ap.BBBBBBBBBBBBBBBBBBBBBB"])),
    ).toBeNull();
  });
});

// --- the adapter ----------------------------------------------------------------------------------

describe("appleAdapter", () => {
  it("hands the brain what was typed: never a person, a name or an academy", () => {
    expect(acceptInbound(appleAdapter, text("Sessions left for Maya?"))).toEqual({
      ok: true,
      message: { kind: "ask", protocol: 2, text: "Sessions left for Maya?", locale: "en" },
    });
    expect(appleAdapter.sender?.(text("x"))).toBe(SENDER);
    expect(appleAdapter.sender?.(text("x", { sourceId: "bad id" }))).toBeNull();
  });

  it("a pick whose identifier is a control id is a press; anything else is dropped", () => {
    const id = "ap.AAAAAAAAAAAAAAAAAAAAAA";
    expect(isControlId(id)).toBe(true);
    expect(acceptInbound(appleAdapter, pick(id))).toEqual({
      ok: true,
      message: { kind: "press", controlId: id, via: "channel_button", locale: "en" },
    });
    expect(acceptInbound(appleAdapter, pick("ax.b0"))).toBeNull();
    expect(acceptInbound(appleAdapter, pick(`${id} `))).toBeNull();
  });

  it("typed text is never a press, even when it is exactly an id", () => {
    const accepted = acceptInbound(appleAdapter, text("ap.AAAAAAAAAAAAAAAAAAAAAA"));
    expect(accepted?.ok && accepted.message.kind).toBe("ask");
  });

  it("the brain refuses a press that claims to be typed, and a message naming an academy", () => {
    const typedPress: InboundMessage = {
      kind: "press",
      controlId: "ap.AAAAAAAAAAAAAAAAAAAAAA",
      via: "channel_text",
    };
    expect(acceptInbound({ ...appleAdapter, parse: () => typedPress }, text("x"))).toMatchObject({
      ok: false,
      code: APPROVAL_SOURCE_REFUSED_CODE,
    });
    const ask: InboundMessage = { kind: "ask", protocol: 2, text: "x" };
    const withTenant = { ...ask, tenantId: "ten_b" };
    expect(acceptInbound({ ...appleAdapter, parse: () => withTenant }, text("x"))).toMatchObject({
      ok: false,
      code: IDENTITY_REFUSED_CODE,
    });
  });
});

// --- approvals through the brain ------------------------------------------------------------------

describe("approval list picker (ACA-2724 controls through the brain)", () => {
  it("draws the approval as a list picker of single-use ids, never the confirmation token", async () => {
    const { run, log } = linkedWorld();
    const r = await run(text("Book Maya on Saturday"));
    expect(r.outcome).toBe("paused");
    const sent = appleMessages(r, "en");
    expect(sent.at(-1)?.type).toBe("listPicker");
    const items = itemsOf(sent);
    expect([items.approve, items.change, items.cancel].every(isControlId)).toBe(true);
    expect(new Set([items.approve, items.change, items.cancel]).size).toBe(3);
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
    expect(textOf(sent)).toContain("Book U12 training");
    expect(log.issued).toBe(1);
  });

  it("Approve: a step-up first, then redeemed once, then the write session resumes", async () => {
    const { run, log } = linkedWorld();
    const items = itemsOf(appleMessages(await run(text("Book Maya")), "en"));
    const r = await run(pick(items.approve));
    expect(log.stepUps).toContain("write");
    expect(log.resumed).toEqual([
      { f: { t: "approve", turnId: "turn-1", token: TOKEN }, writer: true },
    ]);
    expect(textOf(appleMessages(r, "en"))).toContain(APPROVAL_WORDS.en.approved);
    expect(r.outcome).toBe("answered");
    // The same pick again (a resent reply, a replay): the fixed line, nothing resumes.
    const again = await run(pick(items.approve));
    expect(again.outcome).toBe("refused");
    expect(textOf(appleMessages(again, "en"))).toContain(APPROVAL_WORDS.en.expired);
    expect(log.resumed).toHaveLength(1);
  });

  it("Approve without a recent step-up asks for one and leaves the set unused", async () => {
    const { run, log, state } = linkedWorld();
    const items = itemsOf(appleMessages(await run(text("Book Maya")), "en"));
    state.needStepUp = true;
    const held = await run(pick(items.approve));
    expect(held.outcome).toBe("step_up");
    expect(log.redeemed).toBe(0);
    expect(log.resumed).toHaveLength(0);
    state.needStepUp = false;
    expect((await run(pick(items.approve))).outcome).toBe("answered");
    expect(log.resumed[0]?.f.t).toBe("approve");
  });

  it.each(["change", "cancel"] as const)(
    "%s declines in the read session, no step-up asked",
    async (control) => {
      const { run, log, state } = linkedWorld();
      const items = itemsOf(appleMessages(await run(text("Book Maya")), "en"));
      state.needStepUp = true;
      const r = await run(pick(items[control]));
      expect(r.outcome).toBe("answered");
      expect(log.stepUps).not.toContain("write");
      expect(log.resumed).toEqual([
        { f: { t: "deny", turnId: "turn-1", token: TOKEN }, writer: false },
      ]);
      expect((await run(pick(items.approve))).outcome).toBe("refused");
    },
  );

  it("typing the Approve item's id approves nothing (it is a new question)", async () => {
    const { run, log } = linkedWorld();
    const items = itemsOf(appleMessages(await run(text("Book Maya")), "en"));
    await run(text(items.approve));
    expect(log.redeemed).toBe(0);
    expect(log.resumed).toHaveLength(0);
    expect(log.started).toHaveLength(2);
  });

  it("a pick from another conversation reaches no one's set (the linking reply only)", async () => {
    const { run, log } = linkedWorld();
    const items = itemsOf(appleMessages(await run(text("Book Maya")), "en"));
    const r = await run(pick(items.approve, OTHER));
    expect(r.outcome).toBe("unlinked");
    expect(log.redeemed).toBe(0);
    expect(log.resumed).toHaveLength(0);
  });

  it("with the academy's channel off (THE gate), nothing reaches the agent", async () => {
    const { run, log } = linkedWorld({ gate: false });
    const r = await run(text("Book Maya"));
    expect(r.outcome).toBe("refused");
    expect(log.started).toHaveLength(0);
    expect(textOf(appleMessages(r, "en"))).toBe("Not available here.");
  });

  it("without the person's control ports: approve in the app, no list picker", async () => {
    const { run } = linkedWorld({ controls: false });
    const sent = appleMessages(await run(text("Book Maya")), "en");
    expect(sent.every((m) => m.type === "text")).toBe(true);
    expect(textOf(sent)).toContain(APPROVAL_WORDS.en.inApp);
  });
});

// --- the messages ---------------------------------------------------------------------------------

describe("appleMessages", () => {
  it("holds back an answer whose model words carry a contact detail", () => {
    const sent = appleMessages(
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
      appleMessages({ outcome: "unlinked", out: [{ kind: "text", text: line }] }, "en"),
    ).toEqual([{ type: "text", body: line }]);
  });

  it("draws an answer as text only (no picker to drop a pick from), inside Apple's limits", () => {
    const sent = appleMessages(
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
    expect(sent.every((m) => m.type === "text" && m.body.length <= APPLE_LIMITS.text)).toBe(true);
    expect(textOf(sent)).not.toContain(CHANNEL_COPY.en.nextSteps);
  });
});

// --- the webhook ----------------------------------------------------------------------------------

function webhook(over: Partial<AppleWebhookDeps> = {}, world = linkedWorld()) {
  const provider = fakeAppleProvider();
  const seen = new Set<string>();
  let runs = 0;
  const deps: AppleWebhookDeps = {
    secret: () => SECRET,
    provider: () => provider,
    firstSighting: async (id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    },
    now: () => NOW,
    run: (e) => {
      runs++;
      return world.run(e);
    },
    ...over,
  };
  const post = (event: unknown, signature?: string | null) => {
    const body = JSON.stringify(event);
    return handleAppleWebhook(deps, {
      signature: signature === undefined ? sign(body) : signature,
      body,
    });
  };
  return { provider, deps, post, world, runs: () => runs };
}

describe("handleAppleWebhook", () => {
  it("refuses a missing or wrong signature, a changed body, and every request while unset", async () => {
    const h = webhook();
    const e = wire(text("hi"));
    const body = JSON.stringify(e);
    expect(await h.post(e, null)).toMatchObject({ status: 401, outcome: "unauthorized" });
    expect(await h.post(e, "")).toMatchObject({ status: 401 });
    expect(await h.post(e, sign(body, `${SECRET}x`))).toMatchObject({ status: 401 });
    expect(await h.post(e, sign(body).replace("sha256=", "sha1="))).toMatchObject({
      status: 401,
    });
    // Signed over another body (a resent signature on a changed message).
    expect(
      await handleAppleWebhook(h.deps, { signature: sign(body), body: body.replace("hi", "yo") }),
    ).toMatchObject({ status: 401 });
    const unset = webhook({ secret: () => null });
    expect(await unset.post(e)).toMatchObject({ status: 401 });
    expect(h.runs()).toBe(0);
    expect(h.provider.sent).toHaveLength(0);
  });

  it("answers the linked person only in the conversation they wrote in, once per message", async () => {
    const h = webhook();
    const e = wire(text("Book Maya"));
    const r = await h.post(e);
    expect(r).toMatchObject({ status: 200, outcome: "paused" });
    expect(h.provider.sent.length).toBeGreaterThan(0);
    expect(h.provider.sent.every((s) => s.conversationId === SENDER)).toBe(true);
    // The MSP resends the same message: no second turn.
    expect(await h.post(e)).toMatchObject({ status: 200, outcome: "duplicate", sent: 0 });
    expect(h.runs()).toBe(1);
  });

  it("an unknown sender gets the linking reply and nothing else, in their own conversation", async () => {
    const h = webhook();
    expect(await h.post(wire(text("hello", { sourceId: OTHER })))).toMatchObject({
      status: 200,
      outcome: "unlinked",
      sent: 1,
    });
    expect(h.provider.sent).toEqual([
      { conversationId: OTHER, message: { type: "text", body: expect.stringContaining("#r=") } },
    ]);
  });

  it("sends nothing proactive: no reply to a typing indicator, a close or anything unread", async () => {
    const h = webhook();
    for (const type of ["typing_start", "typing_end", "close"])
      expect(await h.post({ ...wire(text("x")), type })).toMatchObject({
        status: 200,
        outcome: "not_a_message",
        sent: 0,
      });
    expect(h.runs()).toBe(0);
    expect(h.provider.sent).toHaveLength(0);
    // Apple's proactive rule holds for the brief too: never a brief channel, never sendable.
    expect(BRIEF_CHANNELS).not.toContain("apple");
    expect(BRIEF_SENDABLE_CHANNELS).not.toContain("apple");
  });

  it("drops a stale message, a body that isn't JSON and a body over the limit", async () => {
    const h = webhook();
    const old = wire(text("hi", { sentAt: NOW - 6 * 60_000 }));
    expect(await h.post(old)).toMatchObject({ status: 200, outcome: "stale" });
    const notJson = "{not json";
    expect(
      await handleAppleWebhook(h.deps, { signature: sign(notJson), body: notJson }),
    ).toMatchObject({ status: 200, outcome: "not_a_message" });
    const big = "x".repeat(APPLE_MAX_BODY + 1);
    expect(await handleAppleWebhook(h.deps, { signature: sign(big), body: big })).toMatchObject({
      status: 413,
    });
    expect(h.runs()).toBe(0);
  });

  it("processes nothing when the message can't be recorded or no provider is chosen", async () => {
    const broken = webhook({
      firstSighting: async () => {
        throw new Error("cache down");
      },
    });
    expect(await broken.post(wire(text("hi")))).toMatchObject({ outcome: "duplicate" });
    expect(broken.runs()).toBe(0);
    const none = webhook({ provider: () => null });
    expect(await none.post(wire(text("hi")))).toMatchObject({
      status: 200,
      outcome: "not_configured",
    });
    expect(none.runs()).toBe(0);
  });

  it("a picked item: redeemed as the linked person; the picker reply's text is never read", async () => {
    const h = webhook();
    await h.post(wire(text("Book Maya")));
    const items = itemsOf(h.provider.sent.map((s) => s.message));
    const r = await h.post(wire(pick(items.cancel), { body: items.approve }));
    expect(r).toMatchObject({ status: 200, outcome: "answered" });
    expect(h.world.log.resumed).toEqual([
      { f: { t: "deny", turnId: "turn-1", token: TOKEN }, writer: false },
    ]);
  });

  it("an intent or group in the message never chooses the academy (the link does)", async () => {
    const h = webhook();
    const r = await h.post(
      wire(text("hello", { sourceId: OTHER }), { intent: "ten_a", group: "usr_a" }),
    );
    expect(r.outcome).toBe("unlinked");
    expect(h.world.log.started).toHaveLength(0);
  });
});

// --- ACA-2736: the reserved "unset" secret --------------------------------------------------------

describe('the reserved "unset" secret (ACA-2736)', () => {
  it('a webhook secret reading "unset" refuses every request, even one signed with "unset"', async () => {
    const h = webhook({ secret: () => "unset" });
    const e = wire(text("hi"));
    const body = JSON.stringify(e);
    expect(await h.post(e, sign(body, "unset"))).toMatchObject({
      status: 401,
      outcome: "unauthorized",
    });
    expect(await h.post(e, null)).toMatchObject({ status: 401 });
    expect(h.runs()).toBe(0);
    expect(h.provider.sent).toHaveLength(0);
  });

  it('only the exact value is the sentinel: "Unset" is an ordinary secret', async () => {
    const h = webhook({ secret: () => "Unset" });
    const e = wire(text("hi"));
    expect(await h.post(e, sign(JSON.stringify(e), "Unset"))).toMatchObject({ status: 200 });
  });

  it('readiness lists a secret reading "unset" as missing; the channel flag is not an input', () => {
    // Whatever ai.channels.apple says for an academy, this is what an operator must set.
    expect(appleMissingFrom({ webhookSecret: "unset", provider: true })).toEqual([
      "AppleMessagesWebhookSecret",
    ]);
    expect(appleMissingFrom({ webhookSecret: "unset", provider: false })).toEqual([
      "AppleMessagesWebhookSecret",
      "messaging service provider (ACA-2757)",
    ]);
    expect(appleMissingFrom({ webhookSecret: "", provider: true })).toEqual([
      "AppleMessagesWebhookSecret",
    ]);
    expect(appleMissingFrom({ webhookSecret: SECRET, provider: true })).toEqual([]);
    expect(appleMissingFrom({ webhookSecret: "UNSET", provider: true })).toEqual([]);
  });
});
