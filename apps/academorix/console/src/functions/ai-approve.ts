/*
 * The page an email approval link opens (ACA-2724, services/academorix/assistant/src/modules/ai_consent/functions/approvals):
 * `/ai/approve?c=<control id>#s=<signature>` on the academy's host (ACA-2952: the signature in the
 * fragment, held at boot by lib/link-credentials.ts; an old `&s=` link is redirected by the Worker). The person signs in the normal
 * way (a family member has no console role: the tab is flagged so sign-in keeps their session for
 * this page), sees the change the assistant proposed and presses the link's one control. Opening
 * the link changes nothing; the server checks everything (whose link, unused, unexpired, unedited).
 * These helpers only read the link's two values and route the person through sign-in and back.
 */

/** The page's path. */
export const AI_APPROVE_PATH = "/ai/approve";

const CONTROL_ID = "ap\\.[A-Za-z0-9_-]{22}";
const SIGNATURE = "[A-Za-z0-9_-]{43}";

/**
 * A post-sign-in destination that is this page with exactly its control id. ACA-2952: never the
 * signature, which the link carries in its fragment and the page holds (lib/link-credentials.ts).
 */
export const AI_APPROVE_NEXT = new RegExp(`^/ai/approve\\?c=${CONTROL_ID}$`);

/** The link's two values from the page's query string, or null when either is missing or malformed. */
export function approvalLinkOf(search: string): { c: string; s: string } | null {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const c = q.get("c") ?? "";
  const s = q.get("s") ?? "";
  if (!new RegExp(`^${CONTROL_ID}$`).test(c) || !new RegExp(`^${SIGNATURE}$`).test(s)) return null;
  return { c, s };
}

/** The page's own address for a link, for sign-in's `next`: the control id only (ACA-2952). */
export function aiApprovePath(link: { c: string; s: string }): string | null {
  const path = `${AI_APPROVE_PATH}?c=${link.c}`;
  return AI_APPROVE_NEXT.test(path) ? path : null;
}

/** Where to send a signed-out person: sign-in, which comes back to this exact link. */
export function aiApproveSignInPath(link: { c: string; s: string } | null): string | null {
  const back = link ? aiApprovePath(link) : null;
  return back ? `/sign-in?next=${encodeURIComponent(back)}` : null;
}

const KEY = "academorix-ai-approve";

/**
 * Flags this tab as on its way to an approval link: a family member or an athlete has no console
 * role, and the sign-in that follows must keep their session for this page instead of refusing
 * it. Presentation only: the server decides whose link it is.
 */
export function rememberAiApprove(): void {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // storage unavailable: the `next` of the sign-in page still says it
  }
}

export function forgetAiApprove(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/** Whether a sign-in in this tab is on its way to the approval page (`next`, or the tab's flag). */
export function aiApprovePending(search: string = currentSearch()): boolean {
  const next = new URLSearchParams(search).get("next");
  if (next && AI_APPROVE_NEXT.test(next)) return true;
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function currentSearch(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

/** What the page shows, from the session, the link and the server's answers. */
export type AiApproveView =
  | "loading"
  | "sign_in"
  | "invalid"
  | "open"
  | "closed"
  | "done"
  | "failed";

export function aiApproveView(i: {
  /** The console session's status (`loading`, `signed_out`, `ready`, …). */
  status: string;
  link: { c: string; s: string } | null;
  pending: boolean;
  error: boolean;
  state: "open" | "closed" | null;
  pressed: "approved" | "change" | "cancelled" | "refused" | null;
}): AiApproveView {
  if (!i.link) return "invalid";
  if (i.pressed === "refused") return "closed";
  if (i.pressed) return "done";
  if (i.status === "signed_out") return "sign_in";
  if (i.status !== "ready" || i.pending) return "loading";
  if (i.error) return "failed";
  if (i.state === "closed") return "closed";
  return i.state === "open" ? "open" : "loading";
}
