import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ACCOUNT_CHANGES,
  EMAIL_LOCALES,
  accountChangeDevice,
  accountChangeLine,
  accountChangePushBody,
  renderEmail,
  type AccountChangeEmailProps,
} from "../index";

/*
 * ACA-2772: the one security email for every account change. Each change in English and Arabic is
 * pinned by a snapshot (subject, plain text, direction); every change in every language names the
 * change, the time, the device and the place and links "This wasn't me" to recovery; and no
 * rendering carries a code, a token, a sign-in link or an address.
 */

const base: Omit<AccountChangeEmailProps, "change"> = {
  firstName: "Reem",
  at: "3 Oct 2026, 09:14 UTC",
  device: { browser: "Chrome", os: "macOS" },
  place: "United Arab Emirates",
  reviewUrl: "https://console.academorix.com/me/security",
  recoveryUrl: "https://auth.academorix.com/forgot-password",
};

describe("account-change email", () => {
  for (const change of ACCOUNT_CHANGES)
    for (const locale of ["en", "ar"] as const)
      it(`${change} in ${locale} (snapshot)`, async () => {
        const out = await renderEmail("account-change", { ...base, change, locale });
        expect(out.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
        expect({ subject: out.subject, text: out.text }).toMatchSnapshot();
      });

  it("names the change, the time, the device and the place in every language", async () => {
    for (const locale of EMAIL_LOCALES)
      for (const change of ACCOUNT_CHANGES) {
        const out = await renderEmail("account-change", { ...base, change, locale });
        const line = accountChangeLine(change, locale);
        expect(out.subject, `${change}:${locale}`).toBe(line);
        expect(out.text, `${change}:${locale}`).toContain(line);
        expect(out.text, `${change}:${locale}`).toContain(base.at);
        expect(out.text, `${change}:${locale}`).toContain(accountChangeDevice(base.device, locale));
        expect(out.text, `${change}:${locale}`).toContain("United Arab Emirates");
        expect(out.html, `${change}:${locale}`).toContain(`href="${base.recoveryUrl}"`);
        expect(out.html, `${change}:${locale}`).toContain(`href="${base.reviewUrl}"`);
      }
  });

  it("gives every change its own line in every language, and a push body", () => {
    for (const locale of EMAIL_LOCALES) {
      const lines = ACCOUNT_CHANGES.map((c) => accountChangeLine(c, locale));
      expect(new Set(lines).size, locale).toBe(ACCOUNT_CHANGES.length);
      expect(accountChangePushBody(locale).length, locale).toBeGreaterThan(10);
    }
    for (const locale of EMAIL_LOCALES.filter((l) => l !== "en"))
      expect(accountChangeLine("passkey_added", locale), locale).not.toBe(
        accountChangeLine("passkey_added", "en"),
      );
  });

  it("an unknown device and place read as unknown, never blank", async () => {
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("account-change", {
        ...base,
        change: "session_revoked",
        device: null,
        place: null,
        locale,
      });
      expect(out.text, locale).toContain(accountChangeDevice(null, locale));
      expect(out.text, locale).not.toContain("undefined");
      expect(out.text, locale).not.toContain("null");
    }
  });

  it("carries no code, token, sign-in link or address in any language (grep)", async () => {
    for (const locale of EMAIL_LOCALES)
      for (const change of ACCOUNT_CHANGES) {
        const out = await renderEmail("account-change", { ...base, change, locale });
        // No one-time code (six digits or more) and no long secret-looking run in the words (the
        // markup's colours and inline icon are the frame's, the same in every mail).
        for (const words of [out.subject, out.text]) {
          expect(words, `${change}:${locale}`).not.toMatch(/\b\d{6,}\b/);
          expect(words, `${change}:${locale}`).not.toMatch(/[A-Za-z0-9_-]{40,}/);
        }
        for (const part of [out.subject, out.text, out.html]) {
          // No token or sign-in link: nothing carries a query with a credential.
          expect(part, `${change}:${locale}`).not.toMatch(/[?&](token|code|otp|key)=/i);
          // No address of anyone (the recipient's own is the envelope's, never the body's).
          expect(part, `${change}:${locale}`).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
        }
      }
  });

  it("takes no prop that could carry a code, a token or an address", () => {
    const src = readFileSync(
      fileURLToPath(new URL("../core/emails/account-change.tsx", import.meta.url)),
      "utf8",
    );
    const props = src.split("export interface AccountChangeEmailProps {")[1]?.split("\n}")[0] ?? "";
    const keys = [...props.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(
      [
        "at",
        "change",
        "device",
        "firstName",
        "locale",
        "place",
        "recoveryUrl",
        "reviewUrl",
        // ACA-2771: a number (the undo window's days), never a code, a token or an address.
        "undoDays",
      ].sort(),
    );
  });
});
