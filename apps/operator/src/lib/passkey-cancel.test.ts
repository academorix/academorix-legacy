// CTO ruling 28 Nov 2026 (ACA-2521): Ops handles a closed passkey prompt the way the console does
// (ui.md 5g.8, "A closed system prompt is not an error"): sign-in and set-up from the one shared
// `isPasskeyCancel`, "confirm it's you" from the shared lock screen's unlock flow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { afterPasskeyCancel } from "./sign-in.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const SIGN_IN = read("../screens/sign-in.tsx");
const CONFIRM = read("../components/confirm-factor.tsx");
const SETUP = read("../components/two-step-setup.tsx");
// "Confirm it's you" draws the shared second step (ACA-2901, ACA-2707), which runs the unlock flow.
const PANEL = read("../../../../packages/academorix/web-ui/src/lock/second-factor-panel.tsx");
const catalog = (lang: string): Record<string, string> =>
  JSON.parse(read(`../../../../packages/figentra/i18n/locales/${lang}.json`));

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
  // "Confirm it's you" draws the shared second step (SecondFactorPanel, ACA-2901 with the ACA-2707
  // fallbacks), whose unlock flow reads the cancel itself.
  assert.match(
    CONFIRM,
    /import \{[^}]*\bSecondFactorPanel\b[^}]*\} from "@academorix\/web-ui\/lock";/,
  );
  assert.match(CONFIRM, /<SecondFactorPanel\b/);
  assert.match(PANEL, /import \{[^}]*\bcreateUnlockFlow\b[^}]*\} from "\.\/unlock-flow";/);
  assert.match(PANEL, /notice\.kind === "passkey_not_used"/);
  for (const [name, source] of [
    ["sign-in", SIGN_IN],
    ["confirm-factor", CONFIRM],
    ["second-factor-panel", PANEL],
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

test("confirm it's you: a cancel is a neutral line on the choice, a real failure one plain sentence", () => {
  // The shared panel (ACA-2901): a cancel is muted with role=status, any other failure an alert.
  assert.match(
    PANEL,
    /notice\.kind === "passkey_not_used" \|\| notice\.kind === "email_sent"\)\s+return \(\s+<p className="text-center text-sm text-muted" role="status">/,
  );
  assert.match(PANEL, /<p className="text-center text-sm text-danger" role="alert">/);
  // The code field is never marked invalid by a cancel: only a refused code turns it red.
  assert.match(
    PANEL,
    /errorMessage: s\.notice\?\.kind === "bad_code" \? t\("lock\.badCode"\) : null/,
  );
  assert.match(PANEL, /s\.notice\?\.kind === "bad_code" \? "invalid" : "idle"/);
  // "Use another way" is always drawn while there is another way, and it names the ways.
  assert.match(PANEL, /\{ways\.length > 1 \? \(/);
  assert.match(PANEL, /t\("lock\.useAnotherWay"\)/);
  assert.doesNotMatch(CONFIRM, /useEffect\(\(\) => \{[^}]*\.unlock\(\)/);
  // Ops draws no notice of its own around it (ACA-2707).
  assert.doesNotMatch(CONFIRM, /passkey_not_used|text-danger|role="alert"/);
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
