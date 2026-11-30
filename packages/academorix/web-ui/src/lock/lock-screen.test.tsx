import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { unlockFactorsOf } from "./factors";
import { LockScreen, type LockCodeFieldProps } from "./lock-screen";
import { SecondFactorPanel } from "./second-factor-panel";
import type { UnlockFactors } from "./unlock-flow";

/*
 * The lock screen as rendered: who is signed in, the time, one Unlock and a quiet Sign out; no
 * prompt and no server call while it renders (the flow it drives is tested in unlock-flow.test.ts,
 * where "nothing starts by itself" is checked with timers and subscriptions too). English, Arabic
 * and Russian; "Use another way" for every account that has another way, the ways named, the
 * emailed code always among them (ACA-2901); a loading state.
 */

const person = {
  name: "Lena Lock",
  publicId: "usr_lena",
  role: "Operator",
  place: "Academorix Ops",
};

function render(
  factors: UnlockFactors | null,
  locale: "en" | "ar" | "ru" = "en",
  codeField: (p: LockCodeFieldProps) => string = (p) => `[code:${p.label}]`,
  noOtherWay?: string,
) {
  const actions = { passkey: vi.fn(), code: vi.fn(), sendEmailCode: vi.fn() };
  const onUnlocked = vi.fn();
  const onSignOut = vi.fn();
  const html = renderToStaticMarkup(
    <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale={locale} locales={ACADEMORIX_LOCALES}>
      <LockScreen
        actions={actions}
        codeField={codeField}
        factors={factors}
        noOtherWay={noOtherWay}
        person={person}
        onSignOut={onSignOut}
        onUnlocked={onUnlocked}
      />
    </I18nProvider>,
  );
  return { html, actions, onUnlocked, onSignOut };
}

const PASSKEY_AND_APP: UnlockFactors = {
  passkey: true,
  totp: true,
  backupCodes: true,
  passkeyUsable: true,
};

describe("lock screen", () => {
  it("the idle lock opens no passkey prompt: Unlock, Sign out, and nothing called while rendering", () => {
    const r = render(PASSKEY_AND_APP);
    expect(r.html).toContain("Lena Lock");
    expect(r.html).toContain("Operator · Academorix Ops");
    expect(r.html).toContain("Unlock");
    expect(r.html).toContain("Sign out");
    expect(r.html).toMatch(/>Use another way<\/button>/);
    expect(r.html).toContain('aria-label="Lock screen"');
    expect(r.html).toContain("<time");
    // No prompt is open, no line is shown.
    expect(r.html).not.toContain("Waiting for your passkey");
    expect(r.html).not.toContain("Passkey not used");
    expect(r.actions.passkey).not.toHaveBeenCalled();
    expect(r.actions.code).not.toHaveBeenCalled();
    expect(r.actions.sendEmailCode).not.toHaveBeenCalled();
    expect(r.onUnlocked).not.toHaveBeenCalled();
  });

  it("never offers a count of other ways, only the way on screen by name", () => {
    const r = render(PASSKEY_AND_APP);
    expect(r.html).toContain(">Passkey<");
    expect(r.html).not.toMatch(/\d+ other ways?/i);
  });

  it("a passkey-only account (the staging lockout): Use another way is there", () => {
    const r = render({ passkey: true, totp: false, backupCodes: false, passkeyUsable: true });
    expect(r.html).toMatch(/>Use another way<\/button>/);
    expect(r.actions.passkey).not.toHaveBeenCalled();
  });

  it("a passkey this browser can't use: the choice names the ways, the emailed code among them", () => {
    const r = render({ passkey: true, totp: false, backupCodes: false, passkeyUsable: false });
    expect(r.html).toContain("This browser can&#x27;t use your passkey here");
    expect(r.html).toContain('role="group"');
    expect(r.html).toContain(">Code by email<");
    expect(r.html).toContain("Sign out");
    expect(r.actions.sendEmailCode).not.toHaveBeenCalled();
  });

  it("opens on the authenticator code when the passkey can't be used here", () => {
    const r = render({ ...PASSKEY_AND_APP, passkeyUsable: false });
    expect(r.html).toContain("[code:Code from your authenticator app]");
    expect(r.html).toContain(">Authenticator app<");
    expect(r.html).toMatch(/>Use another way<\/button>/);
  });

  it("a member with no factor gets the emailed code, and no empty choice", () => {
    const r = render({ passkey: false, totp: false, backupCodes: false, passkeyUsable: true });
    expect(r.html).toContain("[code:Code from your email]");
    expect(r.html).toContain("Email me a code");
    expect(r.html).not.toContain("Use another way");
  });

  it("loads quietly before the factors are known", () => {
    const r = render(null);
    expect(r.html).toContain("Loading");
    expect(r.html).toContain("Sign out");
  });

  it("speaks Arabic and Russian, naming the ways", () => {
    const ar = render(
      { passkey: true, totp: false, backupCodes: false, passkeyUsable: false },
      "ar",
    );
    expect(ar.html).toContain("تسجيل الخروج");
    expect(ar.html).toContain("رمز عبر البريد الإلكتروني");
    const ru = render(PASSKEY_AND_APP, "ru");
    expect(ru.html).toContain("Другой способ");
  });
});

describe("Ops never offers Code by email (ACA-2901 f3)", () => {
  const OPS_LINE = "No other way is set up on this account. Ask another operator for help.";
  const code = (p: LockCodeFieldProps) => `[code:${p.label}]`;
  // What the Ops lock screen and Confirm pass: the server's answer for an operator, read "server".
  const ops = (s: { passkeys: number; totp: boolean; backup: number | null }, usable: boolean) =>
    unlockFactorsOf(
      { passkeys: s.passkeys, totp: s.totp, backupCodesRemaining: s.backup, emailCode: false },
      usable,
      "server",
    );

  it("the Ops choice never shows Code by email", () => {
    // A passkey this browser can't run: the screen opens on the choice.
    const r = render(ops({ passkeys: 1, totp: false, backup: null }, false), "en", code, OPS_LINE);
    expect(r.html).toContain("Choose a way to confirm it&#x27;s you");
    expect(r.html).not.toContain("Code by email");
    expect(r.html).not.toContain("Email me a code");
    expect(r.actions.sendEmailCode).not.toHaveBeenCalled();
    // With the authenticator: the app's code, never the mailbox.
    const app = render(ops({ passkeys: 1, totp: true, backup: 3 }, false), "en", code, OPS_LINE);
    expect(app.html).toContain("[code:Code from your authenticator app]");
    expect(app.html).not.toContain("Code by email");
    expect(app.html).not.toContain("Email me a code");
  });

  it("an operator with no authenticator and no backup codes sees who can help, not an empty list", () => {
    const r = render(ops({ passkeys: 1, totp: false, backup: null }, false), "en", code, OPS_LINE);
    expect(r.html).toContain(OPS_LINE);
    // No empty group of ways.
    expect(r.html).not.toContain('role="group"');
    expect(r.html).toContain("Sign out");
    // A passkey that runs here: Unlock, no "Use another way", and the same line under it.
    const usable = render(
      ops({ passkeys: 1, totp: false, backup: null }, true),
      "en",
      code,
      OPS_LINE,
    );
    expect(usable.html).toContain(OPS_LINE);
    expect(usable.html).not.toContain("Use another way");
    expect(usable.html).not.toContain("Code by email");
    // In Arabic too, never the mailbox.
    const ar = render(ops({ passkeys: 1, totp: false, backup: null }, false), "ar", code, "x");
    expect(ar.html).not.toContain("رمز عبر البريد الإلكتروني");
  });

  it("an operator with an authenticator gets no 'ask another operator' line", () => {
    const html = renderToStaticMarkup(
      <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale="en" locales={ACADEMORIX_LOCALES}>
        <SecondFactorPanel
          actions={{ passkey: vi.fn(), code: vi.fn(), sendEmailCode: vi.fn() }}
          codeField={code}
          factors={ops({ passkeys: 1, totp: true, backup: 2 }, true)}
          noOtherWay={OPS_LINE}
          submitLabel="Confirm"
          onDone={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(html).toMatch(/>Use another way<\/button>/);
    expect(html).not.toContain(OPS_LINE);
  });

  it("the console still always shows Code by email, whatever the server says", () => {
    for (const emailCode of [false, true, undefined]) {
      const onConsole = unlockFactorsOf(
        { passkeys: 1, totp: false, backupCodesRemaining: null, emailCode },
        false,
      );
      const r = render(onConsole);
      expect(r.html).toContain(">Code by email<");
    }
  });
});
