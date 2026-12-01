import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  EMAIL_LOCALES,
  renderEmail,
  type AccountChangeEmailProps,
  type EmailChangeCodeEmailProps,
  type EmailChangeTakenEmailProps,
} from "../index";

/*
 * ACA-2771: the change-email mails. The code to the NEW address (the person's own request, and an
 * academy's proposal naming the academy) puts the code in the subject and the first line and never
 * links anywhere; the note to the owner of a taken address names nothing of the asker; the previous
 * address's account-change mail carries the undo link and says what it does, for how many days.
 * English and Arabic pinned by snapshots; every language has its own words.
 */

const self: EmailChangeCodeEmailProps = {
  code: "482913",
  validFor: { unit: "minutes", value: 15 },
  academyName: null,
  firstName: "Reem",
};
const proposal: EmailChangeCodeEmailProps = {
  ...self,
  validFor: { unit: "days", value: 7 },
  academyName: "Elite Sports Academy",
};
const taken: EmailChangeTakenEmailProps = {
  firstName: "Reem",
  at: "3 Oct 2026, 09:14 UTC",
  signInUrl: "https://auth.academorix.com/sign-in",
  resetUrl: "https://auth.academorix.com/forgot-password",
};
const UNDO =
  "https://auth.academorix.com/email/undo?token=sentinel-undo-token-never-real-0000000000";
const previous: AccountChangeEmailProps = {
  firstName: "Reem",
  change: "email_changed",
  at: "3 Oct 2026, 09:14 UTC",
  device: { browser: "Chrome", os: "macOS" },
  place: "United Arab Emirates",
  reviewUrl: "https://console.academorix.com/me/security",
  recoveryUrl: UNDO,
  undoDays: 7,
};

describe("email-change-code", () => {
  for (const locale of ["en", "ar"] as const)
    for (const [name, props] of [
      ["self", self],
      ["proposal", proposal],
    ] as const)
      it(`${name} in ${locale} (snapshot)`, async () => {
        const out = await renderEmail("email-change-code", { ...props, locale });
        expect(out.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
        expect({ subject: out.subject, text: out.text }).toMatchSnapshot();
      });

  it("puts the code in the subject and the first line, in every language", async () => {
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("email-change-code", { ...self, locale });
      expect(out.subject, locale).toContain(self.code);
      const first =
        out.text
          .trim()
          .split("\n")
          .find((l) => l.trim().length > 0) ?? "";
      expect(first, locale).toContain(self.code);
    }
  });

  it("a proposal names the academy and its days; the person's own request names neither", async () => {
    for (const locale of EMAIL_LOCALES) {
      const own = await renderEmail("email-change-code", { ...self, locale });
      const proposed = await renderEmail("email-change-code", { ...proposal, locale });
      expect(proposed.text, locale).toContain("Elite Sports Academy");
      expect(own.text, locale).not.toContain("Elite Sports Academy");
      expect(proposed.text, locale).toContain("7");
      expect(own.text, locale).toContain("15");
      expect(proposed.text, locale).not.toBe(own.text);
    }
  });

  it("links nowhere and carries no address: the code works only in the account that asked", async () => {
    for (const locale of EMAIL_LOCALES)
      for (const props of [self, proposal]) {
        const out = await renderEmail("email-change-code", { ...props, locale });
        for (const part of [out.subject, out.text, out.html]) {
          expect(part, locale).not.toMatch(/[?&](token|code|otp|key)=/i);
          expect(part, locale).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
        }
      }
  });

  it("every language has its own words", async () => {
    const en = await renderEmail("email-change-code", { ...self, locale: "en" });
    for (const locale of EMAIL_LOCALES.filter((l) => l !== "en")) {
      const out = await renderEmail("email-change-code", { ...self, locale });
      expect(out.subject, locale).not.toBe(en.subject);
      expect(out.text, locale).not.toBe(en.text);
    }
  });
});

describe("email-change-taken", () => {
  for (const locale of ["en", "ar"] as const)
    it(`in ${locale} (snapshot)`, async () => {
      const out = await renderEmail("email-change-taken", { ...taken, locale });
      expect(out.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
      expect({ subject: out.subject, text: out.text }).toMatchSnapshot();
    });

  it("says when, links to sign-in and reset, and carries no code, token or address", async () => {
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("email-change-taken", { ...taken, locale });
      expect(out.text, locale).toContain(taken.at);
      expect(out.html, locale).toContain(`href="${taken.signInUrl}"`);
      expect(out.html, locale).toContain(`href="${taken.resetUrl}"`);
      // No one-time code in the words (the markup's colours and icon are the frame's).
      for (const words of [out.subject, out.text]) expect(words, locale).not.toMatch(/\b\d{6,}\b/);
      for (const part of [out.subject, out.text, out.html]) {
        expect(part, locale).not.toMatch(/[?&](token|code|otp|key)=/i);
        expect(part, locale).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      }
    }
  });

  it("takes no prop that could carry the asker's address, name or account", () => {
    const src = readFileSync(
      fileURLToPath(new URL("../core/emails/email-change-taken.tsx", import.meta.url)),
      "utf8",
    );
    const props =
      src.split("export interface EmailChangeTakenEmailProps {")[1]?.split("\n}")[0] ?? "";
    const keys = [...props.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(["at", "firstName", "locale", "resetUrl", "signInUrl"].sort());
  });
});

describe("account-change for the previous address (the undo)", () => {
  for (const locale of ["en", "ar"] as const)
    it(`in ${locale} (snapshot)`, async () => {
      const out = await renderEmail("account-change", { ...previous, locale });
      expect({ subject: out.subject, text: out.text }).toMatchSnapshot();
    });

  it("links 'This wasn't me' to the undo and says what it does, with its days, in every language", async () => {
    for (const locale of EMAIL_LOCALES) {
      const withUndo = await renderEmail("account-change", { ...previous, locale });
      const plain = await renderEmail("account-change", {
        ...previous,
        recoveryUrl: "https://auth.academorix.com/forgot-password",
        undoDays: null,
        locale,
      });
      expect(withUndo.html, locale).toContain(`href="${UNDO}"`);
      expect(withUndo.text, locale).toContain("7");
      expect(withUndo.text, locale).not.toBe(plain.text);
      expect(plain.html, locale).not.toContain("email/undo");
    }
  });
});
