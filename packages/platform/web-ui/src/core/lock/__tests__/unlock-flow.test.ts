import { ApiError } from "@academorix/api";
import { describe, expect, it, vi } from "vitest";

import { unlockFactorsOf } from "../factors";
import {
  canUseCode,
  codeReady,
  createUnlockFlow,
  firstMode,
  hasFallback,
  isPasskeyNotUsed,
  opensOnChoice,
  otherWays,
  unlockNoticeOf,
  waysOf,
  type UnlockActions,
  type UnlockFactors,
} from "../unlock-flow";

/*
 * The unlock's rules (ui.md "Lock screen", ACA-2901): nothing starts by itself, not on the idle
 * lock and not in a step-up; Unlock (or "Passkey" in the choice) starts one passkey prompt;
 * choosing another way, submitting a code, our timeout and leaving all abort it; a passkey that
 * ends without one returns to the choice with a quiet line; only a real server answer is an error,
 * with its message. CTO ruling (30 Nov, ACA-2901 vs ACA-2765): the choice lists exactly the ways
 * the account has and the server will accept for this action; the emailed code only on the
 * server's answer. On top (ACA-2707, ACA-2765): every passkey failure reads through the one shared
 * map and is reported by its error name only; backup codes are a way beside a passkey too, never
 * alone.
 */

/** Every factor, and the server says the emailed code may confirm (the flag on). */
const ALL: UnlockFactors = {
  passkey: true,
  totp: true,
  backupCodes: true,
  passkeyUsable: true,
  emailCode: true,
};
/** A passkey and nothing else; the server says no emailed code (a step-up, the flag off). */
const PASSKEY_ONLY: UnlockFactors = {
  passkey: true,
  totp: false,
  backupCodes: false,
  passkeyUsable: true,
  emailCode: false,
};
/** The same account on the lock screen: the server's unlock answer gives the emailed code. */
const PASSKEY_ONLY_LOCK: UnlockFactors = { ...PASSKEY_ONLY, emailCode: true };
/** No factor: the server always allows the emailed code. */
const NONE: UnlockFactors = {
  passkey: false,
  totp: false,
  backupCodes: false,
  passkeyUsable: true,
  emailCode: true,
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
    for (const factors of [ALL, PASSKEY_ONLY, PASSKEY_ONLY_LOCK, NONE]) {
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
      const t = setup(PASSKEY_ONLY_LOCK);
      t.flow.unlock();
      t.settle().reject(domError(name));
      await tick();
      expect(t.flow.state()).toMatchObject({
        choosing: true,
        busy: null,
        notice: { kind: "passkey_not_used" },
      });
      // On the lock screen the choice still has a way out: the emailed code the server gives a
      // passkey-only member there.
      expect(t.flow.ways()).toEqual(["passkey", "email"]);
      expect(t.onUnlocked).not.toHaveBeenCalled();
      // Nothing starts again until a press.
      expect(t.actions.passkey).toHaveBeenCalledTimes(1);
    }
  });

  it("a passkey the server refused also returns to the choice, with the passkey's own line", async () => {
    const t = setup();
    t.flow.unlock();
    t.settle().reject(new ApiError("permission_denied", "that passkey couldn't"));
    await tick();
    // ACA-2765: the server's words never reach the screen here; the page words it.
    expect(t.flow.state()).toMatchObject({
      choosing: true,
      notice: { kind: "passkey_failed", failure: "failed" },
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

  it("the emailed code, when the server offers it: asking sends it, a refusal keeps its words", async () => {
    const t = setup(PASSKEY_ONLY_LOCK);
    t.flow.chooseAnother();
    t.flow.pick("email");
    expect(t.actions.sendEmailCode).not.toHaveBeenCalled();
    t.flow.sendEmailCode();
    await tick();
    expect(t.flow.state().notice).toEqual({ kind: "email_sent", address: "l•••@example.test" });
    t.flow.submitCode("654321");
    expect(t.actions.code).toHaveBeenCalledWith("email", "654321");

    const refused = setup(PASSKEY_ONLY_LOCK);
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

  it("a passkey account with backup codes picks a backup code; the quiet abort is not reported", async () => {
    const t = setup({ ...PASSKEY_ONLY, backupCodes: true });
    t.flow.unlock();
    t.flow.chooseAnother();
    t.flow.pick("backup");
    expect(t.signals[0]?.aborted).toBe(true);
    expect(t.flow.state()).toMatchObject({ mode: "backup", choosing: false, busy: null });
    await tick();
    expect(t.flow.state().notice).toBeNull();
    expect(t.actions.reportPasskeyFailure).not.toHaveBeenCalled();
    t.flow.submitCode("abcd-efgh-ij");
    expect(t.actions.code).toHaveBeenCalledWith("backup", "abcd-efgh-ij");
  });

  it("a browser failure returns to the choice in plain words and is reported by its name only", async () => {
    const t = setup();
    t.flow.unlock();
    t.settle().reject(domError("NotAllowedError"));
    await tick();
    t.flow.unlock();
    t.settle().reject(domError("SecurityError"));
    await tick();
    expect(t.flow.state()).toMatchObject({
      choosing: true,
      notice: { kind: "passkey_failed", failure: "other_address" },
    });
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
});

describe("unlock flow rules", () => {
  it("offers exactly the ways the account has; the emailed code last, only on the server's yes", () => {
    expect(waysOf(ALL)).toEqual(["passkey", "totp", "backup", "email"]);
    expect(waysOf(PASSKEY_ONLY)).toEqual(["passkey"]);
    expect(waysOf(PASSKEY_ONLY_LOCK)).toEqual(["passkey", "email"]);
    expect(waysOf(NONE)).toEqual(["email"]);
    // The server says no: no "Code by email" it would refuse.
    expect(waysOf({ ...ALL, emailCode: false })).toEqual(["passkey", "totp", "backup"]);
    // No unused backup codes: no backup way.
    expect(waysOf({ ...ALL, backupCodes: false })).toEqual(["passkey", "totp", "email"]);
    // A passkey this page can't run is not offered as a way.
    expect(waysOf({ ...PASSKEY_ONLY_LOCK, passkeyUsable: false })).toEqual(["email"]);
    // Backup codes beside a passkey (ACA-2707), never alone.
    expect(waysOf({ ...PASSKEY_ONLY, backupCodes: true })).toEqual(["passkey", "backup"]);
    expect(waysOf({ ...NONE, backupCodes: true })).toEqual(["email"]);
    expect(otherWays(ALL, "passkey")).toEqual(["totp", "backup", "email"]);
    // No passkey for someone without one.
    expect(waysOf({ ...ALL, passkey: false })).not.toContain("passkey");
  });

  it("offers a code only when the account has one (canUseCode, ACA-2765)", () => {
    expect(canUseCode(PASSKEY_ONLY)).toBe(false);
    expect(canUseCode({ ...PASSKEY_ONLY, backupCodes: true })).toBe(true);
    expect(canUseCode(PASSKEY_ONLY_LOCK)).toBe(true);
    expect(canUseCode(ALL)).toBe(true);
    // A passkey this browser can't run is not a code either.
    expect(canUseCode({ ...PASSKEY_ONLY, passkeyUsable: false })).toBe(false);
  });

  it("opens on the passkey (not started) when this browser can use it, else a code", () => {
    expect(firstMode(ALL)).toBe("passkey");
    expect(firstMode({ ...ALL, passkeyUsable: false })).toBe("totp");
    expect(firstMode(NONE)).toBe("email");
  });

  it("a passkey-only account on a browser without passkeys opens on the choice", () => {
    const f = { ...PASSKEY_ONLY_LOCK, passkeyUsable: false };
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
      { kind: "error", message: "sign in again" },
    );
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

describe("the emailed code: the server's answer for this action, never the page's (CTO ruling 30 Nov)", () => {
  // `GET /identity/me/security` for an operator: the server says the emailed code can't confirm
  // and can't unlock (f3: operators keep the refusal).
  const operator = {
    passkeys: 1,
    totp: true,
    backupCodesRemaining: 4,
    emailCode: false,
    emailCodeUnlock: false,
  };

  it("ruling: a passkey-only member sees passkey + emailed code on the lock screen", () => {
    // The server's unlock answer for a passkey-only member is yes, whatever the flag.
    const member = {
      passkeys: 1,
      totp: false,
      backupCodesRemaining: null,
      emailCode: false,
      emailCodeUnlock: true,
    };
    const onLock = unlockFactorsOf(member, true, "unlock");
    expect(waysOf(onLock)).toEqual(["passkey", "email"]);
    expect(hasFallback(onLock)).toBe(true);
    // The same member's "Confirm it's you" with the flag off: no emailed code.
    expect(waysOf(unlockFactorsOf(member, true, "confirm"))).toEqual(["passkey"]);
  });

  it("ruling: a TOTP member sees no emailed code (the server says no)", () => {
    const totpMember = {
      passkeys: 0,
      totp: true,
      backupCodesRemaining: 8,
      emailCode: false,
      emailCodeUnlock: false,
    };
    for (const action of ["unlock", "confirm"] as const) {
      const f = unlockFactorsOf(totpMember, true, action);
      expect(waysOf(f)).toEqual(["totp", "backup"]);
      expect(waysOf(f)).not.toContain("email");
      // No passkey for someone without one.
      expect(waysOf(f)).not.toContain("passkey");
    }
  });

  it("ruling: an operator is never offered the emailed code, on the lock or in a confirm", () => {
    for (const action of ["unlock", "confirm"] as const) {
      const ops = unlockFactorsOf(operator, true, action);
      expect(waysOf(ops)).toEqual(["passkey", "totp", "backup"]);
      // Picking it anyway does nothing, and nothing is mailed.
      const t = setup(ops);
      t.flow.pick("email");
      t.flow.sendEmailCode();
      expect(t.flow.state().mode).toBe("passkey");
      expect(t.actions.sendEmailCode).not.toHaveBeenCalled();
    }
  });

  it("an older server that sends no answer reads as no", () => {
    const older = { passkeys: 1, totp: true, backupCodesRemaining: 4 };
    expect(waysOf(unlockFactorsOf(older, true, "unlock"))).not.toContain("email");
    expect(waysOf(unlockFactorsOf(older, true, "confirm"))).not.toContain("email");
  });

  it("lists it only because the server said yes (the flag, not a role)", () => {
    expect(waysOf(unlockFactorsOf({ ...operator, emailCode: true }, true, "confirm"))).toContain(
      "email",
    );
  });

  it("an operator with no authenticator and no backup codes has no fallback: the choice says so", () => {
    const passkeyOnly = unlockFactorsOf(
      { passkeys: 1, totp: false, backupCodesRemaining: null, emailCode: false },
      true,
      "unlock",
    );
    expect(waysOf(passkeyOnly)).toEqual(["passkey"]);
    expect(hasFallback(passkeyOnly)).toBe(false);
    expect(hasFallback(unlockFactorsOf(operator, true, "unlock"))).toBe(true);
    // A cancelled passkey still lands on the choice (with the line), never a dead end.
    expect(opensOnChoice(passkeyOnly)).toBe(false);
    expect(firstMode(passkeyOnly)).toBe("passkey");
  });

  it("an operator whose passkey can't run here, with nothing else: opens on the choice, starts nothing", async () => {
    const nothingHere = unlockFactorsOf(
      { passkeys: 1, totp: false, backupCodesRemaining: null, emailCode: false },
      false,
      "unlock",
    );
    expect(waysOf(nothingHere)).toEqual([]);
    expect(hasFallback(nothingHere)).toBe(false);
    expect(opensOnChoice(nothingHere)).toBe(true);
    const t = setup(nothingHere);
    expect(t.flow.state().choosing).toBe(true);
    t.flow.unlock();
    t.flow.pick("passkey");
    t.flow.sendEmailCode();
    await tick();
    expect(t.actions.passkey).not.toHaveBeenCalled();
    expect(t.actions.sendEmailCode).not.toHaveBeenCalled();
  });
});
