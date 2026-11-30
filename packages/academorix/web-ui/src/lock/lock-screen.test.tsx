import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { LockScreen, type LockCodeFieldProps } from "./lock-screen";
import { UnlockNoticeLine } from "./second-factor-panel";
import { canUseCode, type UnlockFactors, type UnlockNotice } from "./unlock-flow";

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

/*
 * ACA-2765: the lines a failed passkey leaves under the lock screen's Unlock, from the one shared
 * map, for the owner's passkey-only account (no code, so no "use a code" or "another way" anywhere)
 * and for an account with another way. The flow that produces each notice is unlock-flow.test.ts's.
 */
function line(notice: UnlockNotice, factors: UnlockFactors, locale: "en" | "ar" = "en") {
  return renderToStaticMarkup(
    <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale={locale} locales={ACADEMORIX_LOCALES}>
      <UnlockNoticeLine hasOtherWay={canUseCode(factors)} notice={notice} />
    </I18nProvider>,
  );
}

const PASSKEY_ONLY: UnlockFactors = {
  passkey: true,
  totp: false,
  backup: false,
  passkeyUsable: true,
  emailCode: false,
};

const FAILURES: UnlockNotice[] = [
  { kind: "passkey_not_used" },
  { kind: "passkey_failed", failure: "other_address" },
  { kind: "passkey_failed", failure: "none_here" },
  { kind: "passkey_failed", failure: "not_supported" },
  { kind: "passkey_failed", failure: "failed" },
];

describe("lock screen: a failed passkey (ACA-2765)", () => {
  it("a passkey-only account is never told to use a code or another way", () => {
    for (const notice of FAILURES) {
      const html = line(notice, PASSKEY_ONLY);
      expect(html).not.toMatch(/code/i);
      expect(html).not.toMatch(/another way/i);
    }
    expect(line({ kind: "passkey_not_used" }, PASSKEY_ONLY)).toContain(
      "The passkey prompt was closed or timed out. Try again.",
    );
  });

  it("an account with another way is offered it", () => {
    expect(line({ kind: "passkey_not_used" }, PASSKEY_AND_APP)).toContain(
      "The passkey prompt was closed or timed out. Try again or use another way.",
    );
    expect(line({ kind: "passkey_failed", failure: "failed" }, PASSKEY_AND_APP)).toContain(
      "Try again or use another way.",
    );
  });

  it("a cancel is announced politely, a real failure at once", () => {
    const cancel = line({ kind: "passkey_not_used" }, PASSKEY_ONLY);
    expect(cancel).toContain('role="status"');
    expect(cancel).toContain("text-muted");
    const security = line({ kind: "passkey_failed", failure: "other_address" }, PASSKEY_ONLY);
    expect(security).toContain('role="alert"');
    expect(security).toContain("text-danger");
    expect(security).toContain("This passkey belongs to another Academorix address.");
    expect(security).not.toContain("SecurityError");
  });

  it("speaks Arabic, still without a code for a passkey-only account", () => {
    const html = line({ kind: "passkey_not_used" }, PASSKEY_ONLY, "ar");
    expect(html).toContain("أُغلقت نافذة مفتاح المرور أو انتهت مهلتها. حاول مرة أخرى.");
    expect(html).not.toContain("طريقة أخرى");
  });
});
