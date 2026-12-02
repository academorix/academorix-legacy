import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * Owner test round, 27 Nov 2026 (ui.md 5g.8, "A closed system prompt is not an error"): a closed,
 * cancelled or timed-out passkey prompt never shows the red line, an error name or a code. Cancelling
 * "Use a passkey" goes back to the email field with one neutral line; cancelling "Create a passkey"
 * carries on into the console; adding a passkey in settings says nothing on a cancel. A real failure
 * is one plain sentence, in every language, with no error name or brackets.
 */
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const catalog = (lang) =>
  JSON.parse(read(`../../../../../packages/figentra/i18n/assets/lang/${lang}.json`));
const LANGS = [
  "en",
  "ar",
  "ru",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "zh-Hans",
];
const ERROR_NAME =
  /\b(NotAllowed|Abort|InvalidState|Security|NotSupported|Unknown)Error\b|[()（）]/;

describe("passkey wording (ui.md 5g.8)", () => {
  it("no passkey line in any language names an error or carries brackets", () => {
    for (const lang of LANGS) {
      const c = catalog(lang);
      for (const [key, value] of Object.entries(c))
        if (key.startsWith("passkey.failure.") || key === "auth.signIn.passkeyNotUsed")
          assert.doesNotMatch(value, ERROR_NAME, `${lang} ${key}`);
    }
  });

  it("the neutral line and the sign-out toast exist in English and every full language", () => {
    for (const lang of ["en", "ar", "ru", "fr", "es", "pt-BR"]) {
      const c = catalog(lang);
      assert.ok(c["auth.signIn.passkeyNotUsed"], `${lang} passkeyNotUsed`);
      assert.ok(c["auth.signedOut.toast"], `${lang} signedOut.toast`);
    }
    assert.equal(
      catalog("en")["auth.signIn.passkeyNotUsed"],
      "Passkey not used. Sign in with your email instead.",
    );
    assert.equal(catalog("en")["auth.signedOut.toast"], "Signed out");
  });
});

describe("passkey cancel paths", () => {
  it("sign-in: a cancel is its own reason and lands on the email step's neutral line, never the error", () => {
    const session = read("../../src/components/console-session/console-session.tsx");
    assert.match(
      session,
      /isPasskeyCancel\(errorName\)\s*\?\s*\{ ok: false, reason: "cancelled" \}/,
    );
    const page = read("../../src/routes/sign-in.tsx");
    assert.doesNotMatch(page, /auth\.signIn\.error\.passkeyCancelled/);
    assert.match(
      page,
      /r\.reason === "cancelled"\) \{[\s\S]*?setStep\(\{ kind: back\.step \}\);\s*setNotice\(t\(back\.notice\)\);/,
    );
    const step = read("../../src/components/auth/sign-in/email-step.tsx");
    assert.match(
      step,
      /<p className="type-small text-muted" data-testid="sign-in-notice" role="status">/,
    );
  });

  it("the passkey offer carries on after a cancel; settings say nothing on one", () => {
    const offer = read("../../src/components/auth/sign-in/passkey-offer.tsx");
    // ACA-2765: through the one shared map, whose `cancelled` is `isPasskeyCancel`.
    assert.match(offer, /if \(failure\.cancelled\) return onDone\(\);/);
    const security = read("../../src/routes/me-security.tsx");
    assert.match(security, /else if \(line === null && !failure\.cancelled\)/);
  });

  it("a sign-out lands on sign-in: the old address only redirects there", () => {
    const router = read("../../src/app/router.tsx");
    assert.match(router, /\{ path: "signed-out", element: <Navigate replace to="\/sign-in" \/> \}/);
    assert.doesNotMatch(read("../../src/routes/auth-status.tsx"), /SignedOutPage/);
  });
});
