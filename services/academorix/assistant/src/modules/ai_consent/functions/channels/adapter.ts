import type { AgentOutFrame, ApprovalPreview } from "../../../chat/functions/types.function";
import type { IssueResult } from "../approvals/redeem";
import type { ChatInFrame, ChatOutFrame } from "../../../chat/functions/chat-dispatch.function";
import type { ConfirmChannel } from "../../../chat/functions/confirm-rule.function";
import type { AcceptedApprovalSource } from "../security/approval-source";
import type { AssistantChannel } from "../security/channel-rules";
import { tenantArgumentPaths } from "../security/deputy-rules";
import type { TurnSource } from "../security/turn-sources";

/*
 * ACA-2717 — one assistant brain behind channel adapters. Pure: no Encore import.
 *
 *   inbound (a socket frame, a JSON-RPC message, a webhook)
 *     → adapter.parse            shapes only: what was said, pressed or answered
 *     → the brain                who: the session (in-app, MCP) or the channel link (a chat channel),
 *                                never the message; then the one agent (chat-agent.ts `agentSession`,
 *                                agent/turn.ts) or the tool engine (the MCP endpoints of mcp/) with the
 *                                one set of rules: tools, AI consent, the minors rule, residency,
 *                                redaction (the engine), approvals (confirmations.ts) and audit
 *     → reply parts + approval requests
 *     → adapter.render           shapes only: frames, JSON-RPC responses, provider messages
 *
 * An adapter translates and nothing else (AGENTS.md rule 5: persona and permissions come from the
 * server's answer). It never names a tenant, an academy, a scope, a person or a persona: the brain
 * refuses an inbound message carrying any of those (`identityPaths`), and copies only the fields
 * this file declares (`cleanInbound`), so an adapter can never widen what a caller may do. The
 * session's academy (AGENTS.md rule 10) or the channel link's is the only one a turn runs in.
 *
 * The in-app adapter (`inAppAdapter`) is the console / mobile Assistant socket; the MCP adapter is
 * channels/mcp-adapter.ts; WhatsApp, Telegram, email and Apple implement `ChannelAdapter` in their own
 * issues (ACA-2735, ACA-2737 to ACA-2739) and run through channels/brain.ts `runChannelMessage`.
 *
 * ACA-2737: a chat app with reply buttons draws a write's approval as the ACA-2724 controls
 * (Approve, Change, Cancel, each a server-issued single-use id, approvals/): the adapter's
 * `renderControls` draws the issued set, and a pressed key comes back as `InboundPress` with the
 * id the provider returned. The adapter never learns which control an id is; the brain redeems it
 * as the linked person.
 */

/** A surface whose turns the server-side agent answers (in-app or a chat channel). */
export type TurnChannel = "in_app" | AssistantChannel;

/** Every surface the brain answers on: the turn channels and MCP (the outside assistant's tools). */
export type AdapterChannel = TurnChannel | "mcp";

export const ADAPTER_CHANNELS: readonly AdapterChannel[] = [
  "in_app",
  "mcp",
  "whatsapp",
  "telegram",
  "email",
  "apple",
];

/** A chat channel: the person is known only through a live channel link (ACA-2718). */
export const isChatChannel = (c: AdapterChannel): c is AssistantChannel =>
  c !== "in_app" && c !== "mcp";

/**
 * The confirmation channel a turn's approval cards are bound to (confirm-rule.ts). In-app the token
 * goes only to the person's own app and its return IS the press (`chat`); on a chat channel the card
 * is a reply button, so the write also waits for a press recorded from that button
 * (`channelNeedsPress`, security/approval-source.ts).
 */
export function confirmChannelFor(c: TurnChannel): ConfirmChannel {
  return c === "in_app" ? "chat" : c;
}

/** The press source an approval must come from on this channel (a deny can come from anywhere). */
export function approvalSourceFor(c: TurnChannel): AcceptedApprovalSource {
  return c === "in_app" ? "in_app_press" : "channel_button";
}

/** How an adapter says a person approved or declined (typed text never approves). */
export type InboundApprovalVia = "in_app_press" | "channel_button" | "channel_text";

/** Content in a message that someone other than the person wrote (threat PI). */
export type UntrustedSource = Extract<
  TurnSource,
  "inbound_forwarded" | "email_body" | "third_party_text"
>;

const UNTRUSTED_SOURCES: readonly UntrustedSource[] = [
  "inbound_forwarded",
  "email_body",
  "third_party_text",
];

/** The page a question was asked on (in-app only: the screen, never who or which academy). */
export interface InboundPage {
  route?: string;
  kind?: string | null;
  recordId?: string | null;
  uiActions?: string[];
  app?: string;
}

/** A question (or a regenerate of the last one). */
export interface InboundStart {
  kind: "ask" | "regenerate";
  /** 2 = the agent protocol; 1 = the single-answer protocol (in-app clients without `v`). */
  protocol: 1 | 2;
  text?: string;
  locale?: string;
  /** In-app only: the client-kept conversation (guarded by the server). */
  history?: { role: string; text: string }[];
  page?: InboundPage;
  /** In-app only: "web" for the no-record web mode. */
  mode?: string;
  /** In-app only: file ids the person uploaded for the assistant. */
  attachments?: string[];
  threadId?: string | null;
  /** Content someone else wrote (a forwarded message, an email body): the turn gets no write. */
  untrusted?: UntrustedSource[];
}

export interface InboundAnswer {
  kind: "answer";
  turnId?: string;
  askId?: string;
  values?: string[];
  text?: string;
  skip?: boolean;
}

export interface InboundApproval {
  kind: "approval";
  turnId?: string;
  token?: string;
  approved: boolean;
  via: InboundApprovalVia;
}

/**
 * ACA-2737: a press of one of the ACA-2724 approval controls (a chat app's reply button, key or
 * list item). `controlId` is the id the provider returned for the pressed control, never typed
 * text; whether it approves, changes or cancels is the server's stored set's answer, never the
 * adapter's.
 */
export interface InboundPress {
  kind: "press";
  controlId?: string;
  via: InboundApprovalVia;
  /** The provider's language hint for the reply. */
  locale?: string;
}

export interface InboundUiResult {
  kind: "ui_result";
  turnId?: string;
  uiId?: string;
  status?: string;
  uiActions?: string[];
}

export interface InboundCancel {
  kind: "cancel";
  turnId?: string;
}

/** What an adapter hands the brain: what was said, pressed or answered. Never who or where. */
export type InboundMessage =
  | InboundStart
  | InboundAnswer
  | InboundApproval
  | InboundPress
  | InboundUiResult
  | InboundCancel;

/**
 * The brain's reply vocabulary: the agent's frames (agent/types.ts `AgentOutFrame`: thread, step,
 * ask, approval, ui, delta, blocks, done, error). The in-app adapter sends them as they are; a chat
 * channel adapter renders text, buttons and lists from them.
 */
export type ReplyPart = AgentOutFrame;

/** An approval the person is asked for (rendered as the in-app card or a channel button). */
export interface ApprovalRequest {
  turnId: string;
  /** The server's single-use id: a button payload, never text the model saw. */
  token: string;
  tool: string;
  preview: ApprovalPreview;
  expiresAt: string;
}

/** The approval request a reply part carries, or null. */
export function approvalRequestOf(part: ReplyPart): ApprovalRequest | null {
  if (part.t !== "approval" || !part.turnId || !part.token || !part.tool || !part.preview)
    return null;
  return {
    turnId: part.turnId,
    token: part.token,
    tool: part.tool,
    preview: part.preview,
    expiresAt: part.expiresAt ?? "",
  };
}

/**
 * One surface's translation layer. `parse` turns the surface's raw input into the brain's message
 * (null = not a message the brain answers, e.g. a delivery receipt); `render` turns one reply part
 * into the surface's outputs (`raw` is the input it answers, for a JSON-RPC id or a reply-to; null
 * while a streamed turn sends on its own).
 * `sender` (chat channels only) is the provider's sender id: the brain looks up the live link with
 * it and never uses it for anything else.
 */
export interface ChannelAdapter<In, Out, Msg = InboundMessage, Part = ReplyPart> {
  readonly channel: AdapterChannel;
  sender?(raw: In): string | null;
  parse(raw: In): Msg | null;
  render(part: Part, raw: In | null): Out[];
  /**
   * ACA-2737 (chat apps with reply buttons): the ACA-2724 controls the server issued for one
   * approval request (`kind: "controls"`), or the "approve in the app" line it answered instead.
   * Without it (or without the caller's control ports) the approval part goes through `render`.
   */
  renderControls?(issued: IssueResult, raw: In | null): Out[];
}

// --- identity: never from an adapter --------------------------------------------------------------

/**
 * Keys that would choose a person, a persona or permissions. Normalised like deputy-rules' tenant
 * keys (lower case; `_`, `-`, `.` and spaces removed). `role` alone is left out: a history entry's
 * `role` is "user" | "assistant".
 */
const PERSONA_KEYS: ReadonlySet<string> = new Set([
  "persona",
  "personas",
  "personakey",
  "roles",
  "rolekey",
  "grants",
  "permissions",
  "permission",
  "profile",
  "audience",
  "audiences",
  "user",
  "userid",
  "member",
  "memberid",
  "person",
  "personid",
  "actor",
  "actorid",
  "authdata",
  "auth",
  "session",
  "sessionid",
  "impersonate",
  "actas",
  "onbehalfof",
  "staff",
  "owner",
  "admin",
]);

const normaliseKey = (k: string): string => k.toLowerCase().replace(/[_.\s-]/g, "");

function personaPaths(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((x) => personaPaths(x, `${path}[]`));
  if (typeof value !== "object" || value === null) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    const at = path ? `${path}.${k}` : k;
    if (PERSONA_KEYS.has(normaliseKey(k))) out.push(at);
    out.push(...personaPaths(v, at));
  }
  return out;
}

/**
 * Every path (at any depth) in an adapter's message that names a tenant, an academy, a scope, a
 * person, a persona or permissions. The brain refuses a message with any (threat TI).
 */
export function identityPaths(message: unknown): string[] {
  return [...new Set([...tenantArgumentPaths(message), ...personaPaths(message)])];
}

export const IDENTITY_REFUSED_CODE = "assistant_channel_identity_refused";
export const IDENTITY_REFUSED =
  "This message can't choose an academy, a person or a role: the Assistant answers for the signed-in or linked person only.";
export const APPROVAL_SOURCE_REFUSED_CODE = "assistant_approval_source_refused";
export const APPROVAL_SOURCE_REFUSED =
  "A typed reply never approves a change. Use the Approve button on the card.";
export const CHANNEL_UNSUPPORTED_CODE = "assistant_channel_unsupported";
export const CHANNEL_UNSUPPORTED = "That isn't available in this chat.";

export type Accepted =
  | { ok: true; message: InboundMessage }
  | { ok: false; code: string; message: string };

// --- the copy the brain keeps ---------------------------------------------------------------------

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const strOrNull = (v: unknown): string | null | undefined =>
  v === null ? null : typeof v === "string" ? v : undefined;
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.map((x) => String(x)) : undefined;

/** Defined fields only (an absent field stays absent, as the in-app frames always had it). */
function defined<T extends object>(o: T): T {
  const out = { ...o };
  for (const [k, v] of Object.entries(out)) if (v === undefined) Reflect.deleteProperty(out, k);
  return out;
}

const ASSISTANT_LOCALES = ["en", "ar", "ru"] as const;

/** A chat channel's locale: a supported language or English (a provider's hint is never an error). */
export function channelLocale(v: unknown): "en" | "ar" | "ru" {
  const two = typeof v === "string" ? v.slice(0, 2).toLowerCase() : "";
  return ASSISTANT_LOCALES.find((l) => l === two) ?? "en";
}

function cleanPage(p: unknown): InboundPage | undefined {
  if (typeof p !== "object" || p === null) return undefined;
  const page: Record<string, unknown> = { ...p };
  return defined<InboundPage>({
    route: str(page.route),
    kind: strOrNull(page.kind),
    recordId: strOrNull(page.recordId),
    uiActions: strings(page.uiActions),
    app: str(page.app),
  });
}

function cleanHistory(h: unknown): { role: string; text: string }[] | undefined {
  if (!Array.isArray(h)) return undefined;
  return h.map((e) => {
    const entry: Record<string, unknown> = typeof e === "object" && e !== null ? { ...e } : {};
    return {
      role: String(entry.role ?? ""),
      text: typeof entry.text === "string" ? entry.text : "",
    };
  });
}

const cleanUntrusted = (v: unknown): UntrustedSource[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const kept = UNTRUSTED_SOURCES.filter((s) => v.includes(s));
  return kept.length ? kept : undefined;
};

/**
 * The brain's own copy of an adapter's message, with only the fields this file declares. On a chat
 * channel the in-app-only parts are dropped (the page, a client-kept history, attachments, the web
 * mode: a channel message carries what the person typed and nothing that could stand in for the
 * server's own state), the protocol is the agent's and the locale falls back to English. A UI result
 * (the in-app screen's status word) and an approval typed as text are refused there.
 */
export function cleanInbound(channel: TurnChannel, m: InboundMessage): Accepted {
  const chat = channel !== "in_app";
  switch (m.kind) {
    case "ask":
    case "regenerate":
      return {
        ok: true,
        message: defined<InboundStart>({
          kind: m.kind,
          protocol: chat ? 2 : m.protocol === 2 ? 2 : 1,
          text: str(m.text),
          locale: chat ? channelLocale(m.locale) : str(m.locale),
          history: chat ? undefined : cleanHistory(m.history),
          page: chat ? undefined : cleanPage(m.page),
          mode: chat ? undefined : str(m.mode),
          attachments: chat ? undefined : strings(m.attachments),
          threadId: strOrNull(m.threadId),
          untrusted: cleanUntrusted(m.untrusted),
        }),
      };
    case "answer":
      return {
        ok: true,
        message: defined<InboundAnswer>({
          kind: "answer",
          turnId: str(m.turnId),
          askId: str(m.askId),
          values: strings(m.values),
          text: str(m.text),
          skip: m.skip === true ? true : undefined,
        }),
      };
    case "approval": {
      // Threat SA: a yes counts only from the control the model can't operate on this channel.
      if (m.approved === true && m.via !== approvalSourceFor(channel))
        return { ok: false, code: APPROVAL_SOURCE_REFUSED_CODE, message: APPROVAL_SOURCE_REFUSED };
      return {
        ok: true,
        message: defined<InboundApproval>({
          kind: "approval",
          turnId: str(m.turnId),
          token: str(m.token),
          approved: m.approved === true,
          via: m.via,
        }),
      };
    }
    case "press":
      // ACA-2737: approval controls live in chat apps only (the in-app card is its own press).
      if (!chat) return { ok: false, code: CHANNEL_UNSUPPORTED_CODE, message: CHANNEL_UNSUPPORTED };
      // Threat SA: a press counts only from the channel's own reply type, never typed text.
      if (m.via !== approvalSourceFor(channel))
        return { ok: false, code: APPROVAL_SOURCE_REFUSED_CODE, message: APPROVAL_SOURCE_REFUSED };
      return {
        ok: true,
        message: defined<InboundPress>({
          kind: "press",
          controlId: str(m.controlId),
          via: m.via,
          locale: channelLocale(m.locale),
        }),
      };
    case "ui_result":
      if (chat) return { ok: false, code: CHANNEL_UNSUPPORTED_CODE, message: CHANNEL_UNSUPPORTED };
      return {
        ok: true,
        message: defined<InboundUiResult>({
          kind: "ui_result",
          turnId: str(m.turnId),
          uiId: str(m.uiId),
          status: str(m.status),
          uiActions: strings(m.uiActions),
        }),
      };
    case "cancel":
      return {
        ok: true,
        message: defined<InboundCancel>({ kind: "cancel", turnId: str(m.turnId) }),
      };
    default:
      return { ok: false, code: CHANNEL_UNSUPPORTED_CODE, message: CHANNEL_UNSUPPORTED };
  }
}

/**
 * An adapter's message as the brain accepts it: refused when it names an identity, or when its
 * channel can't carry it; otherwise the brain's own copy. Null when the adapter found nothing to
 * answer.
 */
export function acceptInbound<In, Out>(adapter: ChannelAdapter<In, Out>, raw: In): Accepted | null {
  const channel = adapter.channel;
  // MCP's messages are the tool engine's (channels/mcp-adapter.ts), never a turn.
  if (channel === "mcp") throw new Error("acceptInbound is for turn channels");
  const m = adapter.parse(raw);
  if (!m) return null;
  if (identityPaths(m).length)
    return { ok: false, code: IDENTITY_REFUSED_CODE, message: IDENTITY_REFUSED };
  return cleanInbound(channel, m);
}

/**
 * The brain's message as the agent session reads it (chat-dispatch.ts `ChatInFrame`). Null for a
 * control press (ACA-2737): the brain redeems it first and resumes with the server's own token.
 */
export function toSessionFrame(m: InboundMessage): ChatInFrame | null {
  switch (m.kind) {
    case "press":
      return null;
    case "ask":
    case "regenerate":
      return defined<ChatInFrame>({
        t: m.kind,
        v: m.protocol === 2 ? 2 : undefined,
        question: m.text,
        history: m.history,
        context: m.page
          ? defined<NonNullable<ChatInFrame["context"]>>({
              route: m.page.route,
              kind: m.page.kind,
              recordId: m.page.recordId,
              uiActions: m.page.uiActions,
              app: m.page.app,
            })
          : undefined,
        locale: m.locale,
        mode: m.mode,
        attachments: m.attachments,
        threadId: m.threadId,
      });
    case "answer":
      return defined<ChatInFrame>({
        t: "answer",
        turnId: m.turnId,
        askId: m.askId,
        values: m.values,
        text: m.text,
        skip: m.skip,
      });
    case "approval":
      return defined<ChatInFrame>({
        t: m.approved ? "approve" : "deny",
        turnId: m.turnId,
        token: m.token,
      });
    case "ui_result":
      return defined<ChatInFrame>({
        t: "uiResult",
        turnId: m.turnId,
        uiId: m.uiId,
        status: m.status,
        uiActions: m.uiActions,
      });
    case "cancel":
      return defined<ChatInFrame>({ t: "cancel", turnId: m.turnId });
  }
}

// --- the in-app adapter ---------------------------------------------------------------------------

/**
 * The console / mobile Assistant socket (`/assistant/chat`): its frames already are the brain's
 * shapes, so parsing copies the declared fields (anything else a client sends is left out: a
 * tenant, an academy or a persona in a frame is simply never read) and rendering sends each part as
 * it is. The press on the approval card is the token's return (`in_app_press`).
 */
export const inAppAdapter: ChannelAdapter<ChatInFrame, ChatOutFrame> = {
  channel: "in_app",
  parse(f) {
    if (typeof f !== "object" || f === null) return null;
    const frame: Record<string, unknown> = { ...f };
    const t = frame.t;
    if (t === "ask" || t === "regenerate")
      return defined<InboundStart>({
        kind: t,
        protocol: frame.v === 2 ? 2 : 1,
        text: str(frame.question),
        locale: str(frame.locale),
        history: cleanHistory(frame.history),
        page: cleanPage(frame.context),
        mode: str(frame.mode),
        attachments: strings(frame.attachments),
        threadId: strOrNull(frame.threadId),
      });
    if (t === "answer")
      return defined<InboundAnswer>({
        kind: "answer",
        turnId: str(frame.turnId),
        askId: str(frame.askId),
        values: strings(frame.values),
        text: str(frame.text),
        skip: frame.skip === true ? true : undefined,
      });
    if (t === "approve" || t === "deny")
      return defined<InboundApproval>({
        kind: "approval",
        turnId: str(frame.turnId),
        token: str(frame.token),
        approved: t === "approve",
        via: "in_app_press",
      });
    if (t === "uiResult")
      return defined<InboundUiResult>({
        kind: "ui_result",
        turnId: str(frame.turnId),
        uiId: str(frame.uiId),
        status: str(frame.status),
        uiActions: strings(frame.uiActions),
      });
    if (t === "cancel")
      return defined<InboundCancel>({ kind: "cancel", turnId: str(frame.turnId) });
    return null;
  },
  render: (part) => [part],
};
