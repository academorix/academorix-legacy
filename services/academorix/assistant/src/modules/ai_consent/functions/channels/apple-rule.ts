import {
  APPLE_LIMITS,
  CHANNEL_COPY,
  channelForm,
  channelHeldAnswer,
  channelLocale as formLocale,
  splitChannelText,
  type AppleMessage,
  type ChannelBlock,
} from "@academorix/domain";

import { presentSecret } from "../../../../../../../platform/service-kit/secret-sentinel";
import { isControlId } from "../approvals/control-rule";
import type { IssueResult } from "../approvals/redeem";
import { approvalWords } from "../approvals/words";
import { replayVerdict, verifyHmacSha256 } from "../security/channel-rules";
import { type ChannelAdapter, type InboundMessage, type ReplyPart } from "./adapter";
import type { ChannelReply, TurnOutcomeWord } from "./brain";
import { heldReasons } from "./fallback";
import { meterReply } from "./send-rule";

/*
 * ACA-2739 — the Academorix Assistant on Apple Messages for Business, through a messaging service
 * provider (MSP). Pure: no Encore import (the webhook, its secret and the provider are
 * channels/apple.ts).
 *
 * Apple lets a business answer only in a conversation the person started; it never lets a business
 * write first. So this channel has no send path of its own: the only thing that sends is the
 * webhook below, and it answers only the conversation of the message it is handling (`sourceId`).
 * There is no proactive message, no morning brief (brief/rules.ts keeps Apple out of
 * `BRIEF_CHANNELS`) and no reminder on Apple. Only an Apple-approved MSP is ever used, through the
 * `AppleMessagesProvider` port; an unofficial iMessage relay (a Mac or a phone forwarding messages)
 * is never used: it breaks Apple's terms and would carry the person's phone number or Apple ID.
 *
 * Which MSP is the owner's choice (owner step ACA-2757, open). Until it is made, the channel runs
 * against a fake provider only (tests and previews), behind `ai.channels.apple` (OFF everywhere).
 * The inbound shape below is Apple's own Messages for Business message (`id`, `type`, `sourceId`,
 * `body`, `locale`, `interactiveData`), as MSPs relay it; the chosen MSP's live client maps its
 * payload onto it. **TO CONFIRM** with the MSP: its field names and its signature scheme (here an
 * HMAC-SHA256 over the raw body, as every channel's, in `X-Msp-Signature: sha256=<hex>`).
 *
 * Inbound, one webhook request at a time (`handleAppleWebhook`), in this order:
 *   1. the body is at most `APPLE_MAX_BODY`, and the MSP's signature over the raw body must verify
 *      under the webhook secret in constant time (security/channel-rules.ts `verifyHmacSha256`);
 *      a missing secret, a missing header or a wrong one answers 401 and nothing is read (threat CS);
 *   2. the body is a message we read (`readAppleEvent`): a text message or a list-picker reply from
 *      the person, never a typing indicator, a close, a receipt or an attachment-only message (an
 *      attachment is counted and never fetched);
 *   3. a message is processed only while fresh (five minutes, `replayVerdict`) and every message
 *      once (its MSP id, recorded by the caller; a record that can't be made processes nothing)
 *      (threat RP);
 *   4. the brain (channels/brain.ts `runChannelMessage` with channels/link.ts `channelLinkPorts`):
 *      STOP / UNLINK first, the person and the academy from the live channel link only (the shared
 *      ACA-2718 linking flow answers anyone else), THE gate (`ai.channels.apple` for the academy,
 *      the person's consent, residency), the one agent;
 *   5. the replies go back to the same conversation through the provider.
 *
 * The adapter (`appleAdapter`) translates and nothing else: the sender is Apple's opaque id for the
 * person in this conversation (`sourceId`), never a phone number, an Apple ID or a name; a message
 * carries only its text (Apple's attachment placeholder removed) and its language hint. Apple's
 * `intent` and `group` (set by whoever built the "Message us" link) are never read: the link to an
 * academy comes from the channel link, not from a URL anyone can write. Approvals are the ACA-2724
 * controls drawn as a list picker (approvals/render.ts: one section, Approve, Change and Cancel,
 * each item's identifier a server-issued single-use id); a pick comes back as Apple's
 * `interactiveData` and is the only thing that reaches the brain as a press (`InboundPress`). Typed
 * text never approves, even when its words are exactly an id; a list-picker reply's own text (its
 * reply title) is never read. A pick of anything not shaped like a control id is dropped.
 *
 * Outbound: plain text inside Apple's limits (`APPLE_LIMITS`). The agent's answer goes through the
 * channel kit (`channelForm`, ACA-2731: children by first name only, guides and drafts stay in the
 * app) after the fallback checks over the model's words (fallback.ts `heldReasons`: a contact detail
 * or a special-category term holds the whole answer back). The answer's own list picker is drawn as
 * text lines (its "next steps" left off) until a picked row can be mapped back to the stored answer
 * (ACA-2731 `replyTarget`), so no pick of an answer row is ever silently dropped. The server's own
 * lines (the linking reply, STOP, a step-up, a refusal) go as they are.
 */

/** The header the MSP signs each webhook request with (`sha256=<hex>`). TO CONFIRM with the MSP. */
export const APPLE_SIGNATURE_HEADER = "x-msp-signature";

/** The largest webhook body read (a message is a few kilobytes; attachments are never inline). */
export const APPLE_MAX_BODY = 256 * 1024;

/** Apple's opaque ids are short printable strings (`urn:mbid:…`); anything else is not a sender. */
const OPAQUE_ID = /^[\x21-\x7e]{1,256}$/;

/** The character Apple puts in a message's body where an attachment sits. */
const ATTACHMENT_MARK = /￼/g;

/** One message from the person, as we read it. */
export interface AppleEvent {
  /** The MSP's id for this message (processed once). */
  id: string;
  /** Apple's opaque id for the person in this conversation; replies go only here. */
  sourceId: string;
  /** When the person sent it (epoch milliseconds). */
  sentAt: number;
  /** What they typed (`text`), or the identifier of the one list-picker item they picked (`pick`). */
  kind: "text" | "pick";
  text?: string;
  picked?: string;
  /** The language hint of the person's device (`en_US`, `ar_AE`, …). */
  locale?: string;
  /** Attachments in the message: counted, never fetched. */
  attachments: number;
}

// --- reading a message ----------------------------------------------------------------------------

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? { ...v } : null;

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function sentAtOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** The identifiers of the items a list-picker reply carries (Apple sends the picked ones only). */
function pickedItems(interactive: unknown): string[] {
  const picker = record(record(record(interactive)?.data)?.listPicker);
  return list(picker?.sections).flatMap((s) =>
    list(record(s)?.items).map((i) => {
      const id = record(i)?.identifier;
      return typeof id === "string" ? id : "";
    }),
  );
}

/**
 * The message as we read it, or null for anything else: a typing indicator, a close, a receipt, a
 * message with no text (an attachment alone is never fetched), a reply that picks more or fewer
 * than one item, or a body without an id, a sender or a time.
 */
export function readAppleEvent(body: unknown): AppleEvent | null {
  const m = record(body);
  if (!m) return null;
  const id = m.id;
  const sourceId = m.sourceId;
  const sentAt = sentAtOf(m.sentAt);
  if (typeof id !== "string" || !id || id.length > 256) return null;
  if (typeof sourceId !== "string" || !OPAQUE_ID.test(sourceId)) return null;
  if (sentAt === null) return null;
  const attachments = list(m.attachments).length;
  const locale = typeof m.locale === "string" && m.locale ? { locale: m.locale } : {};
  const base = { id, sourceId, sentAt, attachments, ...locale };
  if (m.type === "text") {
    const text = typeof m.body === "string" ? m.body.replace(ATTACHMENT_MARK, "").trim() : "";
    return text ? { ...base, kind: "text", text } : null;
  }
  if (m.type === "interactive") {
    const picked = pickedItems(m.interactiveData);
    return picked.length === 1 && picked[0] ? { ...base, kind: "pick", picked: picked[0] } : null;
  }
  return null;
}

// --- the adapter ----------------------------------------------------------------------------------

/**
 * What the adapter renders, in order. Joined into Apple messages by `appleMessages`: the agent's
 * text and blocks become one answer through the channel kit; a server line goes as it is; a drawn
 * control set goes as the kit drew it.
 */
export type ApplePiece =
  | { kind: "text"; text: string }
  | { kind: "blocks"; blocks: readonly ChannelBlock[] }
  | { kind: "line"; text: string }
  | { kind: "message"; message: AppleMessage };

const askLines = (part: ReplyPart): string =>
  [part.question ?? "", ...(part.options ?? []).map((o) => `- ${o.label}`)]
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");

export const appleAdapter: ChannelAdapter<AppleEvent, ApplePiece> = {
  channel: "apple",
  sender: (e) => (OPAQUE_ID.test(e.sourceId) ? e.sourceId : null),
  parse(e): InboundMessage | null {
    const locale = e.locale ? { locale: e.locale } : {};
    if (e.kind === "text") return { kind: "ask", protocol: 2, text: e.text ?? "", ...locale };
    // Only a picked item whose identifier is shaped exactly like a control id is a press (threat SA).
    if (!isControlId(e.picked)) return null;
    return { kind: "press", controlId: e.picked, via: "channel_button", ...locale };
  },
  render(part, raw) {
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
        // Without drawn controls the write is approved in the app, never by a pick here.
        return [{ kind: "line", text: approvalWords(raw?.locale).inApp }];
      case "ui":
        return [{ kind: "line", text: CHANNEL_COPY[formLocale(raw?.locale)].openApp }];
      case "error":
        return part.message ? [{ kind: "line", text: part.message }] : [];
      default:
        return [];
    }
  },
  renderControls(issued: IssueResult, raw) {
    if (issued.kind === "controls" && issued.form.channel === "apple")
      return issued.form.messages.map((message) => ({ kind: "message", message }));
    if (issued.kind === "in_app") return [{ kind: "line", text: issued.text }];
    return [{ kind: "line", text: approvalWords(raw?.locale).inApp }];
  },
};

// --- the messages ---------------------------------------------------------------------------------

/**
 * Outcomes whose text is only the brain's own line (STOP / UNLINK, the linking reply with its
 * sign-in link, "linked"): no agent ran, so there are no model words to check.
 */
const SERVER_LINES: ReadonlySet<TurnOutcomeWord> = new Set(["control", "unlinked", "linked"]);

const textMessages = (t: string): AppleMessage[] =>
  splitChannelText(t, APPLE_LIMITS.text).map((body) => ({ type: "text", body }));

/**
 * An answer's own list picker as text lines: each list's title and rows (a row's subtitle after a
 * dash); the "next steps" section is left off (its actions are pressed in the app).
 */
function pickerLines(m: AppleMessage, nextSteps: string): string {
  if (m.type !== "listPicker") return "";
  return m.listPicker.sections
    .filter((s) => s.title !== nextSteps)
    .map((s) =>
      [s.title, ...s.items.map((i) => `- ${i.title}${i.subtitle ? ` — ${i.subtitle}` : ""}`)].join(
        "\n",
      ),
    )
    .join("\n\n");
}

/**
 * The Apple messages for one reply. The agent's text and blocks between two server lines are one
 * answer: checked over the model's words, then drawn by the channel kit as text (its list picker
 * as lines). On an outcome whose text is the server's own, it goes as is. A drawn control set (the
 * approval's list picker) goes as the kit drew it.
 */
export function appleMessages(
  reply: Pick<ChannelReply<ApplePiece>, "outcome" | "out">,
  locale?: string | null,
): AppleMessage[] {
  const server = SERVER_LINES.has(reply.outcome);
  const nextSteps = CHANNEL_COPY[formLocale(locale)].nextSteps;
  const out: AppleMessage[] = [];
  let text = "";
  let blocks: ChannelBlock[] = [];
  const flush = () => {
    if (!text.trim() && !blocks.length) return;
    if (server) out.push(...textMessages(text));
    else {
      const answer = { text, blocks };
      const sent = heldReasons(answer).length ? channelHeldAnswer(locale) : answer;
      const form = channelForm("apple", sent, { locale });
      if (form.channel === "apple") {
        const body = form.messages
          .map((m) => (m.type === "text" ? m.body : pickerLines(m, nextSteps)))
          .filter(Boolean)
          .join("\n\n");
        out.push(...textMessages(body));
      }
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

// --- the webhook ----------------------------------------------------------------------------------

/**
 * The messaging service provider (channels/apple.ts; a fake in tests). It can only reply in the
 * conversation of the message being handled: it has no "start a conversation" call.
 */
export interface AppleMessagesProvider {
  reply(conversationId: string, message: AppleMessage): Promise<void>;
}

export interface AppleWebhookDeps {
  /** The MSP's webhook signing secret, or null when it isn't set (every request is then refused). */
  secret(): string | null;
  /** The provider, or null while none is chosen (ACA-2757): nothing is processed. */
  provider(): AppleMessagesProvider | null;
  /** Record a message id once; false when it was already seen. Throwing processes nothing. */
  firstSighting(messageId: string): Promise<boolean>;
  now(): number;
  /** The brain (channels/brain.ts `runChannelMessage` with the adapter and the linking ports). */
  run(event: AppleEvent): Promise<ChannelReply<ApplePiece>>;
}

export type AppleWebhookOutcome =
  | "unauthorized"
  | "too_large"
  | "not_a_message"
  | "stale"
  | "duplicate"
  | "not_configured"
  | TurnOutcomeWord;

export interface AppleWebhookResult {
  status: number;
  outcome: AppleWebhookOutcome;
  /** Messages sent back to the conversation. */
  sent: number;
}

/** One webhook request (the signature header and the raw body), answered as the rules above say. */
export async function handleAppleWebhook(
  deps: AppleWebhookDeps,
  req: { signature: string | null | undefined; body: string },
): Promise<AppleWebhookResult> {
  const done = (status: number, outcome: AppleWebhookOutcome, sent = 0) => ({
    status,
    outcome,
    sent,
  });
  if (req.body.length > APPLE_MAX_BODY) return done(413, "too_large");
  // ACA-2736: a secret reading the reserved "unset" is no secret, from whatever source it came.
  if (!verifyHmacSha256(presentSecret(deps.secret()) ?? "", req.body, req.signature))
    return done(401, "unauthorized");
  let body: unknown;
  try {
    body = JSON.parse(req.body);
  } catch {
    return done(200, "not_a_message");
  }
  const event = readAppleEvent(body);
  if (!event) return done(200, "not_a_message");
  if (replayVerdict(`apple:${event.id}`, event.sentAt, new Set(), deps.now()) !== "accept")
    return done(200, "stale");
  const provider = deps.provider();
  if (!provider) return done(200, "not_configured");
  const first = await deps.firstSighting(event.id).catch(() => false);
  if (!first) return done(200, "duplicate");
  const reply = await deps.run(event);
  let sent = 0;
  // Only ever the conversation the person opened and wrote in (Apple allows nothing else).
  for (const m of appleMessages(reply, event.locale)) {
    try {
      await provider.reply(event.sourceId, m);
      sent++;
    } catch {
      break;
    }
  }
  // ACA-2751: what went out, recorded as the linked person (priced 0 until an MSP is contracted).
  await meterReply(reply, sent, `apple:${event.id}`);
  return done(200, reply.outcome, sent);
}

// --- readiness ------------------------------------------------------------------------------------

/** The Apple webhook secret as read (raw: before the sentinel), and whether a provider is chosen. */
export interface AppleSecretsRead {
  webhookSecret: string | null | undefined;
  /** A messaging service provider is available here (a fake in tests and previews; ACA-2757). */
  provider: boolean;
}

/**
 * What an operator must set (or choose) before the Apple channel works here (names only, never a
 * value). No value, an empty one or the reserved `"unset"` (ACA-2736, lib/secret-sentinel.ts) is
 * missing. The academies' `ai.channels.apple` is not an input: a flag that is on never stands in
 * for the secret.
 */
export function appleMissingFrom(read: AppleSecretsRead): string[] {
  return [
    ...(presentSecret(read.webhookSecret) ? [] : ["AppleMessagesWebhookSecret"]),
    ...(read.provider ? [] : ["messaging service provider (ACA-2757)"]),
  ];
}

// --- a fake provider for tests --------------------------------------------------------------------

/** A provider that sends nowhere and keeps what it was asked to send (tests and previews). */
export function fakeAppleProvider(): AppleMessagesProvider & {
  sent: { conversationId: string; message: AppleMessage }[];
} {
  const sent: { conversationId: string; message: AppleMessage }[] = [];
  return {
    sent,
    async reply(conversationId, message) {
      sent.push({ conversationId, message });
    },
  };
}
