/*
 * Linking a chat to the Academorix Assistant (ACA-2718), the page on the sign-in host:
 * `/link/chat#r=<token>` (a sign-in link the Assistant sent an unknown sender on WhatsApp,
 * Telegram, email or Apple Messages) and `/link/chat#s=<token>` (a step-up link for a linked chat).
 *
 * The token is a secret for ten minutes and travels in the fragment, so it never reaches a server
 * log. The page reads it once, drops it from the address bar, and keeps it in this tab only
 * (sessionStorage) so a sign-in in between comes back to it. Nothing here decides anything: the
 * server answers what the link would link, for the session's academy, and refuses the rest.
 */

/** The page's path on the sign-in host (worker/hosts.ts AUTH_PATHS). */
export const CHAT_LINK_PATH = "/link/chat";

/** `r`: a sign-in link to link a chat; `s`: a step-up link for a chat already linked. */
export type ChatLinkKind = "link" | "step_up";

export interface ChatLinkToken {
  kind: ChatLinkKind;
  token: string;
}

/** A link token: 32 random bytes in base64url (services link-rule.ts `newLinkToken`). */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The token in an address fragment (`#r=…` or `#s=…`), or null for anything else. */
export function chatLinkFromHash(hash: string): ChatLinkToken | null {
  const m = /^#?([rs])=([^&]*)$/.exec(hash);
  if (!m?.[1] || !m[2] || !TOKEN.test(m[2])) return null;
  return { kind: m[1] === "s" ? "step_up" : "link", token: m[2] };
}

const KEY = "academorix-chat-link";

/** Keep the token for this tab (a sign-in in between comes back to it). */
export function rememberChatLink(link: ChatLinkToken): void {
  try {
    sessionStorage.setItem(KEY, `${link.kind === "step_up" ? "s" : "r"}=${link.token}`);
  } catch {
    // storage unavailable: the page works until a reload; the chat sends a new link on request
  }
}

/** The token kept for this tab, or null. */
export function keptChatLink(): ChatLinkToken | null {
  try {
    return chatLinkFromHash(sessionStorage.getItem(KEY) ?? "");
  } catch {
    return null;
  }
}

/** Forget the token (linked, stepped up, cancelled or gone). */
export function forgetChatLink(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/**
 * Whether a sign-in in this tab is on its way to this page: a family member or an athlete has no
 * console role, and the sign-in must keep their session for linking their own chat. Presentation
 * only: the server decides who may link what.
 */
export function chatLinkPending(): boolean {
  return keptChatLink() !== null;
}

/** Where to send a signed-out person: sign-in, which comes back here (the token stays in the tab). */
export const CHAT_LINK_SIGN_IN = `/sign-in?next=${encodeURIComponent(CHAT_LINK_PATH)}`;

/** What the page shows. */
export type ChatLinkView =
  | "loading"
  | "sign_in"
  | "missing"
  | "gone"
  | "acting"
  | "failed"
  | "link"
  | "code"
  | "cancelled"
  | "step_up"
  | "stepped_up";

/** A refusal the page explains in its own words when reading a link; anything else is "failed". */
export function chatLinkReadView(
  code: string | null,
): Extract<ChatLinkView, "gone" | "acting" | "failed"> {
  switch (code) {
    case "assistant_channel_link_not_found":
    case "not_found":
      return "gone";
    case "assistant_channel_link_not_while_acting":
      return "acting";
    default:
      return "failed";
  }
}

/** The line for a refused confirm, as a message key suffix, or null when the link itself is gone. */
export type ChatLinkRefusal =
  | "phoneUnverified"
  | "phoneMismatch"
  | "academyAiOff"
  | "channelOff"
  | "personAiOff"
  | "tooMany"
  | "otherAcademy"
  | "failed";

export function chatLinkRefusal(code: string | null): ChatLinkRefusal | null {
  switch (code) {
    case "assistant_channel_link_not_found":
      return null;
    case "assistant_channel_link_phone_unverified":
      return "phoneUnverified";
    case "assistant_channel_link_phone_mismatch":
      return "phoneMismatch";
    case "assistant_channel_academy_ai_off":
      return "academyAiOff";
    case "assistant_channel_off":
      return "channelOff";
    case "assistant_channel_person_ai_off":
      return "personAiOff";
    case "rate_limited":
      return "tooMany";
    case "assistant_channel_link_other_academy":
      return "otherAcademy";
    default:
      return "failed";
  }
}

/** The code split for reading aloud and display: "123456" → ["123", "456"]. */
export function codeGroups(code: string): [string, string] {
  return [code.slice(0, 3), code.slice(3)];
}

/** The code as a screen reader should say it, digit by digit. */
export const spokenCode = (code: string): string => code.split("").join(" ");
