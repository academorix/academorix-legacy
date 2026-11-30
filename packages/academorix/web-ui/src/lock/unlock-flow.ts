import {
  isApiError,
  passkeyErrorName,
  passkeyFailureLine,
  stableErrorCode,
  type PasskeyErrorName,
  type PasskeyFailureLine,
} from "@academorix/api";

/*
 * The lock screen's unlock, as a store with no React (ui.md "Lock screen (console and Ops)"), so
 * the rules are tested on their own:
 *
 *   - Nothing starts by itself. Creating the flow, showing it or subscribing to it calls nothing;
 *     only `unlock()` (the person's press of Unlock) starts a passkey prompt.
 *   - Passkey first when the member has one and this browser can use it. "Use another way" offers
 *     every OTHER way the account has (ACA-2707): the passkey, the authenticator code, a backup
 *     code (an account with unused ones), and, for a member with no factor, the emailed code. The
 *     list comes from the server (`GET /identity/me/security`, a signed-in read), never before the
 *     first factor; a way the account lacks is never offered, and no line offers a code unless
 *     there is one (`canUseCode`, ACA-2765).
 *   - A passkey prompt runs under our own AbortController: switching to a code, submitting a code,
 *     our own timeout (a little after the server's) and leaving the screen all abort it. The code
 *     field is never disabled while a prompt is open.
 *   - A failed passkey reads through the ONE shared map (`passkeyFailureLine` in
 *     `@academorix/domain`, ACA-2765): a cancelled, aborted or timed-out prompt is the quiet line,
 *     not an error; another Academorix address, no passkey here, a browser that can't use passkeys
 *     and anything else are one plain line each; the server refusing the assertion is the generic
 *     passkey line (its words never offer a code). Each browser failure (not our own quiet abort
 *     when the person moves on) is reported by its error name only. Only a real server answer
 *     that is not about the passkey uses the error state, with its message; too many tries says
 *     so; a lost connection says so.
 */

export type UnlockMode = "passkey" | "totp" | "backup" | "email";
export type CodeKind = Exclude<UnlockMode, "passkey">;

export interface UnlockFactors {
  /** The account has a passkey. */
  passkey: boolean;
  /** The account has an authenticator app. */
  totp: boolean;
  /**
   * The account has unused backup codes (ACA-2707: made with any second factor, a passkey too).
   * They prove an enrolled factor, never stand alone (the server's rule).
   */
  backup: boolean;
  /** This page can run a passkey ceremony (WebAuthn, a secure context). */
  passkeyUsable: boolean;
  /**
   * The emailed code may unlock: only an account with neither a passkey nor an app, and never an
   * operator (the server refuses it to them; services/platform/identity/step-up.ts).
   */
  emailCode: boolean;
}

/** The server calls the flow makes (the app wires them to `@academorix/api`). */
export interface UnlockActions {
  /** One passkey step-up on this session: options, the browser's prompt under `signal`, verify. */
  passkey(signal: AbortSignal): Promise<void>;
  /** A code step-up on this session. */
  code(kind: CodeKind, value: string): Promise<void>;
  /** Email a code to the member's own address (a member with no factor). */
  sendEmailCode(): Promise<{ sentTo: string }>;
  /**
   * Tell the server a passkey ceremony failed in the browser (its error name only, ACA-2765), so
   * the failure is visible in the security events. Fire and forget: a failed report changes
   * nothing on the page.
   */
  reportPasskeyFailure?(name: PasskeyErrorName): void;
}

export type UnlockNotice =
  | { kind: "passkey_not_used" }
  /** The passkey failed for a reason that is not a cancel (the shared map's line, ACA-2765). */
  | { kind: "passkey_failed"; failure: Exclude<PasskeyFailureLine, "not_used"> }
  | { kind: "bad_code" }
  | { kind: "rate_limited" }
  | { kind: "network" }
  | { kind: "error"; message: string }
  | { kind: "email_sent"; address: string };

export interface UnlockState {
  mode: UnlockMode;
  busy: "passkey" | "code" | "send" | null;
  notice: UnlockNotice | null;
  /** The unlock went through (the app then shows the page again). */
  done: boolean;
}

/** A browser error from the passkey ceremony (not a server answer, not a lost connection). */
export function isBrowserPasskeyError(e: unknown): boolean {
  return !isApiError(e) && !(e instanceof TypeError);
}

/** The ceremony of every passkey on this screen: a step-up on the session the person already has. */
const CEREMONY = "step_up";

/** What a failed step-up shows. `passkey`: the passkey path. */
export function unlockNoticeOf(e: unknown, path: "passkey" | "code"): UnlockNotice {
  if (path === "passkey" && isBrowserPasskeyError(e)) {
    const line = passkeyFailureLine(passkeyErrorName(e), CEREMONY);
    return line === "not_used"
      ? { kind: "passkey_not_used" }
      : { kind: "passkey_failed", failure: line };
  }
  if (e instanceof TypeError || isApiError(e, "unavailable")) return { kind: "network" };
  if (isApiError(e, "resource_exhausted")) return { kind: "rate_limited" };
  if (path === "code" && (isApiError(e, "permission_denied") || isApiError(e, "invalid_argument")))
    return { kind: "bad_code" };
  // The server refused the assertion, or the account has no passkey after all: the passkey's own
  // line, worded by the page (the server's words never offer a code; ACA-2765).
  if (path === "passkey" && isApiError(e, "permission_denied"))
    return { kind: "passkey_failed", failure: "failed" };
  if (path === "passkey" && stableErrorCode(e) === "identity_step_up_no_passkey")
    return { kind: "passkey_failed", failure: "none_here" };
  if (isApiError(e)) return { kind: "error", message: e.message };
  return { kind: "error", message: e instanceof Error ? e.message : String(e) };
}

/**
 * Every way this account can prove a factor on this page, in the order they are offered: the
 * passkey (when this browser can run one), the authenticator code, a backup code, the emailed code.
 */
export function waysOf(f: UnlockFactors): UnlockMode[] {
  const ways: UnlockMode[] = [];
  if (f.passkey && f.passkeyUsable) ways.push("passkey");
  if (f.totp) ways.push("totp");
  if (f.backup && (f.totp || f.passkey)) ways.push("backup");
  if (f.emailCode) ways.push("email");
  return ways;
}

/** The ways "Use another way" offers from `mode`: every other one the account has. */
export function otherWays(f: UnlockFactors, mode: UnlockMode): UnlockMode[] {
  return waysOf(f).filter((w) => w !== mode);
}

/** The mode the screen opens in. */
export function firstMode(f: UnlockFactors): UnlockMode {
  // A passkey this browser can't use and nothing else: the screen says so and offers Sign out.
  return waysOf(f)[0] ?? "passkey";
}

/**
 * Whether there is a code to offer at all (ACA-2765): only then may any line say "use a code" or
 * "use another way" (ui.md "Lock screen").
 */
export function canUseCode(f: UnlockFactors): boolean {
  return waysOf(f).some((w) => w !== "passkey");
}

export interface UnlockFlow {
  state(): UnlockState;
  subscribe(listener: () => void): () => void;
  /** The primary press in passkey mode: start one prompt. */
  unlock(): void;
  /** The first code way the account has: abort any prompt and show it. */
  useCode(): void;
  /** "Use your passkey": back to passkey mode (nothing starts until Unlock). */
  usePasskey(): void;
  /** Between the app's code and a backup code (only when the account has both). */
  toggleBackup(): void;
  /** "Use another way": one of the account's other ways; aborts any prompt quietly. */
  switchTo(mode: UnlockMode): void;
  submitCode(value: string): void;
  sendEmailCode(): void;
  /** Leaving the screen: abort any prompt. */
  dispose(): void;
}

/** A little longer than the server's ceremony timeout (2 minutes): then the prompt is ours to end. */
export const PASSKEY_PAGE_TIMEOUT_MS = 125_000;

export function createUnlockFlow(opts: {
  factors: UnlockFactors;
  actions: UnlockActions;
  onUnlocked: () => void;
  timeoutMs?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}): UnlockFlow {
  const setT = opts.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearT =
    opts.clearTimeout ??
    ((h: unknown) => {
      if (typeof h === "number") globalThis.clearTimeout(h);
    });
  let s: UnlockState = { mode: firstMode(opts.factors), busy: null, notice: null, done: false };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<UnlockState>) => {
    s = { ...s, ...patch };
    for (const l of listeners) l();
  };
  let prompt: { controller: AbortController; timer: unknown; quiet: boolean } | null = null;
  let disposed = false;

  /** End the open prompt. `quiet`: the person moved on (a code), so its rejection says nothing. */
  const abortPrompt = (quiet: boolean) => {
    if (!prompt) return;
    prompt.quiet = quiet;
    clearT(prompt.timer);
    prompt.controller.abort();
  };

  const report = (name: PasskeyErrorName) => {
    try {
      opts.actions.reportPasskeyFailure?.(name);
    } catch {
      // A report never changes what the person sees.
    }
  };

  const switchTo = (mode: UnlockMode) => {
    if (disposed || s.done || mode === s.mode || !waysOf(opts.factors).includes(mode)) return;
    if (s.busy === "code" || s.busy === "send") return;
    abortPrompt(true);
    set({ mode, busy: s.busy === "passkey" ? null : s.busy, notice: null });
  };

  const succeed = () => {
    set({ busy: null, notice: null, done: true });
    opts.onUnlocked();
  };

  return {
    state: () => s,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    unlock() {
      if (disposed || s.done || s.mode !== "passkey" || s.busy) return;
      const controller = new AbortController();
      const mine = {
        controller,
        quiet: false,
        timer: setT(() => {
          // Our own timeout ends the browser's sheet before it can show its own error.
          controller.abort();
        }, opts.timeoutMs ?? PASSKEY_PAGE_TIMEOUT_MS),
      };
      prompt = mine;
      set({ busy: "passkey", notice: null });
      opts.actions.passkey(controller.signal).then(
        () => {
          clearT(mine.timer);
          if (prompt === mine) prompt = null;
          if (!disposed) succeed();
        },
        (e: unknown) => {
          clearT(mine.timer);
          if (prompt === mine) prompt = null;
          if (disposed) return;
          if (mine.quiet) {
            if (s.busy === "passkey") set({ busy: null });
            return;
          }
          // Our own timeout aborted it: the same quiet line as a cancel.
          const timedOut = controller.signal.aborted;
          const notice: UnlockNotice = timedOut
            ? { kind: "passkey_not_used" }
            : unlockNoticeOf(e, "passkey");
          // The browser's error name (or our timeout) goes to the sign-in trail; a server refusal
          // is in the trail already.
          if (timedOut) report("TimeoutError");
          else if (isBrowserPasskeyError(e)) report(passkeyErrorName(e));
          set({ busy: null, notice });
        },
      );
    },
    useCode() {
      const code = waysOf(opts.factors).find((w) => w !== "passkey");
      if (code) switchTo(code);
    },
    switchTo,
    usePasskey() {
      if (!opts.factors.passkey || !opts.factors.passkeyUsable) return;
      set({ mode: "passkey", notice: null });
    },
    toggleBackup() {
      if (s.busy === "code") return;
      const next = s.mode === "backup" ? "totp" : "backup";
      if (!waysOf(opts.factors).includes(next)) return;
      set({ mode: next, notice: null });
    },
    submitCode(value) {
      if (disposed || s.done || s.mode === "passkey" || s.busy === "code") return;
      const code = value.trim();
      if (!codeReady(s.mode, code)) return set({ notice: { kind: "bad_code" } });
      // A prompt still open (a second window's) never holds the code back: it is ended quietly.
      abortPrompt(true);
      const kind = s.mode;
      set({ busy: "code", notice: null });
      opts.actions.code(kind, code).then(
        () => {
          if (!disposed) succeed();
        },
        (e: unknown) => {
          if (!disposed) set({ busy: null, notice: unlockNoticeOf(e, "code") });
        },
      );
    },
    sendEmailCode() {
      if (disposed || s.busy) return;
      set({ busy: "send", notice: null });
      opts.actions.sendEmailCode().then(
        (r) => {
          if (!disposed) set({ busy: null, notice: { kind: "email_sent", address: r.sentTo } });
        },
        (e: unknown) => {
          if (!disposed) set({ busy: null, notice: unlockNoticeOf(e, "code") });
        },
      );
    },
    dispose() {
      disposed = true;
      abortPrompt(true);
      listeners.clear();
    },
  };
}

/** A code as typed: six digits from the app or the email, or a backup code as printed. */
export function codeReady(mode: UnlockMode, value: string): boolean {
  if (mode === "backup") return value.trim().length >= 6 && value.trim().length <= 64;
  return /^\d{6}$/.test(value.trim());
}
