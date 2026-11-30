import { ApiError } from "@academorix/api";
import { describe, expect, it, vi } from "vitest";

import {
  codeReady,
  createUnlockFlow,
  firstMode,
  isPasskeyNotUsed,
  opensOnChoice,
  unlockNoticeOf,
  waysOf,
  type UnlockActions,
  type UnlockFactors,
} from "./unlock-flow";

/*
 * The unlock's rules (ui.md "Lock screen", ACA-2901): nothing starts by itself, not on the idle
 * lock and not in a step-up; Unlock (or "Passkey" in the choice) starts one passkey prompt;
 * choosing another way, submitting a code, our timeout and leaving all abort it; a passkey that
 * ends without one returns to the choice with a quiet line; "Use another way" always offers the
 * emailed code; only a real server answer is an error, with its message.
 */

const ALL: UnlockFactors = { passkey: true, totp: true, backupCodes: true, passkeyUsable: true };
const PASSKEY_ONLY: UnlockFactors = {
  passkey: true,
  totp: false,
  backupCodes: false,
  passkeyUsable: true,
};
const NONE: UnlockFactors = {
  passkey: false,
  totp: false,
  backupCodes: false,
  passkeyUsable: true,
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
    for (const factors of [ALL, PASSKEY_ONLY, NONE]) {
      const t = setup(factors);
      t.flow.subscribe(() => undefined);
      t.flow.state();
      t.flow.ways();
      await tick();
      expect(t.actions.passkey).not.toHaveBeenCalled();
      expect(t.actions.code).not.toHaveBeenCalled();
      expect(t.actions.sendEmailCode).not.toHaveBeenCalled();
    }
    expect(setup().flow.state()).toEqual({
      mode: "passkey",
      choosing: false,
      busy: null,
      notice: null,
      done: false,
    });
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

  it("a cancelled passkey returns to the choice with the quiet line, never a dead end", async () => {
    for (const name of ["NotAllowedError", "AbortError", "TimeoutError"]) {
      const t = setup(PASSKEY_ONLY);
      t.flow.unlock();
      t.settle().reject(domError(name));
      await tick();
      expect(t.flow.state()).toMatchObject({
        choosing: true,
        busy: null,
        notice: { kind: "passkey_not_used" },
      });
      // The choice still has a way out: the emailed code, even for a passkey-only account.
      expect(t.flow.ways()).toEqual(["passkey", "email"]);
      expect(t.onUnlocked).not.toHaveBeenCalled();
      // Nothing starts again until a press.
      expect(t.actions.passkey).toHaveBeenCalledTimes(1);
    }
  });

  it("a passkey the server refused also returns to the choice, with its message", async () => {
    const t = setup();
    t.flow.unlock();
    t.settle().reject(new ApiError("permission_denied", "that passkey couldn't"));
    await tick();
    expect(t.flow.state()).toMatchObject({
      choosing: true,
      notice: { kind: "error", message: "that passkey couldn't" },
    });
  });

  it("our own timeout aborts the prompt and returns to the choice", async () => {
    const t = setup();
    t.flow.unlock();
    t.fireTimeout();
    await tick();
    expect(t.signals[0]?.aborted).toBe(true);
    expect(t.flow.state()).toMatchObject({ choosing: true, notice: { kind: "passkey_not_used" } });
  });

  it("Use another way aborts the open prompt quietly and shows the choice", async () => {
    const t = setup();
    t.flow.unlock();
    t.flow.chooseAnother();
    expect(t.signals[0]?.aborted).toBe(true);
    expect(t.flow.state()).toMatchObject({ choosing: true, busy: null });
    await tick();
    // The aborted prompt's rejection says nothing.
    expect(t.flow.state().notice).toBeNull();
    t.flow.pick("totp");
    expect(t.flow.state()).toMatchObject({ mode: "totp", choosing: false });
    t.flow.submitCode("123456");
    expect(t.actions.code).toHaveBeenCalledWith("totp", "123456");
    await tick();
    expect(t.onUnlocked).toHaveBeenCalledTimes(1);
  });

  it("picking Passkey in the choice is the press that starts one prompt", () => {
    const t = setup();
    t.flow.chooseAnother();
    expect(t.actions.passkey).not.toHaveBeenCalled();
    t.flow.pick("passkey");
    expect(t.actions.passkey).toHaveBeenCalledTimes(1);
    expect(t.flow.state()).toMatchObject({ mode: "passkey", choosing: false, busy: "passkey" });
  });

  it("a way the account lacks can't be picked", () => {
    const t = setup(PASSKEY_ONLY);
    t.flow.chooseAnother();
    t.flow.pick("totp");
    t.flow.pick("backup");
    expect(t.flow.state()).toMatchObject({ mode: "passkey", choosing: true });
  });

  it("the emailed code is always a way: asking sends it, the server's refusal keeps its words", async () => {
    const t = setup(PASSKEY_ONLY);
    t.flow.chooseAnother();
    t.flow.pick("email");
    expect(t.actions.sendEmailCode).not.toHaveBeenCalled();
    t.flow.sendEmailCode();
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "email_sent", address: "l•••@example.test" });
    t.flow.submitCode("654321");
    expect(t.actions.code).toHaveBeenCalledWith("email", "654321");

    const refused = setup(PASSKEY_ONLY);
    refused.actions.sendEmailCode.mockRejectedValueOnce(
      new ApiError(
        "permission_denied",
        "an operator confirms with the authenticator app or a passkey",
      ),
    );
    refused.flow.pick("email");
    refused.flow.sendEmailCode();
    await tick();
    expect(refused.flow.state().notice).toEqual({
      kind: "error",
      message: "an operator confirms with the authenticator app or a passkey",
    });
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

  it("an incomplete code is refused before any call; nothing is sent from the choice", () => {
    const t = setup({ ...ALL, passkey: false });
    t.flow.submitCode("12");
    expect(t.actions.code).not.toHaveBeenCalled();
    expect(t.flow.state().notice).toEqual({ kind: "bad_code" });
    t.flow.chooseAnother();
    t.flow.submitCode("123456");
    expect(t.actions.code).not.toHaveBeenCalled();
  });

  it("a member with no factor opens on the emailed code", async () => {
    const t = setup(NONE);
    expect(t.flow.state()).toMatchObject({ mode: "email", choosing: false });
    expect(t.flow.ways()).toEqual(["email"]);
    t.flow.sendEmailCode();
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "email_sent", address: "l•••@example.test" });
  });

  it("a backup code is its own way", () => {
    const t = setup({ ...ALL, passkey: false });
    t.flow.chooseAnother();
    t.flow.pick("backup");
    expect(t.flow.state().mode).toBe("backup");
    t.flow.submitCode("abcd-efgh");
    expect(t.actions.code).toHaveBeenCalledWith("backup", "abcd-efgh");
  });
});

describe("unlock flow rules", () => {
  it("every account is offered the emailed code, last; the others only when it has them", () => {
    expect(waysOf(ALL)).toEqual(["passkey", "totp", "backup", "email"]);
    expect(waysOf(PASSKEY_ONLY)).toEqual(["passkey", "email"]);
    expect(waysOf(NONE)).toEqual(["email"]);
    // No unused backup codes: no backup way.
    expect(waysOf({ ...ALL, backupCodes: false })).toEqual(["passkey", "totp", "email"]);
    // A passkey this page can't run is not offered as a way.
    expect(waysOf({ ...PASSKEY_ONLY, passkeyUsable: false })).toEqual(["email"]);
  });

  it("opens on the passkey (not started) when this browser can use it, else a code", () => {
    expect(firstMode(ALL)).toBe("passkey");
    expect(firstMode({ ...ALL, passkeyUsable: false })).toBe("totp");
    expect(firstMode(NONE)).toBe("email");
  });

  it("a passkey-only account on a browser without passkeys opens on the choice", () => {
    const f = { ...PASSKEY_ONLY, passkeyUsable: false };
    expect(opensOnChoice(f)).toBe(true);
    expect(opensOnChoice(ALL)).toBe(false);
    expect(opensOnChoice({ ...ALL, passkeyUsable: false })).toBe(false);
    expect(setup(f).flow.state()).toMatchObject({ choosing: true, mode: "email" });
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
    // Asking for the mail: a refusal is the server's sentence, never "that code didn't work".
    expect(unlockNoticeOf(new ApiError("permission_denied", "not for you"), "send")).toEqual({
      kind: "error",
      message: "not for you",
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
