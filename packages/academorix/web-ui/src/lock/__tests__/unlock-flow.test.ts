import { ApiError } from "@academorix/api";
import { describe, expect, it, vi } from "vitest";

import {
  codeReady,
  createUnlockFlow,
  firstMode,
  isPasskeyNotUsed,
  unlockNoticeOf,
  type UnlockActions,
  type UnlockFactors,
} from "../unlock-flow";

/*
 * The unlock's rules (ui.md "Lock screen"): nothing starts by itself; Unlock starts one passkey
 * prompt; switching to a code, submitting a code, our timeout and leaving all abort it; a
 * cancelled or timed-out passkey is a quiet line, not an error; only a real server answer is an
 * error, with its message.
 */

const ALL: UnlockFactors = { passkey: true, totp: true, passkeyUsable: true, emailCode: false };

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
    const t = setup({ passkey: false, totp: false, passkeyUsable: true, emailCode: true });
    expect(t.flow.state().mode).toBe("email");
    t.flow.sendEmailCode();
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "email_sent", address: "l•••@example.test" });
    t.flow.submitCode("654321");
    expect(t.actions.code).toHaveBeenCalledWith("email", "654321");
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
    expect(firstMode({ passkey: true, totp: false, passkeyUsable: false, emailCode: false })).toBe(
      "passkey",
    );
  });

  it("maps the browser's cancel, abort and timeout to not used", () => {
    for (const n of ["NotAllowedError", "AbortError", "TimeoutError"]) {
      expect(isPasskeyNotUsed(domError(n))).toBe(true);
      expect(unlockNoticeOf(domError(n), "passkey")).toEqual({ kind: "passkey_not_used" });
    }
    expect(isPasskeyNotUsed(new ApiError("permission_denied", "no"))).toBe(false);
  });

  it("a passkey the server refused is an error with its message; a lost connection is network", () => {
    expect(
      unlockNoticeOf(new ApiError("permission_denied", "that passkey couldn't"), "passkey"),
    ).toEqual({ kind: "error", message: "that passkey couldn't" });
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
