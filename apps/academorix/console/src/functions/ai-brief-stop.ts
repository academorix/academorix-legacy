/*
 * The page a morning brief's opt-out link opens (ACA-2736, services/academorix/assistant/src/modules/ai_consent/functions/brief):
 * `/ai/brief/stop#t=<token>` on the console (ACA-2952: the token in the fragment, held at boot by
 * lib/link-credentials.ts; an old `?t=` link is redirected by the Worker). The person signs in the normal way (a family member
 * has no console role: the tab is flagged so sign-in keeps their session for this page) and presses
 * the one button. Opening the link changes nothing; the server checks whose brief it is. These
 * helpers only read the link's one value and route the person through sign-in and back.
 */

/** The page's path. */
export const AI_BRIEF_STOP_PATH = "/ai/brief/stop";

const TOKEN = "bs\\.[A-Za-z0-9_-]{43}";

/**
 * A post-sign-in destination: this page, bare. ACA-2952: never the token, which the link carries in
 * its fragment and the page holds (lib/link-credentials.ts).
 */
export const AI_BRIEF_STOP_NEXT = /^\/ai\/brief\/stop$/;

/** The link's token from the page's query string, or null when it is missing or malformed. */
export function briefStopTokenOf(search: string): string | null {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const t = q.get("t") ?? "";
  return new RegExp(`^${TOKEN}$`).test(t) ? t : null;
}

/** The page's own address for a token, for sign-in's `next`: the bare page (ACA-2952). */
export function aiBriefStopPath(token: string): string | null {
  return new RegExp(`^${TOKEN}$`).test(token) ? AI_BRIEF_STOP_PATH : null;
}

/** Where to send a signed-out person: sign-in, which comes back to this exact link. */
export function aiBriefStopSignInPath(token: string | null): string | null {
  const back = token ? aiBriefStopPath(token) : null;
  return back ? `/sign-in?next=${encodeURIComponent(back)}` : null;
}

const KEY = "academorix-ai-brief-stop";

/**
 * Flags this tab as on its way to a brief's opt-out link: a family member or an athlete has no
 * console role, and the sign-in that follows must keep their session for this page instead of
 * refusing it. Presentation only: the server decides whose brief it is.
 */
export function rememberAiBriefStop(): void {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // storage unavailable: the `next` of the sign-in page still says it
  }
}

export function forgetAiBriefStop(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

function currentSearch(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

/** Whether a sign-in in this tab is on its way to the opt-out page (`next`, or the tab's flag). */
export function aiBriefStopPending(search: string = currentSearch()): boolean {
  const next = new URLSearchParams(search).get("next");
  if (next && AI_BRIEF_STOP_NEXT.test(next)) return true;
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** What the page shows, from the session, the link and the press. */
export type AiBriefStopView = "loading" | "sign_in" | "invalid" | "open" | "closed" | "done";

export function aiBriefStopView(i: {
  /** The console session's status (`loading`, `signed_out`, `ready`, …). */
  status: string;
  token: string | null;
  pressed: "stopped" | "already" | "closed" | null;
}): AiBriefStopView {
  if (!i.token) return "invalid";
  if (i.pressed === "closed") return "closed";
  if (i.pressed) return "done";
  if (i.status === "signed_out") return "sign_in";
  return i.status === "ready" ? "open" : "loading";
}
