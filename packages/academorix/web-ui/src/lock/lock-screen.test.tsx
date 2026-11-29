import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { LockScreen, type LockCodeFieldProps } from "./lock-screen";
import type { UnlockFactors } from "./unlock-flow";

/*
 * The lock screen as rendered: who is signed in, the time, one Unlock and a quiet Sign out; no
 * prompt and no server call while it renders (the flow it drives is tested in unlock-flow.test.ts,
 * where "nothing starts by itself" is checked with timers and subscriptions too). English and
 * Arabic, the code path offered only where there is a code, and a loading state.
 */

const person = {
  name: "Lena Lock",
  publicId: "usr_lena",
  role: "Operator",
  place: "Academorix Ops",
};

function render(
  factors: UnlockFactors | null,
  locale: "en" | "ar" = "en",
  codeField: (p: LockCodeFieldProps) => string = (p) => `[code:${p.label}]`,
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
  backup: true,
  passkeyUsable: true,
  emailCode: false,
};

describe("lock screen", () => {
  it("shows who is signed in, Unlock and Sign out, and calls nothing while rendering", () => {
    const r = render(PASSKEY_AND_APP);
    expect(r.html).toContain("Lena Lock");
    expect(r.html).toContain("Operator · Academorix Ops");
    expect(r.html).toContain("Unlock");
    expect(r.html).toContain("Sign out");
    expect(r.html).toMatch(/aria-expanded="false"[^>]*>Use another way<\/button>/);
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

  it("opens on the code when the passkey can't be used here, with the passkey switch hidden", () => {
    const r = render({ ...PASSKEY_AND_APP, passkeyUsable: false });
    expect(r.html).toContain("[code:Code from your authenticator app]");
    expect(r.html).not.toContain("Use your passkey");
    // The other ways (the backup code) are behind "Use another way".
    expect(r.html).toMatch(/>Use another way<\/button>/);
  });

  it("a passkey-only account on a browser without passkeys: says so, Sign out stays", () => {
    const r = render({
      passkey: true,
      totp: false,
      backup: false,
      passkeyUsable: false,
      emailCode: false,
    });
    expect(r.html).toContain("This browser can&#x27;t use a passkey here");
    // No "Use another way": there is no other way this account may use.
    expect(r.html).not.toContain("Use another way");
    expect(r.html).not.toMatch(/use a code/i);
    expect(r.html).not.toMatch(/type="submit"/);
    expect(r.html).toContain("Sign out");
  });

  it("a member with no factor gets the emailed code", () => {
    const r = render({
      passkey: false,
      totp: false,
      backup: false,
      passkeyUsable: true,
      emailCode: true,
    });
    expect(r.html).toContain("[code:Code from your email]");
    expect(r.html).toContain("Email me a code");
  });

  it("the owner's account (one passkey, nothing else) offers no code it doesn't have (ACA-2707)", () => {
    const r = render({
      passkey: true,
      totp: false,
      backup: false,
      passkeyUsable: true,
      emailCode: false,
    });
    expect(r.html).toContain("Unlock");
    expect(r.html).not.toContain("Use another way");
    expect(r.html).not.toMatch(/use a code/i);
  });

  it("loads quietly before the factors are known", () => {
    const r = render(null);
    expect(r.html).toContain("Loading");
    expect(r.html).toContain("Sign out");
  });

  it("speaks Arabic", () => {
    const r = render(PASSKEY_AND_APP, "ar");
    expect(r.html).toContain("فتح القفل");
    expect(r.html).toContain("تسجيل الخروج");
    expect(r.html).toContain("استخدم طريقة أخرى");
  });
});
