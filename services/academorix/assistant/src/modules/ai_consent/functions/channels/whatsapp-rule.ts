import {
  CHANNEL_COPY,
  channelForm,
  channelHeldAnswer,
  channelLocale as formLocale,
  splitChannelText,
  WHATSAPP_LIMITS,
  type ChannelBlock,
  type WhatsAppMessage,
} from "@academorix/domain";

import { isControlId } from "../approvals/control-rule";
import type { IssueResult } from "../approvals/redeem";
import { approvalWords } from "../approvals/words";
import { BRIEF_STOP_REPLY, briefReply } from "../brief/rules";
import { replayVerdict } from "../security/channel-rules";
import {
  channelLocale,
  type ChannelAdapter,
  type InboundMessage,
  type ReplyPart,
  type UntrustedSource,
} from "./adapter";
import type { ChannelReply, TurnOutcomeWord } from "./brain";
import { heldReasons } from "./fallback";
import { meterReply } from "./send-rule";

/*
 * ACA-2735 — the Academorix Assistant on WhatsApp, through the assistant's own number (ACA-2733).
 * Pure: no Encore import (the subscription, the cache and the notifications call are
 * channels/whatsapp.ts).
 *
 * Inbound arrives already checked by notifications (whatsapp-interactive.ts `handleAssistantInbound`):
 * the Meta signature, the receiving number (the assistant's, never the academy messaging number,
 * whose replies are safeguarding evidence), once per Meta message id, fresh (five minutes), and a
 * plain message from a phone that sent STOP to the assistant number is never published. It reaches
 * us as the `assistant-whatsapp-inbound` event; one event at a time (`handleWhatsAppInbound`):
 *
 *   1. the event is one we read (`readWhatsAppInbound`): a Meta message id, an E.164 sender, the
 *      typed text or the pressed reply; anything else is dropped;
 *   2. fresh again (the event can be redelivered late) and once per Meta message id here too (the
 *      topic is at-least-once; a store that can't record it processes nothing) (threat RP);
 *   3. START is the number's own switch (applied by notifications): nothing to answer. STOP still runs
 *      through the brain, so the person's channel consent follows (ACA-2755), but nothing is sent back:
 *      notifications already confirmed it once and the number is stopped;
 *   4. a pressed brief button (`ax.brief.read`, `ax.brief.stop`, brief/rules.ts) goes to the brief's
 *      own handler as the linked person (`deps.brief`), never to the agent;
 *   5. the brain (channels/brain.ts `runChannelMessage` with channels/link.ts `channelLinkPorts`): STOP /
 *      UNLINK, the person and the academy from the live channel link only (WhatsApp links only the
 *      member's VERIFIED phone, ACA-2718), THE gate on every message (`ai.channels.whatsapp` for the
 *      academy, the academy's AI policy, the person's own WhatsApp switch, the children rule,
 *      residency), then the one agent;
 *   6. the replies go back to the same number through notifications (`deps.send`): free-form inside
 *      the 24-hour window, else only the approved Utility template that brings the person back.
 *
 * The adapter (`whatsappAdapter`) translates and nothing else: the sender is the E.164 number of
 * the message (never a profile name), a message carries only its text and whether Meta says it was
 * forwarded (someone else's words: the turn gets no write, threat PI). Approvals are the ACA-2724
 * controls as one interactive message with three reply buttons (approvals/render.ts), each id a
 * server-issued single-use id; a pressed button comes back as `reply` and is the only thing that
 * reaches the brain as a press (`InboundPress`). Typed text never approves, even when its words are
 * exactly an id. A reply whose id isn't shaped like a control id (or the brief's) is dropped.
 *
 * Outbound: the agent's answer goes through the channel kit (`channelForm`, ACA-2731: children by
 * first name only, guides and drafts stay in the app) after the fallback checks over the model's
 * words (fallback.ts `heldReasons`: a contact detail or a special-category term — medical,
 * safeguarding — holds the whole answer back, "Open Academorix to read it"). The answer's own reply
 * buttons and list rows are drawn as plain lines until a pressed one can be mapped back to the stored
 * answer (ACA-2731 `replyTarget`). The server's own lines (the linking reply, STOP, a step-up, a
 * refusal) go as they are. Never logs a number, a text or a reply id.
 */

/** How a person answered with a tap: a reply button, a list row or a template's quick reply. */
export type WhatsAppReplyKind = "button_reply" | "list_reply" | "quick_reply";

/** The `assistant-whatsapp-inbound` event as we read it (services/platform/notifications topics.ts). */
export interface WhatsAppInbound {
  providerMessageId: string;
  /** The sender's number, E.164. */
  from: string;
  text: string;
  control: "stop" | "start" | null;
  /** A pressed reply button, picked list row or template quick reply; null for typed text. */
  reply: { kind: WhatsAppReplyKind; id: string } | null;
  /** Meta marked the message forwarded (someone else's words). */
  forwarded: boolean;
  /** Meta's time for the message, epoch milliseconds. */
  sentAtMs: number;
}

// --- reading an event -----------------------------------------------------------------------------

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? { ...v } : null;

const REPLY_KINDS: readonly WhatsAppReplyKind[] = ["button_reply", "list_reply", "quick_reply"];

const E164 = /^\+[1-9]\d{7,14}$/;

/** The event as we read it, or null for anything else (no id, no number, a malformed reply). */
export function readWhatsAppInbound(body: unknown): WhatsAppInbound | null {
  const e = record(body);
  if (!e || e.version !== 1) return null;
  const id = e.providerMessageId;
  const from = e.from;
  if (typeof id !== "string" || !id || typeof from !== "string" || !E164.test(from)) return null;
  if (typeof e.text !== "string") return null;
  const control = e.control === "stop" || e.control === "start" ? e.control : null;
  let reply: WhatsAppInbound["reply"] = null;
  if (e.reply !== undefined && e.reply !== null) {
    const r = record(e.reply);
    const kind = REPLY_KINDS.find((k) => k === r?.kind);
    if (!r || !kind || typeof r.id !== "string" || !r.id) return null;
    reply = { kind, id: r.id };
  }
  const sentAtMs = typeof e.sentAt === "string" ? Date.parse(e.sentAt) : Number.NaN;
  return {
    providerMessageId: id,
    from,
    text: e.text,
    control,
    reply,
    forwarded: e.forwarded === true,
    sentAtMs,
  };
}

/** The language of the replies, read from the person's own words (WhatsApp sends no hint). */
export const whatsappLocale = (m: WhatsAppInbound): "en" | "ar" | "ru" =>
  /[؀-ۿ]/.test(m.text) ? "ar" : /[а-яё]/i.test(m.text) ? "ru" : "en";

// --- the adapter ----------------------------------------------------------------------------------

/** What the adapter renders, in order (joined into WhatsApp messages by `whatsappMessages`). */
export type WhatsAppPiece =
  | { kind: "text"; text: string }
  | { kind: "blocks"; blocks: readonly ChannelBlock[] }
  | { kind: "line"; text: string }
  | { kind: "message"; message: WhatsAppMessage };

const askLines = (part: ReplyPart): string =>
  [part.question ?? "", ...(part.options ?? []).map((o) => `- ${o.label}`)]
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");

export const whatsappAdapter: ChannelAdapter<WhatsAppInbound, WhatsAppPiece> = {
  channel: "whatsapp",
  sender: (m) => (E164.test(m.from) ? m.from : null),
  parse(m): InboundMessage | null {
    const locale = whatsappLocale(m);
    if (m.reply === null) {
      const untrusted: UntrustedSource[] = m.forwarded ? ["inbound_forwarded"] : [];
      return {
        kind: "ask",
        protocol: 2,
        text: m.text,
        locale,
        ...(untrusted.length ? { untrusted } : {}),
      };
    }
    // Only a pressed reply whose id is shaped exactly like a control id is a press (threat SA).
    if (!isControlId(m.reply.id)) return null;
    return { kind: "press", controlId: m.reply.id, via: "channel_button", locale };
  },
  render(part, raw) {
    const locale = raw ? whatsappLocale(raw) : undefined;
    switch (part.t) {
      case "delta":
        return part.text ? [{ kind: "text", text: part.text }] : [];
      case "blocks":
        return part.blocks?.length ? [{ kind: "blocks", blocks: part.blocks }] : [];
      case "ask": {
        const text = askLines(part);
        return text ? [{ kind: "line", text }] : [];
      }
      case "approval":
        // Without drawn controls the write is approved in the app, never by a button here.
        return [{ kind: "line", text: approvalWords(locale).inApp }];
      case "ui":
        return [{ kind: "line", text: CHANNEL_COPY[formLocale(locale)].openApp }];
      case "error":
        return part.message ? [{ kind: "line", text: part.message }] : [];
      default:
        return [];
    }
  },
  renderControls(issued: IssueResult, raw) {
    if (issued.kind === "controls" && issued.form.channel === "whatsapp")
      return issued.form.messages.map((message) => ({ kind: "message", message }));
    if (issued.kind === "in_app") return [{ kind: "line", text: issued.text }];
    return [{ kind: "line", text: approvalWords(raw ? whatsappLocale(raw) : undefined).inApp }];
  },
};

// --- the messages ---------------------------------------------------------------------------------

/**
 * Outcomes whose text is only the brain's own line (STOP / UNLINK, the linking reply with its
 * sign-in link, "linked"): no agent ran, so there are no model words to check.
 */
const SERVER_LINES: ReadonlySet<TurnOutcomeWord> = new Set(["control", "unlinked", "linked"]);

const textMessages = (t: string): WhatsAppMessage[] =>
  splitChannelText(t, WHATSAPP_LIMITS.text).map((body) => ({ type: "text", text: { body } }));

/**
 * One of the answer's kit messages without its own reply ids: an interactive list or button
 * message becomes its text with the rows as lines (nothing pressable maps back to the answer yet).
 */
export function plainAnswerMessage(m: WhatsAppMessage): WhatsAppMessage[] {
  if (m.type === "text") return [m];
  const i = m.interactive;
  const lines =
    i.type === "list"
      ? i.action.sections.flatMap((s) => [
          "",
          s.title,
          ...s.rows.map((r) => (r.description ? `- ${r.title}: ${r.description}` : `- ${r.title}`)),
        ])
      : [];
  return textMessages([i.body.text, ...lines].join("\n").trim());
}

/**
 * The WhatsApp messages for one reply. The agent's text and blocks between two server lines are one
 * answer: checked over the model's words, then drawn by the channel kit without its reply ids. On
 * an outcome whose text is the server's own, it goes as is. Approval controls go as drawn.
 */
export function whatsappMessages(
  reply: Pick<ChannelReply<WhatsAppPiece>, "outcome" | "out">,
  locale?: string | null,
): WhatsAppMessage[] {
  const server = SERVER_LINES.has(reply.outcome);
  const out: WhatsAppMessage[] = [];
  let text = "";
  let blocks: ChannelBlock[] = [];
  const flush = () => {
    if (!text.trim() && !blocks.length) return;
    if (server) out.push(...textMessages(text));
    else {
      const answer = { text, blocks };
      const sent = heldReasons(answer).length ? channelHeldAnswer(locale) : answer;
      const form = channelForm("whatsapp", sent, { locale });
      if (form.channel === "whatsapp")
        for (const m of form.messages) out.push(...plainAnswerMessage(m));
    }
    text = "";
    blocks = [];
  };
  for (const p of reply.out) {
    if (p.kind === "text") text += p.text;
    else if (p.kind === "blocks") blocks = [...blocks, ...p.blocks];
    else {
      flush();
      if (p.kind === "line") out.push(...textMessages(p.text));
      else out.push(p.message);
    }
  }
  flush();
  return out;
}

/** Whether a set of messages carries approval controls (outside the window: "approval waiting"). */
export const carriesControls = (ms: readonly WhatsAppMessage[]): boolean =>
  ms.some(
    (m) =>
      m.type === "interactive" &&
      m.interactive.type === "button" &&
      m.interactive.action.buttons.some((b) => isControlId(b.reply.id)),
  );

// --- the morning brief ----------------------------------------------------------------------------

/** The brief's stop button, in the brief's language (at most 20 characters, Meta's limit). */
const BRIEF_STOP_TITLE: Readonly<Record<"en" | "ar" | "ru", string>> = {
  en: "Stop these briefs",
  ar: "إيقاف الموجزات",
  ru: "Отключить сводки",
};

/**
 * The brief's session form (inside the 24-hour window): its text, then one reply button that stops
 * the briefs (`ax.brief.stop`). A text longer than an interactive body goes first as text messages,
 * and the button follows under the stop words alone.
 */
export function briefWhatsAppMessages(text: string, locale?: string | null): WhatsAppMessage[] {
  const l = formLocale(locale);
  const title = BRIEF_STOP_TITLE[channelLocale(locale)];
  const body = text.trim();
  const fits = body.length > 0 && body.length <= WHATSAPP_LIMITS.body;
  return [
    ...(fits ? [] : textMessages(body)),
    {
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: fits ? body : title },
        footer: { text: CHANNEL_COPY[l].footer.slice(0, WHATSAPP_LIMITS.footer) },
        action: { buttons: [{ type: "reply", reply: { id: BRIEF_STOP_REPLY, title } }] },
      },
    },
  ];
}

// --- the event handler ----------------------------------------------------------------------------

/** The assistant template that goes instead of a reply when the 24-hour window is closed. */
export type WhatsAppFallbackTemplate = "answer_ready" | "approval_waiting";

/** How one send went out (notifications `sendAssistantWhatsApp`). */
export interface WhatsAppSendResult {
  mode: "session" | "template" | "none";
  sent: number;
  providerRef: string | null;
}

export interface WhatsAppInboundDeps {
  /** Record a Meta message id once; false when it was already seen. Throwing processes nothing. */
  firstSighting(providerMessageId: string): Promise<boolean>;
  now(): number;
  /** The brain (channels/brain.ts `runChannelMessage` with the adapter and the linking ports). */
  run(m: WhatsAppInbound): Promise<ChannelReply<WhatsAppPiece>>;
  /**
   * A pressed brief button, as the sender's linked person (brief/api.ts): the lines to send back,
   * or null when the sender has no live link (nothing is sent, nothing changes).
   */
  brief(
    senderId: string,
    kind: "read" | "stop",
    locale: string,
  ): Promise<{
    lines: string[];
    reply: Pick<ChannelReply<WhatsAppPiece>, "recordSend">;
  } | null>;
  /** One reply to the number, through notifications (the assistant number only). */
  send(
    to: string,
    messages: WhatsAppMessage[],
    fallback: { template: WhatsAppFallbackTemplate; locale: string },
  ): Promise<WhatsAppSendResult>;
}

export type WhatsAppInboundOutcome =
  | "not_a_message"
  | "stale"
  | "duplicate"
  | "started"
  | "brief"
  | TurnOutcomeWord;

export interface WhatsAppInboundResult {
  outcome: WhatsAppInboundOutcome;
  /** Messages that went out. */
  sent: number;
  mode: WhatsAppSendResult["mode"];
}

/** One `assistant-whatsapp-inbound` event, answered as the rules above say. */
export async function handleWhatsAppInbound(
  deps: WhatsAppInboundDeps,
  event: unknown,
): Promise<WhatsAppInboundResult> {
  const done = (
    outcome: WhatsAppInboundOutcome,
    sent = 0,
    mode: WhatsAppSendResult["mode"] = "none",
  ): WhatsAppInboundResult => ({ outcome, sent, mode });
  const m = readWhatsAppInbound(event);
  if (!m) return done("not_a_message");
  if (replayVerdict(`wa:${m.providerMessageId}`, m.sentAtMs, new Set(), deps.now()) !== "accept")
    return done("stale");
  const first = await deps.firstSighting(m.providerMessageId).catch(() => false);
  if (!first) return done("duplicate");
  // START switched the number back on in notifications; the assistant's own switch is the person's.
  if (m.control === "start") return done("started");
  const locale = whatsappLocale(m);
  const kind = m.reply ? briefReply(m.reply.id) : null;
  if (kind) {
    const b = await deps.brief(m.from, kind, locale);
    if (!b || !b.lines.length) return done("brief");
    const r = await deps.send(m.from, b.lines.flatMap(textMessages), {
      template: "answer_ready",
      locale,
    });
    await meterReply(b.reply, r.sent, r.providerRef ?? `wa:${m.providerMessageId}`, r.mode);
    return done("brief", r.sent, r.mode);
  }
  const reply = await deps.run(m);
  // STOP: notifications confirmed it once and the number is stopped; nothing more goes out.
  if (m.control === "stop") return done(reply.outcome);
  const messages = whatsappMessages(reply, locale);
  if (!messages.length) return done(reply.outcome);
  const r = await deps.send(m.from, messages, {
    template: carriesControls(messages) ? "approval_waiting" : "answer_ready",
    locale,
  });
  // ACA-2751: what went out, recorded as the linked person (never anyone the message names).
  await meterReply(reply, r.sent, r.providerRef ?? `wa:${m.providerMessageId}`, r.mode);
  return done(reply.outcome, r.sent, r.mode);
}

// --- a fake sender for tests ----------------------------------------------------------------------

/** A sender that sends nowhere and keeps what it was asked to send (tests and local runs). */
export function fakeWhatsAppSender(mode: WhatsAppSendResult["mode"] = "session"): Pick<
  WhatsAppInboundDeps,
  "send"
> & {
  sent: { to: string; messages: WhatsAppMessage[]; template: WhatsAppFallbackTemplate }[];
} {
  const sent: { to: string; messages: WhatsAppMessage[]; template: WhatsAppFallbackTemplate }[] =
    [];
  return {
    sent,
    async send(to, messages, fallback) {
      sent.push({ to, messages, template: fallback.template });
      const n = mode === "session" ? messages.length : mode === "template" ? 1 : 0;
      return { mode, sent: n, providerRef: n ? `wamid.fake.${sent.length}` : null };
    },
  };
}
