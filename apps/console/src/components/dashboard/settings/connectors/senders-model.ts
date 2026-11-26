/*
 * The pure half of "own senders" (R1-61): the state of each sender the academy can own — its
 * WhatsApp number and templates, its SMS sender ID, its email sending domain — read only from
 * what the server returns, plus what the academy must do next. Nothing here invents a value.
 */

/** The states a sender is in, in the words the screens use. Paused is the provider's hold, not a
 * rejection. */
export type SenderState = "not_set_up" | "pending" | "verified" | "paused" | "rejected";

export type SenderChannel = "whatsapp" | "sms" | "email";

/** Meta's approval state for one template language (mirrors `WhatsAppTemplateStatus`). */
export type TemplateStatus =
  | "APPROVED"
  | "PENDING"
  | "REJECTED"
  | "PAUSED"
  | "DISABLED"
  | "MISSING";

export interface TemplateLanguage {
  language: string;
  status: TemplateStatus;
}

export interface SenderSummary {
  state: SenderState;
  /** The provider's reason as returned; null when the server gave none. */
  reason: string | null;
  /** i18n key of the one thing the academy does next. */
  nextKey: string;
}

const nextKey = (channel: SenderChannel, state: SenderState) =>
  `console.senders.next.${channel}.${state}`;

/** One template language's state, folded onto the four sender states. */
export function templateState(status: TemplateStatus): SenderState {
  switch (status) {
    case "APPROVED":
      return "verified";
    case "PENDING":
      return "pending";
    case "PAUSED":
    case "DISABLED":
      return "paused";
    case "REJECTED":
      return "rejected";
    default:
      return "not_set_up";
  }
}

const TEMPLATE_ORDER: Record<SenderState, number> = {
  rejected: 0,
  paused: 1,
  not_set_up: 2,
  pending: 3,
  verified: 4,
};

/** Rows to list: what needs the academy first, then by language code. */
export function templateRows(languages: readonly TemplateLanguage[]): TemplateLanguage[] {
  return [...languages].sort(
    (a, b) =>
      TEMPLATE_ORDER[templateState(a.status)] - TEMPLATE_ORDER[templateState(b.status)] ||
      a.language.localeCompare(b.language),
  );
}

/** WhatsApp: the channel's readiness and the approval of every template language. */
export function whatsappSummary(
  channelReady: boolean,
  languages: readonly TemplateLanguage[],
): SenderSummary {
  const states = languages.map((l) => templateState(l.status));
  let state: SenderState;
  if (states.includes("rejected")) state = "rejected";
  else if (states.includes("paused")) state = "paused";
  else if (!channelReady && !states.includes("verified")) state = "not_set_up";
  else if (states.length === 0) state = channelReady ? "verified" : "not_set_up";
  else if (states.includes("not_set_up")) state = channelReady ? "pending" : "not_set_up";
  else if (states.includes("pending")) state = "pending";
  else state = channelReady ? "verified" : "pending";
  return { state, reason: null, nextKey: nextKey("whatsapp", state) };
}

export interface SmsSenderInput {
  provider: string | null;
  sender: string | null;
  status: "unconfigured" | "unverified" | "verified" | "paused";
  pausedReason: string | null;
}

/** SMS sender ID: set up when a provider and a sender are saved, verified by the test SMS. */
export function smsSenderSummary(v: SmsSenderInput): SenderSummary {
  let state: SenderState;
  if (v.status === "paused") state = "paused";
  else if (v.status === "verified") state = "verified";
  else if (v.provider && v.sender?.trim()) state = "pending";
  else state = "not_set_up";
  return {
    state,
    reason: state === "paused" ? v.pausedReason : null,
    nextKey: nextKey("sms", state),
  };
}

/**
 * Email: the server has no sending-domain record or DNS check, so the honest state is "not set
 * up" — the academy's own domain cannot be requested from here yet.
 */
export function emailSenderSummary(): SenderSummary {
  return { state: "not_set_up", reason: null, nextKey: nextKey("email", "not_set_up") };
}
