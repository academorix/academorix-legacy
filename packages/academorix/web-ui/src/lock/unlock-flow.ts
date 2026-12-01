import {
  isApiError,
  passkeyErrorName,
  passkeyFailureLine,
  stableErrorCode,
  type PasskeyErrorName,
  type PasskeyFailureLine,
} from "@academorix/api";

/*
 * The second step of the lock screen and of every "Confirm it's you" (console and Ops), as a store
 * with no React (ui.md "Lock screen (console and Ops)"), so the rules are tested on their own:
 *
 *   - Nothing starts by itself (ACA-2901, CTO 30 Nov). Creating the flow, showing it or
 *     subscribing to it calls nothing; only a press (Unlock / Confirm in passkey mode, or the
 *     "Passkey" way in the choice) starts a passkey prompt.
 *   - The choice lists exactly the ways the account HAS and the server WILL ACCEPT for this action
 *     (CTO ruling 30 Nov, ACA-2901 vs ACA-2765): Passkey (the account has one and this page can run
 *     it), Authenticator app, Backup code (only with unused codes) and Code by email only when the
 *     server's factor answer says the emailed code may confirm this action (`emailCode`; the lock
 *     screen reads the unlock answer, a "Confirm it's you" the step-up answer, factors.ts). The page
 *     never decides it itself, never from a role. "Use another way" is drawn only when there is
 *     another way (`hasFallback` / `canUseCode`, ACA-2765); with nothing but a passkey left, the
 *     app's line says who can help instead of an empty choice.
 *   - A passkey prompt runs under our own AbortController: choosing another way, submitting a
 *     code, our own timeout (a little after the server's) and leaving the screen all abort it.
 *   - A passkey prompt that ends without a passkey (cancelled, aborted, timed out) or fails is NOT
 *     a dead end: the flow returns to the choice with one line. Every failure reads through the ONE
 *     shared map (`passkeyFailureLine` in `@academorix/domain`, ACA-2765): a cancel is the quiet
 *     line; another Academorix address, no passkey here, a browser that can't use passkeys and
 *     anything else are one plain line each; the server refusing the assertion is the generic
 *     passkey line (its words never offer a code). Each browser failure (not our own quiet abort)
 *     is reported by its error name only. Only a real server answer that is not about the passkey
 *     uses the error state, with its message; too many tries says so; a lost connection says so.
 */

export type UnlockMode = "passkey" | "totp" | "backup" | "email";
export type CodeKind = Exclude<UnlockMode, "passkey">;

/** What the server says the account has, plus whether this page can run a passkey. */
export interface UnlockFactors {
  /** The account has a passkey. */
  passkey: boolean;
  /** The account has an authenticator app. */
  totp: boolean;
  /**
   * The account has unused backup codes (made with any second factor, a passkey too, ACA-2707).
   * They prove an enrolled factor, never stand alone (the server's rule).
   */
  backupCodes: boolean;
  /** This page can run a passkey ceremony (WebAuthn, a secure context). */
  passkeyUsable: boolean;
  /**
   * "Code by email" is listed: only when the server's factor answer says the emailed code may
   * confirm THIS action (factors.ts; never for an operator, CTO ruling 30 Nov). False otherwise.
   */
  emailCode: boolean;
}

/** The server calls the flow makes (the app wires them to `@academorix/api`). */
export interface UnlockActions {
  /** One passkey step-up on this session: options, the browser's prompt under `signal`, verify. */
  passkey(signal: AbortSignal): Promise<void>;
  /** A code step-up on this session. */
  code(kind: CodeKind, value: string): Promise<void>;
  /** Email a code to the member's own address (the server decides whether it may). */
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
  /** The choice of ways is on screen (after "Use another way", or after a passkey ended). */
  choosing: boolean;
  busy: "passkey" | "code" | "send" | null;
  notice: UnlockNotice | null;
  /** The factor was proved (the app then shows the page again, or runs its action). */
  done: boolean;
}

/** The ceremony of every passkey on this screen: a step-up on the session the person already has. */
const CEREMONY = "step_up";

/**
 * Whether an error is the browser's "no passkey was used" (closed, cancelled, timed out, aborted),
 * by the shared map (ACA-2765).
 */
export function isPasskeyNotUsed(e: unknown): boolean {
  return (
    isBrowserPasskeyError(e) && passkeyFailureLine(passkeyErrorName(e), CEREMONY) === "not_used"
  );
}

/** A browser error from the passkey ceremony (not a server answer, not a lost connection). */
export function isBrowserPasskeyError(e: unknown): boolean {
  return !isApiError(e) && !(e instanceof TypeError);
}

/**
 * What a failed step-up shows. `passkey`: the passkey path (its server refusal keeps its words);
 * `send`: asking for the emailed code (a refusal is the server's own sentence, never "bad code").
 */
export function unlockNoticeOf(e: unknown, path: "passkey" | "code" | "send"): UnlockNotice {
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
 * Every way this account may use here, in the order offered. The emailed code is last, and there
 * only when the server's answer says it may confirm this action (`emailCode`).
 */
export function waysOf(f: UnlockFactors): UnlockMode[] {
  const ways: UnlockMode[] = [];
  if (f.passkey && f.passkeyUsable) ways.push("passkey");
  if (f.totp) ways.push("totp");
  // Backup codes prove an enrolled factor, never stand alone (ACA-2707, the server's rule).
  if (f.backupCodes && (f.totp || f.passkey)) ways.push("backup");
  if (f.emailCode) ways.push("email");
  return ways;
}

/** The ways the choice offers besides `mode` (ACA-2707's "every OTHER way"). */
export function otherWays(f: UnlockFactors, mode: UnlockMode): UnlockMode[] {
  return waysOf(f).filter((w) => w !== mode);
}

/**
 * Whether there is a way other than the passkey (the authenticator, a backup code or the emailed
 * code). Without one, the choice says who can help (the app's line) instead of an empty list.
 */
export function hasFallback(f: UnlockFactors): boolean {
  return waysOf(f).some((way) => way !== "passkey");
}

/**
 * Whether there is a code to offer at all (ACA-2765): only then may any line say "use a code" or
 * "use another way" (ui.md "Lock screen"). The same answer as `hasFallback`.
 */
export const canUseCode = hasFallback;

/** The way the screen opens on (nothing starts: a passkey waits for the press). */
export function firstMode(f: UnlockFactors): UnlockMode {
  if (f.passkey && f.passkeyUsable) return "passkey";
  if (f.totp) return "totp";
  if (f.emailCode) return "email";
  if (f.backupCodes) return "backup";
  // No way at all on this page: the screen opens on the choice, which says who can help.
  return "passkey";
}

/**
 * Whether the screen opens on the choice: the account's passkey can't run on this page and there
 * is no authenticator app, so the person sees why and picks another way; or there is no way at all
 * here, so the choice says who can help.
 */
export function opensOnChoice(f: UnlockFactors): boolean {
  return (f.passkey && !f.passkeyUsable && !f.totp) || waysOf(f).length === 0;
}

export interface UnlockFlow {
  state(): UnlockState;
  subscribe(listener: () => void): () => void;
  /** Every way offered (ends with the emailed code when the server said it may confirm). */
  ways(): readonly UnlockMode[];
  /** The primary press in passkey mode: start one prompt. */
  unlock(): void;
  /** "Use another way": abort any prompt and show the choice. */
  chooseAnother(): void;
  /** A way picked in the choice. Picking "Passkey" is a press: it starts one prompt. */
  pick(mode: UnlockMode): void;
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
  const ways = waysOf(opts.factors);
  let s: UnlockState = {
    mode: firstMode(opts.factors),
    choosing: opensOnChoice(opts.factors),
    busy: null,
    notice: null,
    done: false,
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<UnlockState>) => {
    s = { ...s, ...patch };
    for (const l of listeners) l();
  };
  let prompt: { controller: AbortController; timer: unknown; quiet: boolean } | null = null;
  let disposed = false;

  const report = (name: PasskeyErrorName) => {
    try {
      opts.actions.reportPasskeyFailure?.(name);
    } catch {
      // A report never changes what the person sees.
    }
  };

  /** End the open prompt. `quiet`: the person moved on (a code, the choice), so it says nothing. */
  const abortPrompt = (quiet: boolean) => {
    if (!prompt) return;
    prompt.quiet = quiet;
    clearT(prompt.timer);
    prompt.controller.abort();
  };

  const succeed = () => {
    set({ busy: null, notice: null, choosing: false, done: true });
    opts.onUnlocked();
  };

  const startPasskey = () => {
    // A passkey this page can't run (or none at all) never starts a prompt.
    if (disposed || s.done || s.mode !== "passkey" || s.busy || !ways.includes("passkey")) return;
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
    set({ busy: "passkey", notice: null, choosing: false });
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
        // Our own timeout aborted it: the same quiet line as a cancel. Either way the person is
        // back on the choice, never on a dead end.
        const timedOut = controller.signal.aborted;
        const notice: UnlockNotice = timedOut
          ? { kind: "passkey_not_used" }
          : unlockNoticeOf(e, "passkey");
        // The browser's error name (or our timeout) goes to the sign-in trail (ACA-2707); a server
        // refusal is in the trail already.
        if (timedOut) report("TimeoutError");
        else if (isBrowserPasskeyError(e)) report(passkeyErrorName(e));
        set({ busy: null, notice, choosing: true });
      },
    );
  };

  return {
    state: () => s,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ways: () => ways,
    unlock: startPasskey,
    chooseAnother() {
      if (disposed || s.done || s.busy === "code") return;
      abortPrompt(true);
      set({
        choosing: true,
        busy: s.busy === "passkey" ? null : s.busy,
        notice: null,
      });
    },
    pick(mode) {
      if (disposed || s.done || s.busy === "code" || !ways.includes(mode)) return;
      abortPrompt(true);
      set({
        mode,
        choosing: false,
        busy: s.busy === "passkey" ? null : s.busy,
        notice: null,
      });
      if (mode === "passkey") startPasskey();
    },
    submitCode(value) {
      if (disposed || s.done || s.choosing || s.mode === "passkey" || s.busy === "code") return;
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
      if (disposed || s.done || s.busy || s.mode !== "email") return;
      set({ busy: "send", notice: null });
      opts.actions.sendEmailCode().then(
        (r) => {
          if (!disposed) set({ busy: null, notice: { kind: "email_sent", address: r.sentTo } });
        },
        (e: unknown) => {
          // The server's refusal (an operator, a realm's due factor) keeps its own words.
          if (!disposed) set({ busy: null, notice: unlockNoticeOf(e, "send") });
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
