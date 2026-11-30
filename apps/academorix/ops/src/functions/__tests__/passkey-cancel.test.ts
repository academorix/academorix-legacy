// CTO ruling 28 Nov 2026 (ACA-2521): Ops handles a closed passkey prompt the way the console does
// (ui.md 5g.8, "A closed system prompt is not an error"): sign-in and set-up from the one shared
// `isPasskeyCancel`, "confirm it's you" from the shared lock screen's unlock flow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { afterPasskeyCancel } from "../sign-in.function.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const SIGN_IN = read("../../screens/sign-in.tsx");
const CONFIRM = read("../../components/confirm-factor/confirm-factor.tsx");
const SETUP = read("../../components/two-step-setup/two-step-setup.tsx");
const catalog = (lang: string): Record<string, string> =>
  JSON.parse(read(`../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`));

test("sign-in: a cancel on the address step sends the emailed code, or asks for the address", () => {
  assert.deepEqual(afterPasskeyCancel("email", " op@figentra.com "), { kind: "send_code" });
  assert.deepEqual(afterPasskeyCancel("email", ""), {
    kind: "notice",
    line: "ops.signIn.passkeyFallback",
    focusEmail: true,
  });
});

test("sign-in: a cancel on a later step stays there with one neutral line", () => {
  assert.deepEqual(afterPasskeyCancel("code", "op@figentra.com"), {
    kind: "notice",
    line: "ops.confirm.passkeyCancelledCode",
    focusEmail: false,
  });
  for (const step of ["emailCode", "backup"] as const)
    assert.deepEqual(afterPasskeyCancel(step, "op@figentra.com"), {
      kind: "notice",
      line: "auth.signIn.error.passkeyCancelled",
      focusEmail: false,
    });
});

test("every passkey site reads a cancel through a shared helper, never a list of error names", () => {
  for (const [name, source] of [
    ["sign-in", SIGN_IN],
    ["two-step-setup", SETUP],
  ] as const)
    assert.match(
      source,
      /import \{[^}]*\bisPasskeyCancel\b[^}]*\} from "@academorix\/identity";/,
      name,
    );
  // "Confirm it's you" runs the shared lock screen's unlock flow, which reads the cancel itself.
  assert.match(
    CONFIRM,
    /import \{[^}]*\bcreateUnlockFlow\b[^}]*\} from "@academorix\/web-ui\/lock";/,
  );
  assert.match(CONFIRM, /notice\?\.kind === "passkey_not_used"/);
  for (const [name, source] of [
    ["sign-in", SIGN_IN],
    ["confirm-factor", CONFIRM],
    ["two-step-setup", SETUP],
  ] as const)
    assert.doesNotMatch(source, /"(NotAllowedError|AbortError)"/, name);
});

test("sign-in: the cancel line is neutral (muted, role=status) and never marks a field invalid", () => {
  assert.match(SIGN_IN, /const next = afterPasskeyCancel\(step, email\);/);
  assert.match(SIGN_IN, /setProblem\(\{ text: t\(next\.line\), detail: null, neutral: true \}\);/);
  assert.match(SIGN_IN, /role=\{problem\.neutral \? "status" : "alert"\}/);
  assert.match(
    SIGN_IN,
    /problem\.neutral \? "space-y-1 text-sm text-muted" : "space-y-1 text-sm text-danger"/,
  );
  assert.doesNotMatch(SIGN_IN, /isInvalid=\{Boolean\(problem\)\}/);
});

test("confirm it's you: a cancel is a neutral line, a real failure one plain sentence", () => {
  assert.match(
    CONFIRM,
    /notice\?\.kind === "passkey_not_used"\s+\? t\(totp \? "ops\.confirm\.passkeyCancelledCode" : "ops\.confirm\.passkeyNotUsed"\)/,
  );
  assert.match(CONFIRM, /const quiet = notice\?\.kind === "passkey_not_used";/);
  assert.match(CONFIRM, /className=\{quiet \? "text-sm text-muted" : "text-sm text-danger"\}/);
  assert.match(CONFIRM, /role=\{quiet \? "status" : "alert"\}/);
  // The code field is never marked invalid by a cancel: only a refused code turns it red.
  assert.match(CONFIRM, /errorMessage=\{quiet \? null : line\}/);
  assert.match(CONFIRM, /notice\?\.kind === "bad_code" \? "invalid"/);
  assert.doesNotMatch(
    CONFIRM,
    /t\(totp \? "ops\.confirm\.passkeyCancelledCode" : "auth\.signIn\.error\.passkeyCancelled"\)/,
  );
});

test("setting up a passkey: a cancel leaves the choice on screen and says nothing", () => {
  assert.match(
    SETUP,
    /if \(isIdentityError\(err, "cancelled"\) \|\| isPasskeyCancel\(name\)\) return;/,
  );
});

test("the passkey-only confirm line exists in every full language and names no error", () => {
  const ERROR_NAME =
    /\b(NotAllowed|Abort|InvalidState|Security|NotSupported|Unknown)Error\b|[()（）]/;
  for (const lang of ["en", "ar", "ru", "fr", "es", "pt-BR"]) {
    const line = catalog(lang)["ops.confirm.passkeyNotUsed"];
    assert.ok(line, `${lang} ops.confirm.passkeyNotUsed`);
    assert.doesNotMatch(line, ERROR_NAME, lang);
  }
});
