import { isApiError } from "@academorix/api";

/*
 * The lock screen's unlock, as a store with no React (ui.md "Lock screen (console and Ops)"), so
 * the rules are tested on their own:
 *
 *   - Nothing starts by itself. Creating the flow, showing it or subscribing to it calls nothing;
 *     only `unlock()` (the person's press of Unlock) starts a passkey prompt.
 *   - Passkey first when the member has one and this browser can use it; "Use a code instead"
 *     switches to the authenticator code (a backup code behind its own link), and a member with
 *     neither gets the emailed code.
 *   - A passkey prompt runs under our own AbortController: switching to a code, submitting a code,
 *     our own timeout (a little after the server's) and leaving the screen all abort it. The code
 *     field is never disabled while a prompt is open.
 *   - A cancelled, aborted or timed-out passkey is NOT an error: one muted line ("Passkey not used.
 *     Try again or use a code."). Only a real server answer uses the error state, with its
 *     message; too many tries says so; a lost connection says so.
 */

export type UnlockMode = "passkey" | "totp" | "backup" | "email";
export type CodeKind = Exclude<UnlockMode, "passkey">;

export interface UnlockFactors {
  /** The account has a passkey. */
  passkey: boolean;
  /** The account has an authenticator app (and so backup codes). */
  totp: boolean;
  /** This page can run a passkey ceremony (WebAuthn, a secure context). */
  passkeyUsable: boolean;
  /**
   * The emailed code may unlock: only an account with neither a passkey nor an app, and never an
   * operator (the server refuses it to them; services/platform/identity/accounts/src/modules/step_up/actions/step-up.action.ts).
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
}

export type UnlockNotice =
  | { kind: "passkey_not_used" }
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

/** Whether an error is the browser's "no passkey was used" (closed, cancelled, timed out, aborted). */
export function isPasskeyNotUsed(e: unknown): boolean {
  if (e === null || typeof e !== "object") return false;
  const name: unknown = Reflect.get(e, "name");
  return name === "NotAllowedError" || name === "AbortError" || name === "TimeoutError";
}

/** What a failed step-up shows. `passkey`: the passkey path (its server refusal keeps its words). */
export function unlockNoticeOf(e: unknown, path: "passkey" | "code"): UnlockNotice {
  if (path === "passkey" && isPasskeyNotUsed(e)) return { kind: "passkey_not_used" };
  if (e instanceof TypeError || isApiError(e, "unavailable")) return { kind: "network" };
  if (isApiError(e, "resource_exhausted")) return { kind: "rate_limited" };
  if (path === "code" && (isApiError(e, "permission_denied") || isApiError(e, "invalid_argument")))
    return { kind: "bad_code" };
  if (isApiError(e)) return { kind: "error", message: e.message };
  // A browser error that is not a cancel (an unsupported device, a security error): the same quiet
  // line, so the person tries the code.
  if (path === "passkey") return { kind: "passkey_not_used" };
  return { kind: "error", message: e instanceof Error ? e.message : String(e) };
}

/** The mode the screen opens in. */
export function firstMode(f: UnlockFactors): UnlockMode {
  if (f.passkey && f.passkeyUsable) return "passkey";
  if (f.totp) return "totp";
  // A passkey this browser can't use and nothing else: the screen says so and offers Sign out.
  return f.emailCode ? "email" : "passkey";
}

/** Whether "Use a code instead" has a code to offer. */
export function canUseCode(f: UnlockFactors): boolean {
  return f.totp || f.emailCode;
}

export interface UnlockFlow {
  state(): UnlockState;
  subscribe(listener: () => void): () => void;
  /** The primary press in passkey mode: start one prompt. */
  unlock(): void;
  /** "Use a code instead": abort any prompt and show the code. */
  useCode(): void;
  /** "Use your passkey": back to passkey mode (nothing starts until Unlock). */
  usePasskey(): void;
  /** Between the app's code and a backup code. */
  toggleBackup(): void;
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
          const notice: UnlockNotice = controller.signal.aborted
            ? { kind: "passkey_not_used" }
            : unlockNoticeOf(e, "passkey");
          set({ busy: null, notice });
        },
      );
    },
    useCode() {
      if (!canUseCode(opts.factors)) return;
      abortPrompt(true);
      set({
        mode: opts.factors.totp ? "totp" : "email",
        busy: s.busy === "passkey" ? null : s.busy,
        notice: null,
      });
    },
    usePasskey() {
      if (!opts.factors.passkey || !opts.factors.passkeyUsable) return;
      set({ mode: "passkey", notice: null });
    },
    toggleBackup() {
      if (s.busy === "code") return;
      set({ mode: s.mode === "backup" ? "totp" : "backup", notice: null });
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
