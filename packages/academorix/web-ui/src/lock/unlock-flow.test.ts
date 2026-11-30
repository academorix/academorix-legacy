import { ApiError } from "@academorix/api";
import { describe, expect, it, vi } from "vitest";

import {
  canUseCode,
  codeReady,
  createUnlockFlow,
  firstMode,
  otherWays,
  unlockNoticeOf,
  waysOf,
  type UnlockActions,
  type UnlockFactors,
} from "./unlock-flow";

/*
 * The unlock's rules (ui.md "Lock screen"): nothing starts by itself; Unlock starts one passkey
 * prompt; switching to a code, submitting a code, our timeout and leaving all abort it; a
 * cancelled or timed-out passkey is a quiet line, not an error; only a real server answer is an
 * error, with its message.
 */

const ALL: UnlockFactors = {
  passkey: true,
  totp: true,
  backup: true,
  passkeyUsable: true,
  emailCode: false,
};

/** The owner's account on 28 Nov (ACA-2707): one passkey, no app, no backup codes. */
const PASSKEY_ONLY: UnlockFactors = {
  passkey: true,
  totp: false,
  backup: false,
  passkeyUsable: true,
  emailCode: false,
};

const domError = (name: string) => Object.assign(new Error(name), { name });

function deferred() {
  const d: { resolve: () => void; reject: (e: unknown) => void } = {
    resolve: () => undefined,
    reject: () => undefined,
  };
  const promise = new Promise<void>((res, rej) => {
    d.resolve = () => res();
    d.reject = (e) => rej(e);
  });
  return { promise, resolve: () => d.resolve(), reject: (e: unknown) => d.reject(e) };
}

function setup(factors = ALL) {
  const signals: AbortSignal[] = [];
  let pending = deferred();
  const actions = {
    passkey: vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      pending = deferred();
      signal.addEventListener("abort", () => pending.reject(domError("AbortError")));
      return pending.promise;
    }),
    code: vi.fn<UnlockActions["code"]>(() => Promise.resolve()),
    sendEmailCode: vi.fn(() => Promise.resolve({ sentTo: "l•••@example.test" })),
    reportPasskeyFailure: vi.fn<NonNullable<UnlockActions["reportPasskeyFailure"]>>(),
  };
  const onUnlocked = vi.fn();
  let timeout: (() => void) | null = null;
  const flow = createUnlockFlow({
    factors,
    actions,
    onUnlocked,
    setTimeout: (fn) => {
      timeout = fn;
      return 1;
    },
    clearTimeout: () => {
      timeout = null;
    },
  });
  return {
    flow,
    actions,
    onUnlocked,
    signals,
    settle: () => pending,
    fireTimeout: () => timeout?.(),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("unlock flow", () => {
  it("starts nothing by itself: creating, reading and subscribing call no server and no prompt", async () => {
    const t = setup();
    t.flow.subscribe(() => undefined);
    t.flow.state();
    await tick();
    expect(t.actions.passkey).not.toHaveBeenCalled();
    expect(t.actions.code).not.toHaveBeenCalled();
    expect(t.actions.sendEmailCode).not.toHaveBeenCalled();
    expect(t.flow.state()).toEqual({ mode: "passkey", busy: null, notice: null, done: false });
  });

  it("Unlock starts one passkey prompt; a second press while it is open does nothing", async () => {
    const t = setup();
    t.flow.unlock();
    t.flow.unlock();
    expect(t.actions.passkey).toHaveBeenCalledTimes(1);
    expect(t.flow.state().busy).toBe("passkey");
    t.settle().resolve();
    await tick();
    expect(t.onUnlocked).toHaveBeenCalledTimes(1);
    expect(t.flow.state().done).toBe(true);
  });

  it("a cancelled or timed-out passkey is the quiet line, not an error", async () => {
    const t = setup();
    t.flow.unlock();
    t.settle().reject(domError("NotAllowedError"));
    await tick();
    expect(t.flow.state()).toMatchObject({ busy: null, notice: { kind: "passkey_not_used" } });
    expect(t.onUnlocked).not.toHaveBeenCalled();
  });

  it("our own timeout aborts the prompt and reads as not used", async () => {
    const t = setup();
    t.flow.unlock();
    t.fireTimeout();
    await tick();
    expect(t.signals[0]?.aborted).toBe(true);
    expect(t.flow.state().notice).toEqual({ kind: "passkey_not_used" });
  });

  it("Use a code instead aborts the open prompt quietly and never blocks the code", async () => {
    const t = setup();
    t.flow.unlock();
    t.flow.useCode();
    expect(t.signals[0]?.aborted).toBe(true);
    expect(t.flow.state()).toMatchObject({ mode: "totp", busy: null });
    await tick();
    // The aborted prompt's rejection says nothing.
    expect(t.flow.state().notice).toBeNull();
    t.flow.submitCode("123456");
    expect(t.actions.code).toHaveBeenCalledWith("totp", "123456");
    await tick();
    expect(t.onUnlocked).toHaveBeenCalledTimes(1);
  });

  it("leaving the screen aborts the prompt", () => {
    const t = setup();
    t.flow.unlock();
    t.flow.dispose();
    expect(t.signals[0]?.aborted).toBe(true);
  });

  it("a wrong code says so; too many tries says so; a server error keeps its message", async () => {
    const t = setup({ ...ALL, passkey: false });
    expect(t.flow.state().mode).toBe("totp");
    t.actions.code.mockRejectedValueOnce(
      new ApiError("permission_denied", "that code didn't work"),
    );
    t.flow.submitCode("111111");
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "bad_code" });
    t.actions.code.mockRejectedValueOnce(new ApiError("resource_exhausted", "slow down"));
    t.flow.submitCode("222222");
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "rate_limited" });
    t.actions.code.mockRejectedValueOnce(new ApiError("failed_precondition", "sign in again"));
    t.flow.submitCode("333333");
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "error", message: "sign in again" });
    expect(t.onUnlocked).not.toHaveBeenCalled();
  });

  it("an incomplete code is refused before any call", () => {
    const t = setup({ ...ALL, passkey: false });
    t.flow.submitCode("12");
    expect(t.actions.code).not.toHaveBeenCalled();
    expect(t.flow.state().notice).toEqual({ kind: "bad_code" });
  });

  it("a member with no factor gets the emailed code; sending says where it went", async () => {
    const t = setup({
      passkey: false,
      totp: false,
      backup: false,
      passkeyUsable: true,
      emailCode: true,
    });
    expect(t.flow.state().mode).toBe("email");
    t.flow.sendEmailCode();
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "email_sent", address: "l•••@example.test" });
    t.flow.submitCode("654321");
    expect(t.actions.code).toHaveBeenCalledWith("email", "654321");
  });

  it("Use another way switches to an enrolled way and refuses one the account lacks", async () => {
    const t = setup({ ...PASSKEY_ONLY, backup: true });
    t.flow.unlock();
    t.flow.switchTo("totp");
    // No authenticator app: nothing changes and the prompt stays open.
    expect(t.flow.state()).toMatchObject({ mode: "passkey", busy: "passkey" });
    t.flow.switchTo("backup");
    expect(t.signals[0]?.aborted).toBe(true);
    expect(t.flow.state()).toMatchObject({ mode: "backup", busy: null });
    await tick();
    expect(t.flow.state().notice).toBeNull();
    // A quiet abort is the person moving on: not reported.
    expect(t.actions.reportPasskeyFailure).not.toHaveBeenCalled();
    t.flow.submitCode("abcd-efgh-ij");
    expect(t.actions.code).toHaveBeenCalledWith("backup", "abcd-efgh-ij");
  });

  it("a passkey-only account has no code to switch to", () => {
    const t = setup(PASSKEY_ONLY);
    t.flow.useCode();
    t.flow.toggleBackup();
    expect(t.flow.state().mode).toBe("passkey");
  });

  it("reports each browser failure by its name only, never a server refusal", async () => {
    const t = setup();
    t.flow.unlock();
    t.settle().reject(domError("NotAllowedError"));
    await tick();
    t.flow.unlock();
    t.settle().reject(domError("SecurityError"));
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "passkey_failed", failure: "other_address" });
    t.flow.unlock();
    t.settle().reject(Object.assign(new Error("private detail"), { name: "Strange" }));
    await tick();
    t.flow.unlock();
    t.settle().reject(new ApiError("permission_denied", "that passkey couldn't"));
    await tick();
    t.flow.unlock();
    t.fireTimeout();
    await tick();
    // ACA-2765: the shared list's names; one it does not know is "UnknownError".
    expect(t.actions.reportPasskeyFailure.mock.calls).toEqual([
      ["NotAllowedError"],
      ["SecurityError"],
      ["UnknownError"],
      ["TimeoutError"],
    ]);
  });

  it("the backup code is behind its own switch", () => {
    const t = setup({ ...ALL, passkey: false });
    t.flow.toggleBackup();
    expect(t.flow.state().mode).toBe("backup");
    t.flow.submitCode("abcd-efgh");
    expect(t.actions.code).toHaveBeenCalledWith("backup", "abcd-efgh");
  });
});

describe("unlock flow rules", () => {
  it("opens on the passkey when the member has one this browser can use", () => {
    expect(firstMode(ALL)).toBe("passkey");
    expect(firstMode({ ...ALL, passkeyUsable: false })).toBe("totp");
    expect(firstMode({ ...ALL, passkey: false, totp: false, emailCode: true })).toBe("email");
    // A passkey-only account on a browser that can't use it: the screen says so (Sign out stays).
    expect(firstMode({ ...PASSKEY_ONLY, passkeyUsable: false })).toBe("passkey");
    // A passkey this browser can't use, with backup codes: the backup code.
    expect(firstMode({ ...PASSKEY_ONLY, passkeyUsable: false, backup: true })).toBe("backup");
  });

  it("maps the browser's cancel, abort and timeout to not used (the one shared map)", () => {
    for (const n of ["NotAllowedError", "AbortError", "TimeoutError"])
      expect(unlockNoticeOf(domError(n), "passkey")).toEqual({ kind: "passkey_not_used" });
    // A server answer is never read as a cancel.
    expect(unlockNoticeOf(new ApiError("permission_denied", "no"), "passkey")).not.toEqual({
      kind: "passkey_not_used",
    });
  });

  it("maps the other browser failures to plain words (ACA-2707, ACA-2765)", () => {
    expect(unlockNoticeOf(domError("SecurityError"), "passkey")).toEqual({
      kind: "passkey_failed",
      failure: "other_address",
    });
    for (const n of ["InvalidStateError", "NotFoundError"])
      expect(unlockNoticeOf(domError(n), "passkey")).toEqual({
        kind: "passkey_failed",
        failure: "none_here",
      });
    expect(unlockNoticeOf(domError("NotSupportedError"), "passkey")).toEqual({
      kind: "passkey_failed",
      failure: "not_supported",
    });
    for (const n of ["ConstraintError", "UnknownError", "Weird"])
      expect(unlockNoticeOf(domError(n), "passkey")).toEqual({
        kind: "passkey_failed",
        failure: "failed",
      });
  });

  it("offers a code only when the account has one (canUseCode, ACA-2765)", () => {
    expect(canUseCode(PASSKEY_ONLY)).toBe(false);
    expect(canUseCode({ ...PASSKEY_ONLY, backup: true })).toBe(true);
    expect(canUseCode(ALL)).toBe(true);
    // A passkey this browser can't run is not a code either.
    expect(canUseCode({ ...PASSKEY_ONLY, passkeyUsable: false })).toBe(false);
  });

  it("offers only the ways the account has, from the server's answer", () => {
    expect(waysOf(ALL)).toEqual(["passkey", "totp", "backup"]);
    expect(otherWays(ALL, "passkey")).toEqual(["totp", "backup"]);
    // The owner's account: no fallback at all, so no "use a code" text anywhere.
    expect(waysOf(PASSKEY_ONLY)).toEqual(["passkey"]);
    expect(otherWays(PASSKEY_ONLY, "passkey")).toEqual([]);
    // A passkey with backup codes: the backup code is the other way.
    expect(otherWays({ ...PASSKEY_ONLY, backup: true }, "passkey")).toEqual(["backup"]);
    // Backup codes never stand alone (an account with neither factor).
    expect(waysOf({ ...PASSKEY_ONLY, passkey: false, backup: true })).toEqual([]);
    // The emailed code: only for a member the app says has no factor.
    expect(
      waysOf({ passkey: false, totp: false, backup: false, passkeyUsable: true, emailCode: true }),
    ).toEqual(["email"]);
  });

  it("a passkey the server refused is the passkey's own line; a lost connection is network", () => {
    // ACA-2765: the server's words never reach the screen here (they used to offer a code); the
    // page words it, offering another way only when there is one.
    expect(
      unlockNoticeOf(new ApiError("permission_denied", "that passkey couldn't"), "passkey"),
    ).toEqual({ kind: "passkey_failed", failure: "failed" });
    // A refused CODE is still a bad code, and another server answer keeps its message.
    expect(unlockNoticeOf(new ApiError("permission_denied", "no"), "code")).toEqual({
      kind: "bad_code",
    });
    expect(unlockNoticeOf(new ApiError("failed_precondition", "sign in again"), "passkey")).toEqual(
      {
        kind: "error",
        message: "sign in again",
      },
    );
    expect(unlockNoticeOf(new TypeError("Failed to fetch"), "code")).toEqual({ kind: "network" });
    expect(unlockNoticeOf(new ApiError("unavailable", "down"), "passkey")).toEqual({
      kind: "network",
    });
  });

  it("codes are six digits, or a printed backup code", () => {
    expect(codeReady("totp", "123456")).toBe(true);
    expect(codeReady("totp", "12345")).toBe(false);
    expect(codeReady("email", "12345a")).toBe(false);
    expect(codeReady("backup", "abcd-efgh")).toBe(true);
    expect(codeReady("backup", "abc")).toBe(false);
  });
});
