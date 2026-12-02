import type { SignInMethod, SocialProvider } from "@academorix/identity";

/*
 * The rules of the sign-in steps, pure so they can be tested without a browser. The route
 * (`routes/sign-in.tsx`) holds the state; each step is a component in this folder.
 */

/** A workspace as the directory names it (`lib/workspace-directory.ts`); only what the steps read. */
export interface StepWorkspace {
  tenantId: string;
  slug: string;
  name: string;
  role: string;
}

/** `workspace` is null when the lookup didn't disclose one (the session decides). */
export interface Chosen<W extends StepWorkspace = StepWorkspace> {
  email: string;
  workspace: W | null;
  workspaces: readonly W[];
}

export type Step<W extends StepWorkspace = StepWorkspace> =
  | { kind: "identify" }
  | { kind: "workspace"; email: string; workspaces: readonly W[] }
  | ({ kind: "method" } & Chosen<W>)
  | ({ kind: "code"; sentAt: number } & Chosen<W>)
  | ({ kind: "two-factor"; factor: "totp" | "backup_code" } & Chosen<W>)
  | { kind: "passkey-offer" }
  | { kind: "find" }
  /** Home-realm discovery found the realm's single sign-on for this address (ADR 0056). */
  | { kind: "sso"; email: string; label: string; required: boolean; startUrl: string }
  /** "Can't sign in?" (board AuthRecovery). */
  | { kind: "help" }
  /**
   * Self-serve recovery after losing every second factor (ACA-2768): the address, then the emailed
   * code typed in this browser (recovery-steps.tsx). `from` is where Back returns to.
   */
  | { kind: "recover"; from: "help" | "two-factor" }
  | { kind: "recover-code"; email: string; sentAt: number; from: "help" | "two-factor" };

/** The emailed code: six digits, ten minutes, five tries (server, R1-07). */
export const CODE_LENGTH = 6;
export const CODE_VALID_MINUTES = 10;
/** A new link and code can be asked for after this many seconds. */
export const RESEND_AFTER_S = 30;

/**
 * What the method step offers for an account. The password is a normal option wherever the realm
 * allows one (owner, 16 Nov): every academy, and an organization unless its policy drops it.
 */
export interface MethodPlan {
  /** "Email me a link and a code": the server offers the emailed link. */
  code: boolean;
  /** A password field: a normal way in where the realm allows it (lib/sign-in-realm.ts). */
  password: boolean;
  /** A passkey button here; with the quick methods on it sits on the email step instead. */
  passkey: boolean;
  /** Providers shown here (UAE PASS only where switched on; Google and Apple move up with `quick`). */
  providers: readonly SocialProvider[];
  /** The one accent button of the step ("none": no link and no password, a passkey or provider only). */
  primary: "code" | "password" | "none";
}

export function methodPlan(input: {
  methods: readonly SignInMethod[];
  providers: readonly SocialProvider[];
  /** The quick methods above the email field (the `earlyAccess` flag). */
  quick: boolean;
  /** The realm allows a password (default: yes, as on every academy). */
  password?: boolean;
}): MethodPlan {
  const code = input.methods.includes("magic_link");
  const password = input.password ?? true;
  return {
    code,
    password,
    passkey: !input.quick && input.methods.includes("passkey"),
    providers: input.providers.filter((p) => !input.quick || p === "uaepass"),
    primary: code ? "code" : password ? "password" : "none",
  };
}

/** Seconds until a new link and code may be asked for (0 = now). */
export function resendLeft(now: number, sentAt: number): number {
  return Math.min(RESEND_AFTER_S, Math.max(0, RESEND_AFTER_S - Math.floor((now - sentAt) / 1000)));
}

export type CodeFailure = "rate_limited" | "network" | "wrong";

/**
 * Every refusal of a typed code reads the same ("wrong or no longer valid"): wrong, expired, used,
 * dead after five tries, unknown address. Only a rate limit and a lost connection differ.
 */
export function codeFailure(e: { rateLimited: boolean; network: boolean }): CodeFailure {
  return e.network ? "network" : e.rateLimited ? "rate_limited" : "wrong";
}

/**
 * What the lookup's answer changes. Whether an account exists is never said before sign-in: every
 * address, known or not, moves on to the method step; only a named, disclosed academy (a
 * subdomain hint that matches, or several academies) changes which step follows.
 */
export function afterLookup(route: {
  next: "method" | "workspace" | "app_only" | "not_found";
}): "method" | "workspace" {
  return route.next === "workspace" ? "workspace" : "method";
}

/** A code is ready to send once it is six Latin digits. */
export function codeComplete(value: string): boolean {
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(value);
}

/** What follows a typed code the server accepted (the code is spent either way). */
export type AfterCodeSignIn = "enter" | "app_only" | "finish_sign_up" | "session_missing";

/**
 * After an accepted code the page reads `me` (routes/sign-in.tsx `verifyEmailCode`):
 *   - `me` refused as unauthenticated: the browser did not keep the session (cookies blocked, or
 *     the session was refused). Say so on the code step; never report a sign-in that did not
 *     happen (ID-D12 follow-up 105).
 *   - `me` refused as permission_denied: signed in with no academy yet; finish sign-up, unless a page
 *     that runs without one waits (an invited official's Oversight invitation, ACA-3091): go in.
 *   - `me` answered without a console role, and no staff invite is open: an app-only account. The
 *     page signs it out again and only then says it uses the mobile app.
 *   - anything else goes in; any other failure of `me` is shown by the console's own load.
 */
export function afterCodeSignIn(a: {
  /** How `me` failed, or null when it answered. */
  meError: "unauthenticated" | "permission_denied" | "other" | null;
  /** When `me` answered: whether it holds a console role. */
  holdsConsole: boolean;
  /**
   * A page that runs without an academy or a console role waits (`signInContinues`): the staff
   * invite flow, an Oversight invitation (ACA-3091), a consent, approval, opt-out or chat-link page.
   */
  pendingInvite: boolean;
}): AfterCodeSignIn {
  if (a.meError === "unauthenticated") return "session_missing";
  if (a.meError === "permission_denied") return a.pendingInvite ? "enter" : "finish_sign_up";
  if (a.meError) return "enter";
  return !a.pendingInvite && !a.holdsConsole ? "app_only" : "enter";
}

/**
 * A closed, cancelled or timed-out passkey prompt (ui.md 5g.8): not an error. The sign-in goes back to
 * the email field (the address kept) with one neutral line, from the email step and the method step.
 */
export function passkeyCancelled(): { step: "identify"; notice: "auth.signIn.passkeyNotUsed" } {
  return { step: "identify", notice: "auth.signIn.passkeyNotUsed" };
}
