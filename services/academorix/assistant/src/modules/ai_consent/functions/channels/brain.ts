import type { ControlAction } from "../approvals/control-rule";
import type { IssueResult, RedeemResult } from "../approvals/redeem";
import type { ChatInFrame, ChatSession } from "../../../chat/functions/chat-dispatch.function";
import type { AcceptedApprovalSource } from "../security/approval-source";
import { LINK_FIRST, type AssistantChannel } from "../security/channel-rules";
import type { TurnSource } from "../security/turn-sources";
import {
  acceptInbound,
  approvalRequestOf,
  approvalSourceFor,
  channelLocale,
  isChatChannel,
  toSessionFrame,
  type AdapterChannel,
  type ApprovalRequest,
  type ChannelAdapter,
  CHANNEL_UNSUPPORTED,
  CHANNEL_UNSUPPORTED_CODE,
  type InboundMessage,
  type ReplyPart,
} from "./adapter";
import { STEP_UP_REQUIRED_CODE, type ReplyLocale } from "./link-rule";
import type { SendRecorder } from "./send-rule";

/*
 * ACA-2717 — the brain's routing, pure (the Encore side is channels/ports.ts and chat-agent.ts).
 *
 * In-app: `inAppInbound` puts every socket frame through the in-app adapter and the brain's checks
 * (channels/adapter.ts `acceptInbound`) before chat-dispatch.ts routes it to the caller's agent
 * session, exactly as before; `recordingEmit` records each turn's channel and outcome.
 *
 * A chat channel (`runChannelMessage`), one inbound message at a time, in this order:
 *   1. STOP / UNLINK first (consent-channels.ts `applyChannelControl`), never refused;
 *   2. the brain's checks: an identity in the message is refused, the channel's fields only;
 *   3. the person and the academy from the live channel link (ACA-2718, channels/link.ts), never
 *      from the message; an unknown sender gets the one linking reply (a sign-in link, or the
 *      "linked" line for the right 6-digit code typed back) and nothing else;
 *   4. a link idle for 12 hours carries nothing until the person steps up (a fresh sign-in link);
 *      then the link's message limits (ACA-2746 defaults), which also record its last use;
 *   5. THE gate (consent-channels.ts `channelDelivery`: the academy's ceiling, the person, the
 *      link, the consent, residency);
 *   6. the same agent session the app uses (chat-agent.ts `agentSession` with the channel), whose
 *      approval cards are bound to the channel and wait for a press recorded from its button; a
 *      yes also needs a step-up in the last ten minutes, and only then is the write session (the
 *      member's AuthData without the read-only mark) built for the resumed question;
 *   7. every reply part rendered by the adapter; the approval requests listed beside them, and
 *      (ACA-2751) the linked person's send recorder (`recordSend`), so the webhook records what its
 *      send cost against the link's person and academy (channels/send-rule.ts `meterReply`).
 *
 * ACA-2737, the ACA-2724 approval controls in a chat app with reply buttons (Telegram first; the
 * WhatsApp and Apple adapters reuse it): when the adapter draws controls (`renderControls`) and the
 * linked person's side issues them (`LinkedCaller.controls`), each approval request is drawn as a
 * stored set of three single-use ids (Approve, Change, Cancel), never the confirmation token. A
 * pressed key (`InboundPress`, from the provider's reply fields only) is, in order: peeked as the
 * person (reads only), and for Approve held for a step-up in the last ten minutes (the set stays
 * unused); then redeemed (the set's member, channel, sender and expiry; taken once; Approve
 * records the press on the confirmation, Change and Cancel drop it); then the paused question
 * resumes with the server's own token: Approve in the write session (`forWrite`), Change and
 * Cancel as a decline. Every refusal answers the set's fixed line. Typed text never reaches this.
 */

/** ACA-2737: the linked person's side of the ACA-2724 approval controls (channels/ports.ts). */
export interface ControlPorts {
  /** Draw and store the controls for one approval request sent to this sender. */
  issue(request: ApprovalRequest, senderId: string, locale: ReplyLocale): Promise<IssueResult>;
  /** The control a pressed id is, checked as the person (reads only), or null when it is not one. */
  peek(controlId: string, senderId: string): Promise<ControlAction | null>;
  /** Redeem a press as the person (approvals/store.ts `redeemApprovalControl`). */
  redeem(controlId: string, senderId: string, locale: ReplyLocale): Promise<RedeemResult>;
}

/** Content marks the adapter reported for a question (threat PI: no write on such a turn). */
export interface TurnExtras {
  untrusted?: readonly TurnSource[];
}

/** The agent session the brain drives (chat-agent.ts `agentSession`). */
export interface TurnSession {
  startTurn(f: ChatInFrame, signal: AbortSignal, extras?: TurnExtras): Promise<void>;
  resume: ChatSession["resume"];
  cancel: ChatSession["cancel"];
}

/** How a turn ended, as recorded with its channel (no content, no ids). */
export type TurnOutcomeWord =
  | "answered"
  | "paused"
  | "cancelled"
  | "refused"
  | "control"
  | "unlinked"
  | "linked"
  | "step_up"
  | "ignored";

export interface TurnRecord {
  channel: AdapterChannel;
  outcome: TurnOutcomeWord;
}

/** The outcome one reply part settles, or null for a part in the middle of a turn. */
export function partOutcome(part: ReplyPart): TurnOutcomeWord | null {
  switch (part.t) {
    case "done":
      return "answered";
    case "approval":
    case "ask":
    case "ui":
      return "paused";
    case "error":
      return part.code === "cancelled" ? "cancelled" : "refused";
    default:
      return null;
  }
}

/** The outcome the last settling part says, or null when none settled the turn. */
const lastOutcome = (parts: readonly ReplyPart[]): TurnOutcomeWord | null =>
  [...parts]
    .reverse()
    .map(partOutcome)
    .find((o) => o !== null) ?? null;

/** Every reply that settles a turn is recorded with its channel (ACA-2717: every turn). */
export function recordingEmit(
  channel: AdapterChannel,
  emit: (part: ReplyPart) => Promise<void>,
  record: (r: TurnRecord) => void,
): (part: ReplyPart) => Promise<void> {
  return async (part) => {
    const outcome = partOutcome(part);
    if (outcome) record({ channel, outcome });
    await emit(part);
  };
}

/**
 * The in-app socket's frames as the agent session reads them: each through the in-app adapter and
 * the brain's checks. A frame naming an identity is refused (an error frame, nothing else happens);
 * an unknown frame is left out, as chat-dispatch always ignored one.
 */
export async function* inAppInbound<In, Out>(
  adapter: ChannelAdapter<In, Out>,
  frames: AsyncIterable<In>,
  emit: (part: ReplyPart) => Promise<void>,
): AsyncGenerator<ChatInFrame> {
  if (adapter.channel !== "in_app") throw new Error("inAppInbound is for the in-app adapter");
  for await (const raw of frames) {
    const accepted = acceptInbound(adapter, raw);
    if (!accepted) continue;
    if (!accepted.ok) {
      await emit({ t: "error", code: accepted.code, message: accepted.message });
      continue;
    }
    const frame = toSessionFrame(accepted.message);
    if (frame) yield frame;
  }
}

// --- a chat channel -------------------------------------------------------------------------------

export type GateVerdict = { allowed: true } | { allowed: false; code: string; message: string };

/** The server's side for one linked person (channels/ports.ts `linkedCaller`). */
export interface LinkedCaller {
  /** The agent session for this person on this channel (chat-agent.ts `agentSession`). */
  session(emit: (part: ReplyPart) => Promise<void>): TurnSession;
  /** `ai.agent` for the person. */
  agentOn(): Promise<boolean>;
  /** THE gate (consent-channels.ts `channelDelivery`). */
  gate(): Promise<GateVerdict>;
  /** Record the person's press from the channel's button (confirmations.ts `pressConfirmation`). */
  press(token: string, source: AcceptedApprovalSource): Promise<boolean>;
  /**
   * ACA-2718: the step-up reply when this message must wait for one (`read`: the link has been idle
   * for 12 hours; `write`: an approval with no step-up in the last ten minutes), else null.
   */
  stepUp?(purpose: "read" | "write", locale: ReplyLocale): Promise<string | null>;
  /** ACA-2718: the link's message limits (counts this message and records the link's last use). */
  admit?(locale: ReplyLocale): Promise<GateVerdict>;
  /**
   * ACA-2718: the person's write session for an approved, stepped-up press (their AuthData without
   * the read-only mark), or null when it can't be had. Without it the read session resumes.
   * Bound to the pressed confirmation (its token): identity issues it only for a one-use grant
   * the assistant makes for that press (channels/write-grant.ts).
   */
  forWrite?(confirmationToken: string): Promise<LinkedCaller | null>;
  /** ACA-2737: the ACA-2724 approval controls for this person on this channel. */
  controls?: ControlPorts;
  /**
   * ACA-2751: record one reply's send cost, billed to this person in the link's academy (bound to
   * the AuthData the server-side link record gave, channels/ports.ts `linkedCaller`).
   */
  recordSend?: SendRecorder;
}

/** What an unlinked sender is answered (channels/link.ts `linkReply`). */
export interface UnlinkedReply {
  text: string;
  /** `linked`: the right code was typed back and the chat is now linked. */
  outcome: "unlinked" | "linked";
}

export interface ChannelPorts {
  /**
   * STOP / UNLINK (consent-channels.ts `applyChannelControl`), then a connect button's start code
   * (ACA-2748, channels/link.ts `startReply`): the one reply, or null. `locale` is the message's.
   */
  control(
    channel: AssistantChannel,
    senderId: string,
    text: string,
    locale?: ReplyLocale,
  ): Promise<string | null>;
  /** The person and academy of the sender's live link, or null (ACA-2718). Never the message. */
  resolve(channel: AssistantChannel, senderId: string): Promise<LinkedCaller | null>;
  /**
   * ACA-2718: the one reply to a sender with no live link: a sign-in link, or "linked" when the
   * message is the right 6-digit code. Without it the sender gets `LINK_FIRST`.
   */
  unlinked?(
    channel: AssistantChannel,
    senderId: string,
    text: string | null,
    locale: ReplyLocale,
  ): Promise<UnlinkedReply>;
  record?(r: TurnRecord): void;
}

export interface ChannelReply<Out> {
  outcome: TurnOutcomeWord;
  /** The adapter's outputs for this message, in order. */
  out: Out[];
  /** The approvals the person is asked for (each rendered by the adapter as a button). */
  approvals: ApprovalRequest[];
  /**
   * ACA-2751: records what sending this reply cost, as the sender's linked person (from the live
   * link, never the message); null when no linked person was read (nothing is recorded then).
   */
  recordSend?: SendRecorder | null;
}

export const AGENT_UNAVAILABLE_CODE = "assistant_ai_unavailable";
export const AGENT_UNAVAILABLE = "Academorix AI is not available right now";
export const APPROVAL_NOT_OPEN_CODE = "assistant_approval_not_open";
export const APPROVAL_NOT_OPEN = "This approval is no longer open. Ask again if you still want it.";
export const WRITE_SESSION_UNAVAILABLE_CODE = "assistant_channel_write_unavailable";
export const WRITE_SESSION_UNAVAILABLE =
  "That change can't be made from this chat right now. Make it in the Academorix app.";

const textOf = (m: InboundMessage | null): string | null =>
  m && (m.kind === "ask" || m.kind === "regenerate") && typeof m.text === "string" ? m.text : null;

/** The language to answer a chat message in (the adapter's hint, English otherwise). */
const localeOf = (m: InboundMessage): ReplyLocale =>
  m.kind === "ask" || m.kind === "regenerate" || m.kind === "press"
    ? channelLocale(m.locale)
    : "en";

/** One message from a chat channel, answered by the one brain. */
export async function runChannelMessage<In, Out>(
  adapter: ChannelAdapter<In, Out>,
  raw: In,
  ports: ChannelPorts,
  signal: AbortSignal = new AbortController().signal,
): Promise<ChannelReply<Out>> {
  const channel = adapter.channel;
  if (!isChatChannel(channel)) throw new Error("runChannelMessage is for chat channels");
  const parts: ReplyPart[] = [];
  /** ACA-2737: set once the sender is a linked person whose side issues approval controls. */
  let drawControls: ((req: ApprovalRequest) => Promise<IssueResult>) | null = null;
  /** ACA-2751: set once the sender's live link gave a person (their recorder, never the message's). */
  let payer: SendRecorder | null = null;
  const renderPart = async (p: ReplyPart): Promise<Out[]> => {
    const req = approvalRequestOf(p);
    if (req && drawControls && adapter.renderControls)
      return adapter.renderControls(await drawControls(req), raw);
    return adapter.render(p, raw);
  };
  const reply = async (outcome: TurnOutcomeWord): Promise<ChannelReply<Out>> => {
    ports.record?.({ channel, outcome });
    const out: Out[] = [];
    for (const p of parts) out.push(...(await renderPart(p)));
    return {
      outcome,
      out,
      approvals: parts.map(approvalRequestOf).filter((a): a is ApprovalRequest => a !== null),
      recordSend: payer,
    };
  };
  const say = (code: string, message: string) => {
    parts.push({ t: "error", code, message });
  };

  const senderId = adapter.sender?.(raw) ?? null;
  if (!senderId) return reply("ignored");

  // 1. STOP / UNLINK first, whatever else the message carries (a no is never refused).
  const parsed = adapter.parse(raw);
  const typed = textOf(parsed);
  if (typed !== null && parsed !== null) {
    const control = await ports.control(channel, senderId, typed, localeOf(parsed));
    if (control !== null) {
      parts.push({ t: "delta", text: control });
      return reply("control");
    }
  }

  // 2. The brain's checks on the adapter's message.
  const accepted = acceptInbound(adapter, raw);
  if (!accepted) return reply("ignored");
  if (!accepted.ok) {
    say(accepted.code, accepted.message);
    return reply("refused");
  }
  const m = accepted.message;

  // 3. Who: the live link only. An unknown sender gets the one linking reply.
  const locale = localeOf(m);
  const caller = await ports.resolve(channel, senderId);
  if (!caller) {
    if (!ports.unlinked) {
      parts.push({ t: "delta", text: LINK_FIRST });
      return reply("unlinked");
    }
    const r = await ports.unlinked(channel, senderId, textOf(m), locale);
    parts.push({ t: "delta", text: r.text });
    return reply(r.outcome);
  }
  // ACA-2751: every reply from here on goes to the linked person, and is billed to them.
  payer = caller.recordSend ?? null;

  // 4. Twelve idle hours: nothing until the person steps up. Then the link's limits.
  const idle = caller.stepUp ? await caller.stepUp("read", locale) : null;
  if (idle !== null) {
    say(STEP_UP_REQUIRED_CODE, idle);
    return reply("step_up");
  }
  if (caller.admit) {
    const admitted = await caller.admit(locale);
    if (!admitted.allowed) {
      say(admitted.code, admitted.message);
      return reply("refused");
    }
  }

  // 5. THE gate, then the agent switch.
  const gate = await caller.gate();
  if (!gate.allowed) {
    say(gate.code, gate.message);
    return reply("refused");
  }
  if (!(await caller.agentOn())) {
    say(AGENT_UNAVAILABLE_CODE, AGENT_UNAVAILABLE);
    return reply("refused");
  }

  // 6. The same agent session as the app, bound to this channel.
  const emit = async (part: ReplyPart) => {
    parts.push(part);
  };
  const session = caller.session(emit);
  const controls = caller.controls;
  if (controls) drawControls = (req) => controls.issue(req, senderId, locale);
  if (m.kind === "press") {
    // ACA-2737: a pressed ACA-2724 control (never typed text).
    if (!controls) {
      say(CHANNEL_UNSUPPORTED_CODE, CHANNEL_UNSUPPORTED);
      return reply("refused");
    }
    const id = m.controlId ?? "";
    // Approve waits for a step-up in the last ten minutes; the peek reads only, so the set stays
    // unused for the press after it.
    if (caller.stepUp && (await controls.peek(id, senderId)) === "approve") {
      const before = await caller.stepUp("write", locale);
      if (before !== null) {
        say(STEP_UP_REQUIRED_CODE, before);
        return reply("step_up");
      }
    }
    const r = await controls.redeem(id, senderId, locale);
    if (r.kind === "refused") {
      say(APPROVAL_NOT_OPEN_CODE, r.reply);
      return reply("refused");
    }
    parts.push({ t: "delta", text: r.reply });
    if (r.kind === "approved") {
      // The write runs in the person's write session, built only now for this press.
      const writer = caller.forWrite ? await caller.forWrite(r.token) : caller;
      if (!writer) {
        say(WRITE_SESSION_UNAVAILABLE_CODE, WRITE_SESSION_UNAVAILABLE);
        return reply("refused");
      }
      await (writer === caller ? session : writer.session(emit)).resume(
        { t: "approve", turnId: r.turnId, token: r.token },
        signal,
      );
    } else await session.resume({ t: "deny", turnId: r.turnId, token: r.token }, signal);
    return reply(lastOutcome(parts) ?? "answered");
  }
  const frame = toSessionFrame(m);
  if (!frame) return reply("ignored");
  switch (m.kind) {
    case "ask":
    case "regenerate":
      await session.startTurn(frame, signal, m.untrusted ? { untrusted: m.untrusted } : {});
      break;
    case "answer":
      await session.resume(frame, signal);
      break;
    case "approval": {
      if (!m.approved) {
        await session.resume(frame, signal);
        break;
      }
      // ACA-2718: a write waits for a step-up in the last ten minutes (nothing is pressed yet, so
      // the card stays open for the press after it).
      const before = caller.stepUp ? await caller.stepUp("write", locale) : null;
      if (before !== null) {
        say(STEP_UP_REQUIRED_CODE, before);
        return reply("step_up");
      }
      // Threat SA / RP: the button's press is recorded first; a token that is not this person's,
      // expired, or already pressed or used opens nothing.
      if (!(await caller.press(m.token ?? "", approvalSourceFor(channel)))) {
        say(APPROVAL_NOT_OPEN_CODE, APPROVAL_NOT_OPEN);
        return reply("refused");
      }
      // The write runs in the person's write session, built only now (the read session is marked
      // read-only and every service refuses it a write).
      const writer = caller.forWrite ? await caller.forWrite(m.token ?? "") : caller;
      if (!writer) {
        say(WRITE_SESSION_UNAVAILABLE_CODE, WRITE_SESSION_UNAVAILABLE);
        return reply("refused");
      }
      await (writer === caller ? session : writer.session(emit)).resume(frame, signal);
      break;
    }
    case "cancel":
      await session.cancel(m.turnId);
      break;
    case "ui_result":
      // Refused by `cleanInbound` on a chat channel; kept for the type's sake.
      return reply("ignored");
  }
  return reply(lastOutcome(parts) ?? "answered");
}
