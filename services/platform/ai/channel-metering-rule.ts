/*
 * Metering for every channel and outside assistant (ACA-2751), the pure part: no database, no
 * Encore, so every rule is tested on its own (channel-metering-rule.test.ts).
 *
 *   - Which channel a model call served (`AI_USAGE_CHANNELS`): in the app, a chat app (WhatsApp,
 *     Telegram, email, Apple Messages) or the morning brief. The calling service names it on
 *     `ai.generate` / `ai.step` (internal endpoints only, never a client); nothing else about the
 *     call changes: the same gate, the same credits, the same caps and the same platform budget
 *     check as in the app (api.ts `admit`, budget.ts).
 *   - Outside-assistant MCP calls (Claude, ChatGPT, Cursor, Codex …) are COUNTED, never charged: the
 *     model runs on the person's own plan with that app, so no credit, hold, cap or platform spend.
 *     One counter per (member, app, month), how many calls ran and how many were refused.
 *   - What sending on a channel costs the platform (Meta's per-message fee, the email provider),
 *     per academy: priced here from `CHANNEL_PRICES` at the moment of sending, stored in integer
 *     micro-US$ (sub-cent fees stay exact, like `ai_usage.cost_micros`, ADR 0038) and shown as
 *     integer minor units (US cents) through `microsToMinor`.
 *
 * Every view is numbers, channel words and app names: never a message, a question, a tool's
 * arguments or output, a phone number or an address.
 */

/** Where a metered model call came from. `in_app` is the console / app chat and every other in-app use. */
export type AiUsageChannel = "in_app" | "whatsapp" | "telegram" | "email" | "apple" | "brief";
export const AI_USAGE_CHANNELS: readonly AiUsageChannel[] = [
  "in_app",
  "whatsapp",
  "telegram",
  "email",
  "apple",
  "brief",
];

/** The channels a message is sent on (and so can cost money); the brief goes out by email. */
export type AiMessageChannel = "whatsapp" | "telegram" | "email" | "apple";
export const AI_MESSAGE_CHANNELS: readonly AiMessageChannel[] = [
  "whatsapp",
  "telegram",
  "email",
  "apple",
];

const USAGE = new Set<string>(AI_USAGE_CHANNELS);
const MESSAGE = new Set<string>(AI_MESSAGE_CHANNELS);

export const isAiUsageChannel = (v: unknown): v is AiUsageChannel =>
  typeof v === "string" && USAGE.has(v);

export const isAiMessageChannel = (v: unknown): v is AiMessageChannel =>
  typeof v === "string" && MESSAGE.has(v);

/**
 * The channel a request names: absent (undefined, null or "") is the app; anything else must be
 * one of the words, or the call is refused (`null` here) before anything is spent. Never guessed.
 */
export function usageChannelOf(v: unknown): AiUsageChannel | null {
  if (v === undefined || v === null || v === "") return "in_app";
  return isAiUsageChannel(v) ? v : null;
}

export const CHANNEL_INVALID = "channel must be in_app, whatsapp, telegram, email, apple or brief";

// --- what a sent message costs ---------------------------------------------------------------

/**
 * The kinds of message each channel sends, as the provider bills them:
 *   whatsapp  `session` a reply, list or buttons inside the 24-hour window the person opened
 *             (Meta charges nothing for these), `utility_template` the approved UTILITY template
 *             that reaches the person outside the window (Meta charges per delivered template)
 *   telegram  `message` (the Bot API charges nothing)
 *   email     `message` (the email provider's per-message price)
 *   apple     `message` (Apple charges nothing; no messaging provider is contracted yet, owner step
 *             ACA-2757; its price goes here with a new version when one is)
 */
export type AiMessageKind = "session" | "utility_template" | "message";
export const CHANNEL_MESSAGE_KINDS: Readonly<Record<AiMessageChannel, readonly AiMessageKind[]>> = {
  whatsapp: ["session", "utility_template"],
  telegram: ["message"],
  email: ["message"],
  apple: ["message"],
};

/**
 * The price table messages are recorded with. Each row carries the version it was priced with, so
 * changing a figure means a new version (an old row never changes). Integer micro-US$ per message
 * (1,000,000 = US$1):
 *   - WhatsApp utility template: Meta's list price for the United Arab Emirates, the assistant
 *     number's market (per-message pricing from 1 July 2025: US$0.0157). Replace it with the rate on
 *     the owner's Meta invoice, under a new version, when that differs.
 *   - WhatsApp session messages: 0 (service messages and utility templates inside an open window
 *     are free).
 *   - Email: Amazon SES, US$0.10 per 1,000 messages.
 *   - Telegram and Apple: 0.
 */
export const CHANNEL_PRICE_VERSION = "2026-11-30";

export const CHANNEL_PRICES: Readonly<
  Record<AiMessageChannel, Readonly<Partial<Record<AiMessageKind, number>>>>
> = {
  whatsapp: { session: 0, utility_template: 15_700 },
  telegram: { message: 0 },
  email: { message: 100 },
  apple: { message: 0 },
};

/** Whether `kind` is a kind `channel` sends. */
export function isMessageKind(channel: AiMessageChannel, kind: unknown): kind is AiMessageKind {
  return typeof kind === "string" && CHANNEL_MESSAGE_KINDS[channel].some((k) => k === kind);
}

/** At most this many messages in one recorded send (an answer split into parts, a list). */
export const MAX_MESSAGES_PER_SEND = 20;

/** One send's cost in micro-US$: whole messages × the price of that kind (never negative). */
export function messageCostMicros(
  channel: AiMessageChannel,
  kind: AiMessageKind,
  messages: number,
): number {
  const each = CHANNEL_PRICES[channel][kind] ?? 0;
  const n = Math.max(0, Math.min(MAX_MESSAGES_PER_SEND, Math.trunc(messages)));
  return each * n;
}

/** Micro-US$ → US cents, rounded half up: the minor units every money figure is shown in. */
export const microsToMinor = (micros: number): number =>
  micros > 0 ? Math.floor((Math.trunc(micros) + 5_000) / 10_000) : 0;

/** The currency message costs are recorded in (the providers bill the platform in US dollars). */
export const CHANNEL_COST_CURRENCY = "USD";

/**
 * How an assistant reply went out on a chat app, as the sender reports it (notifications'
 * `sendAssistantReply`: `session` inside the window, `template` outside it, `none` when nothing
 * was sent) → the kind it is billed as, or null when nothing was sent and nothing is recorded.
 */
export function sentKindOf(
  channel: AiMessageChannel,
  mode: "session" | "template" | "none",
): AiMessageKind | null {
  if (mode === "none") return null;
  if (channel === "whatsapp") return mode === "template" ? "utility_template" : "session";
  return "message";
}

/** A provider message id or our own run id, as the idempotency key of one recorded send. */
export function cleanRefId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length >= 1 && s.length <= 200 && /^[\x21-\x7e]+$/.test(s) ? s : null;
}

// --- outside assistants (MCP) -------------------------------------------------------------------

/** The counter's key when a call came on the person's own pasted token (no app named). */
export const PERSONAL_TOKEN_CLIENT = "personal_token";

export type OutsideCallOutcome = "ok" | "refused";

/**
 * An outside app as the counter keeps it: the client id the grant names (≤ 200 printable
 * characters; anything else counts under the personal token, never as a made-up app) and the
 * app's public name when the grant carries one (≤ 80 characters, one line).
 */
export function outsideClientOf(
  clientId: string | null | undefined,
  clientName: string | null | undefined,
): { clientId: string; clientName: string | null } {
  const id = cleanRefId(clientId) ?? PERSONAL_TOKEN_CLIENT;
  const raw = typeof clientName === "string" ? clientName.replace(/\s+/g, " ").trim() : "";
  const name = raw && id !== PERSONAL_TOKEN_CLIENT ? raw.slice(0, 80) : null;
  return { clientId: id, clientName: name };
}

// --- the views (folded from rows the service reads) --------------------------------------------

/** One member's answered model rows on one channel this month, added up (ai_usage). */
export interface ChannelUsageRow {
  channel: string;
  userId: string;
  /** The rows' credits (token pricing). */
  credits: number;
  /** Questions: one-shot calls and questions' first steps (each one credit in legacy mode). */
  questions: number;
}

export interface ChannelUsageLine {
  channel: AiUsageChannel;
  /** Questions answered there (a one-shot call or a question's first step). */
  questions: number;
  credits: number;
  /** Distinct members (academy view only; 0 in the person's own). */
  members: number;
}

/**
 * Rows → one line per channel with any use, in the order of `AI_USAGE_CHANNELS`. A row whose
 * channel is no longer a known word (never written today) counts as the app's, so a total never
 * loses credits. In legacy mode (`tokenPriced` off) each question is one credit.
 */
export function channelUsageLines(
  rows: readonly ChannelUsageRow[],
  opts: { tokenPriced: boolean; countMembers: boolean },
): ChannelUsageLine[] {
  const by = new Map<AiUsageChannel, { questions: number; credits: number; users: Set<string> }>();
  for (const r of rows) {
    const channel = isAiUsageChannel(r.channel) ? r.channel : "in_app";
    const line = by.get(channel) ?? { questions: 0, credits: 0, users: new Set<string>() };
    const questions = Math.max(0, Math.trunc(r.questions));
    line.questions += questions;
    line.credits += opts.tokenPriced ? Math.max(0, Math.trunc(r.credits)) : questions;
    line.users.add(r.userId);
    by.set(channel, line);
  }
  return AI_USAGE_CHANNELS.filter((c) => by.has(c)).map((channel) => {
    const l = by.get(channel) ?? { questions: 0, credits: 0, users: new Set<string>() };
    return {
      channel,
      questions: l.questions,
      credits: l.credits,
      members: opts.countMembers ? l.users.size : 0,
    };
  });
}

/** One outside-call counter row (ai_outside_calls, this month). */
export interface OutsideCallRow {
  userId: string;
  clientId: string;
  clientName: string | null;
  calls: number;
  refused: number;
}

export interface OutsideCallLine {
  clientId: string;
  /** The app's public name, else null (the view shows the id or "Personal token"). */
  clientName: string | null;
  calls: number;
  refused: number;
  /** Distinct members (academy view only; 0 in the person's own). */
  members: number;
}

export interface OutsideCallsView {
  /** Calls that ran, all apps together. */
  calls: number;
  refused: number;
  byClient: OutsideCallLine[];
}

/** Counter rows → totals and one line per app, most calls first. Counted only: no credit, ever. */
export function outsideCallsView(
  rows: readonly OutsideCallRow[],
  opts: { countMembers: boolean },
): OutsideCallsView {
  const by = new Map<
    string,
    { clientName: string | null; calls: number; refused: number; users: Set<string> }
  >();
  for (const r of rows) {
    const line = by.get(r.clientId) ?? {
      clientName: null,
      calls: 0,
      refused: 0,
      users: new Set<string>(),
    };
    line.clientName = line.clientName ?? r.clientName;
    line.calls += Math.max(0, Math.trunc(r.calls));
    line.refused += Math.max(0, Math.trunc(r.refused));
    line.users.add(r.userId);
    by.set(r.clientId, line);
  }
  const byClient = [...by]
    .map(([clientId, l]) => ({
      clientId,
      clientName: l.clientName,
      calls: l.calls,
      refused: l.refused,
      members: opts.countMembers ? l.users.size : 0,
    }))
    .sort((x, y) => y.calls - x.calls || x.clientId.localeCompare(y.clientId));
  return {
    calls: byClient.reduce((n, l) => n + l.calls, 0),
    refused: byClient.reduce((n, l) => n + l.refused, 0),
    byClient,
  };
}

/** One recorded send (ai_channel_costs, this month). */
export interface ChannelCostRow {
  channel: string;
  kind: string;
  messages: number;
  costMicros: number;
}

export interface ChannelCostLine {
  channel: AiMessageChannel;
  kind: AiMessageKind;
  messages: number;
  /** US cents, rounded half up from the exact micro-US$ total. */
  amountMinor: number;
}

export interface ChannelCostsView {
  /** Always `CHANNEL_COST_CURRENCY`. */
  currency: string;
  /** All channels together, US cents (rounded once from the exact total). */
  totalMinor: number;
  lines: ChannelCostLine[];
}

/** Recorded sends → one line per (channel, kind), in channel order; unknown words are dropped. */
export function channelCostsView(rows: readonly ChannelCostRow[]): ChannelCostsView {
  const by = new Map<string, { messages: number; micros: number }>();
  let total = 0;
  for (const r of rows) {
    if (!isAiMessageChannel(r.channel) || !isMessageKind(r.channel, r.kind)) continue;
    const key = `${r.channel}\u0000${r.kind}`;
    const line = by.get(key) ?? { messages: 0, micros: 0 };
    const micros = Math.max(0, Math.trunc(r.costMicros));
    line.messages += Math.max(0, Math.trunc(r.messages));
    line.micros += micros;
    total += micros;
    by.set(key, line);
  }
  const lines: ChannelCostLine[] = [];
  for (const channel of AI_MESSAGE_CHANNELS)
    for (const kind of CHANNEL_MESSAGE_KINDS[channel]) {
      const l = by.get(`${channel}\u0000${kind}`);
      if (l)
        lines.push({ channel, kind, messages: l.messages, amountMinor: microsToMinor(l.micros) });
    }
  return { currency: CHANNEL_COST_CURRENCY, totalMinor: microsToMinor(total), lines };
}
