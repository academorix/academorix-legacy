import { IdentityError } from "@academorix/identity";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { authErrorKey, passkeyCancelled, signInNotice } from "../auth-errors.function";

/*
 * CTO ruling 28 Nov 2026 (ACA-2521): the phone handles a closed passkey sheet the way the console
 * does (ui.md 5g.8, "A closed system prompt is not an error"), through the one shared
 * `isPasskeyCancel` in @academorix/identity. Sign-in goes back to the email field (the address kept)
 * with one neutral line under it, from either step, as the console's `passkeyCancelled()` does; the
 * offer and Settings → Passkeys carry on quietly; a real failure is one plain sentence.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const named = (name: string) => Object.assign(new Error("x"), { name });

describe("a closed passkey sheet (ui.md 5g.8)", () => {
  it("is a cancel for a dismissed, aborted or cancelled sheet and nothing else", () => {
    expect(passkeyCancelled(named("NotAllowedError"))).toBe(true);
    expect(passkeyCancelled(named("AbortError"))).toBe(true);
    expect(passkeyCancelled(new IdentityError("cancelled"))).toBe(true);
    for (const name of ["SecurityError", "InvalidStateError", "NotSupportedError"])
      expect(passkeyCancelled(named(name))).toBe(false);
    expect(passkeyCancelled(new IdentityError("network"))).toBe(false);
  });

  it("sign-in: a cancelled passkey gives the one neutral line, never an error key", () => {
    expect(signInNotice(named("NotAllowedError"), "passkey")).toBe("auth.signIn.passkeyNotUsed");
    expect(authErrorKey(named("NotAllowedError"), "passkey")).toBeNull();
    expect(authErrorKey(named("AbortError"), "passkey")).toBeNull();
    // A closed social sheet stays quiet; a real passkey failure is not a notice.
    expect(signInNotice(new IdentityError("cancelled"), "social")).toBeNull();
    expect(signInNotice(named("NotSupportedError"), "passkey")).toBeNull();
    // ACA-2765: the one shared map's line (the phone says "This device"; signing in has other ways).
    expect(authErrorKey(named("NotSupportedError"), "passkey")).toBe(
      "passkey.failure.notSupportedDeviceOther",
    );
    // Adding a passkey offers no other way, and an authenticator that already holds one says so.
    expect(authErrorKey(named("NotSupportedError"), "passkey", "register")).toBe(
      "passkey.failure.notSupportedDevice",
    );
    expect(authErrorKey(named("InvalidStateError"), "passkey", "register")).toBe(
      "passkey.failure.alreadyHere",
    );
  });

  it("every phone passkey site reads a cancel through the shared helper", () => {
    const signIn = read("../../app/sign-in.tsx");
    // A cancel from the email step or the methods step returns to the email field with the line.
    expect(signIn).toMatch(
      /const neutral = signInNotice\(e, method\);\s+if \(neutral\) \{\s+setStep\("email"\);\s+return setNotice\(t\(neutral\)\);\s+\}/,
    );
    expect(signIn).toMatch(/testID="signIn\.notice"/);
    // The line is drawn under the email field only, never on the methods step.
    expect(signIn.match(/\{noticeLine\}/g)).toHaveLength(1);
    const emailStep = signIn.slice(
      signIn.indexOf('testID="signIn.screen"'),
      signIn.indexOf('testID="signIn.methods"'),
    );
    expect(emailStep).toMatch(/testID="signIn\.email"[\s\S]*\{noticeLine\}/);
    // The address is kept: the cancel path never clears it.
    expect(signIn).not.toMatch(/setEmail\(""\)/);
    const add = read("../../app/security/passkeys.tsx");
    expect(add).toMatch(/if \(passkeyCancelled\(e\)\) return;/);
    const offer = read("../../app/security/add-passkey.tsx");
    expect(offer).toMatch(/if \(passkeyCancelled\(e\)\) return router\.back\(\);/);
    for (const source of [signIn, add, offer, read("../auth-errors.function.ts")])
      expect(source).not.toMatch(/"(NotAllowedError|AbortError)"/);
  });
});
