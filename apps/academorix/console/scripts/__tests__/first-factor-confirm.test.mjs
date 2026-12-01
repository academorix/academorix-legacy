import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * ACA-2769 D1 / D2: identity refuses a first passkey or authenticator from a session that has not
 * confirmed lately (for an account with no factor, the code emailed to its own address). Every
 * console place that sets up or finishes a factor therefore runs through `useConfirmThenRetry`, so
 * the refusal opens "Confirm it's you" and the set-up runs once more, instead of dead-ending on a
 * line or reading as a wrong code.
 */
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const offer = read("../../src/components/auth/sign-in/passkey-offer.tsx");
const security = read("../../src/routes/me-security.tsx");

/** Every call of `identity.<method>(` in the source, with whether `retry.run(` wraps it. */
function calls(src, method) {
  const out = [];
  const re = new RegExp(`identity\\.${method}\\(`, "g");
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const before = src.slice(Math.max(0, m.index - 120), m.index);
    out.push(/retry\.run\([^;]*\(\)\s*=>\s*$/.test(before));
  }
  return out;
}

describe("a first factor is set up through Confirm it's you", () => {
  it("the one-time passkey offer asks for the passkey through it and shows its dialog", () => {
    assert.deepEqual(calls(offer, "registerPasskey"), [true]);
    assert.match(offer, /\{retry\.dialog\}/);
    // A refusal is its own line, never a passkey error; a closed dialog carries on.
    assert.match(offer, /offerFailure\(retry\.message\(e\)\)/);
  });

  it("settings: adding a passkey, turning on two-step and its first code all go through it", () => {
    assert.deepEqual(calls(security, "registerPasskey"), [true]);
    // "Turn on" with a password and without one.
    assert.deepEqual(calls(security, "enrollTwoFactor"), [true, true]);
    assert.deepEqual(calls(security, "confirmTwoFactor"), [true]);
  });

  it("a refusal on the first code is not read as a wrong code", () => {
    assert.match(
      security,
      /const line = refusalLine\(err, retry, t\);\s*if \(line !== ""\) setError\(line \?\? t\("auth\.twoFactor\.invalid"\)\);/,
    );
  });

  it("the line for an account with no factor names the emailed code, in every language that has the general one", () => {
    for (const lang of ["en", "ar", "ru", "fr", "es", "pt-BR", "ur", "hi"]) {
      const words = JSON.parse(
        read(`../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
      );
      assert.equal(typeof words["auth.error.confirmWithEmailedCode"], "string", lang);
      assert.notEqual(
        words["auth.error.confirmWithEmailedCode"],
        words["auth.error.secondFactorRequired"],
        lang,
      );
    }
  });
});
