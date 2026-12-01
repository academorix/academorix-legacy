import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SecondFactorPanel } from "../second-factor-panel";
import type { UnlockFactors } from "../unlock-flow";

/*
 * The second step drawn once for the lock screen and every "Confirm it's you" (ACA-2901 rules,
 * ACA-2707 fallbacks on top). "Use another way" is there whenever the server's answer gives another
 * way (CTO ruling 30 Nov) and names the ways, never a count;
 * backup codes are a way beside a passkey too; "Can't use any of these?" shows under the choice
 * only where the page offers recovery (Ops). Nothing is called while it renders.
 */

function render(
  factors: UnlockFactors,
  opts: { onCantUse?: () => void; locale?: "en" | "ar" } = {},
) {
  const actions = {
    passkey: vi.fn(),
    code: vi.fn(),
    sendEmailCode: vi.fn(),
    reportPasskeyFailure: vi.fn(),
  };
  const html = renderToStaticMarkup(
    <I18nProvider
      catalogs={ACADEMORIX_CATALOGS}
      locale={opts.locale ?? "en"}
      locales={ACADEMORIX_LOCALES}
    >
      <SecondFactorPanel
        actions={actions}
        codeField={(p) => `[code:${p.label}]`}
        factors={factors}
        submitLabel="Confirm"
        onCantUse={opts.onCantUse}
        onDone={vi.fn()}
      />
    </I18nProvider>,
  );
  return { html, actions };
}

/** A passkey-only member on the lock screen: the server's unlock answer gives the emailed code. */
const PASSKEY_ONLY: UnlockFactors = {
  passkey: true,
  totp: false,
  backupCodes: false,
  passkeyUsable: true,
  emailCode: true,
};

describe("second-factor panel", () => {
  it("a passkey alone still offers another way; nothing starts by itself", () => {
    const r = render(PASSKEY_ONLY);
    expect(r.html).toContain("Confirm");
    expect(r.html).toMatch(/>Use another way<\/button>/);
    expect(r.html).not.toMatch(/\d+ other ways?/i);
    expect(r.actions.passkey).not.toHaveBeenCalled();
    expect(r.actions.sendEmailCode).not.toHaveBeenCalled();
    expect(r.actions.reportPasskeyFailure).not.toHaveBeenCalled();
  });

  it("a passkey alone where the server gives no emailed code: no Use another way (CTO ruling)", () => {
    const r = render({ ...PASSKEY_ONLY, emailCode: false });
    expect(r.html).not.toContain("Use another way");
    expect(r.html).not.toContain("Code by email");
    expect(r.actions.passkey).not.toHaveBeenCalled();
  });

  it("the choice names a passkey account's backup codes and the emailed code (ACA-2707)", () => {
    const r = render({ ...PASSKEY_ONLY, backupCodes: true, passkeyUsable: false });
    expect(r.html).toContain('role="group"');
    expect(r.html).toContain(">Backup code<");
    expect(r.html).toContain(">Code by email<");
    expect(r.html).not.toContain(">Passkey<");
  });

  it("recovery shows under the choice only where the page has it", () => {
    const blocked = { ...PASSKEY_ONLY, passkeyUsable: false };
    expect(render(blocked).html).not.toContain("Can&#x27;t use any of these?");
    expect(render(blocked, { onCantUse: vi.fn() }).html).toContain("Can&#x27;t use any of these?");
  });

  it("opens on the code when there is no passkey", () => {
    const r = render({ ...PASSKEY_ONLY, passkey: false, totp: true, backupCodes: true });
    expect(r.html).toContain("[code:Code from your authenticator app]");
    expect(r.html).toMatch(/>Use another way<\/button>/);
  });

  it("speaks Arabic", () => {
    const r = render(PASSKEY_ONLY, { locale: "ar", onCantUse: vi.fn() });
    expect(r.html).toContain("استخدم طريقة أخرى");
  });
});
