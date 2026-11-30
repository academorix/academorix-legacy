import { pendingInvite } from "@/functions/invite-flow.function";

/*
 * The sign-up in progress (this tab): which address was registered and how, so a reload of
 * the "check your inbox" step keeps its place. sessionStorage (this tab only), try/catch.
 * It holds the sign-up claim — an opaque value that only answers "verified yet?" and is never
 * exchanged for a session — but NEVER the password (that stays in memory, see sign-up.tsx).
 */

export interface PendingSignup {
  email: string;
  method: "password" | "magic_link";
  /** `registerAccount`'s claim for `signupStatus`; null when the tab predates claims. */
  claim: string | null;
  /** When the claim was issued (epoch ms) — polling stops 30 minutes later. */
  issuedAt: number | null;
}

const PENDING_KEY = "academorix.signup.pending";

export function readPending(): PendingSignup | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<PendingSignup>) : null;
    return v &&
      typeof v.email === "string" &&
      (v.method === "password" || v.method === "magic_link")
      ? {
          email: v.email,
          method: v.method,
          claim: typeof v.claim === "string" ? v.claim : null,
          issuedAt: typeof v.issuedAt === "number" ? v.issuedAt : null,
        }
      : null;
  } catch {
    return null;
  }
}

export function writePending(p: PendingSignup | null) {
  try {
    if (p) window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* blocked storage — the flow still works in this tab */
  }
}

/** Where the emailed link lands (a console URL; the backend checks it is a trusted origin). */
export const signupCallbackURL = () => {
  // A staff invitee's link carries a flag only (ACA-2144): the invite stays in this browser's
  // httpOnly cookie, never in a link.
  return `${window.location.origin}/sign-up?verified=1${pendingInvite() ? "&invite=1" : ""}`;
};
