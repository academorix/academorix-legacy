import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SecondFactorPanel } from "./second-factor-panel";
import type { UnlockFactors } from "./unlock-flow";

/*
 * ACA-2707: the second step drawn once for the lock screen and every "Confirm it's you". "Use
 * another way" appears only when the account has another way; "Can't use any of these?" only where
 * the page offers recovery (Ops). Nothing is called while it renders.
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

const PASSKEY_ONLY: UnlockFactors = {
  passkey: true,
  totp: false,
  backup: false,
  passkeyUsable: true,
  emailCode: false,
};

describe("second-factor panel", () => {
  it("a passkey with backup codes offers another way; nothing starts by itself", () => {
    const r = render({ ...PASSKEY_ONLY, backup: true });
    expect(r.html).toContain("Confirm");
    expect(r.html).toMatch(/>Use another way<\/button>/);
    expect(r.actions.passkey).not.toHaveBeenCalled();
    expect(r.actions.reportPasskeyFailure).not.toHaveBeenCalled();
  });

  it("a passkey alone offers no other way, but recovery where the page has it", () => {
    const plain = render(PASSKEY_ONLY);
    expect(plain.html).not.toContain("Use another way");
    expect(plain.html).not.toContain("Can&#x27;t use any of these?");
    const ops = render(PASSKEY_ONLY, { onCantUse: vi.fn() });
    expect(ops.html).toContain("Can&#x27;t use any of these?");
  });

  it("opens on the code when there is no passkey", () => {
    const r = render({ ...PASSKEY_ONLY, passkey: false, totp: true, backup: true });
    expect(r.html).toContain("[code:Code from your authenticator app]");
    expect(r.html).toMatch(/>Use another way<\/button>/);
  });

  it("speaks Arabic", () => {
    const r = render({ ...PASSKEY_ONLY, backup: true }, { locale: "ar", onCantUse: vi.fn() });
    expect(r.html).toContain("استخدم طريقة أخرى");
  });
});
