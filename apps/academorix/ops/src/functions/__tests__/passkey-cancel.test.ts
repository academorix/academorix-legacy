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
// "Confirm it's you" draws the shared second step (ACA-2901, ACA-2707), which runs the unlock flow.
const PANEL = read(
  "../../../../../../packages/platform/web-ui/src/core/lock/second-factor-panel.tsx",
);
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
      // ACA-2765: the one shared map (`passkeyFailure`), whose `cancelled` is `isPasskeyCancel`.
      /import \{[^}]*\bpasskeyFailure\b[^}]*\} from "@academorix\/identity";/,
      name,
    );
  // "Confirm it's you" draws the shared second step (SecondFactorPanel, ACA-2901 with the ACA-2707
  // fallbacks), whose unlock flow reads the cancel itself through the one shared map (ACA-2765).
  assert.match(
    CONFIRM,
    /import \{[^}]*\bSecondFactorPanel\b[^}]*\buseUnlockActions\b[^}]*\} from "@academorix\/web-ui\/lock";/,
  );
  assert.match(CONFIRM, /useUnlockActions\(\{ app: "ops" \}\)/);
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

test("confirm it's you: a cancel is a neutral line, a real failure one plain sentence", () => {
  // The shared panel words both from the one map and announces them by kind (ACA-2765).
  assert.match(PANEL, /const role = passkeyFailureRole\(line\);/);
  assert.match(PANEL, /role === "status" \? "text-muted" : "text-danger"/);
  assert.match(PANEL, /role=\{role\}/);
  assert.match(PANEL, /t\(passkeyFailureCopyKey\(line, \{ otherWay: hasOtherWay \}\)\)/);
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
  assert.match(SETUP, /if \(isIdentityError\(err, "cancelled"\) \|\| failure\.cancelled\) return;/);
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
