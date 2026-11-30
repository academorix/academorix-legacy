import { describe, expect, it } from "vitest";

import { renderAuthEmail, type AuthEmail } from "../services/mailer.service";

/*
 * ACA-1450 (ID-D12 follow-ups 14 and 18): the two mails that carry a sign-in code. The code is in
 * the body and never in the subject (a subject shows on a locked screen and in notification
 * previews); the console mail without a code stays a link-only mail; the Ops mail never names the
 * recipient's address.
 */

const CODE = "731942";
/** The code as a mail may print it: whole, or in two groups of three (`spacedCode`). */
const SHOWN = /731\s?942/;

describe("sign-in code mails", () => {
  for (const locale of ["en", "ar", "ru"] as const) {
    it(`the console link mail carries the code in the body, never in the subject (${locale})`, async () => {
      const input: AuthEmail = {
        kind: "magic_link",
        to: "code@example.test",
        url: "https://auth.example.test/api/auth/magic-link/verify?token=t",
        code: CODE,
      };
      const out = await renderAuthEmail(input, locale);
      expect(out.subject).not.toMatch(SHOWN);
      expect(out.text).toMatch(SHOWN);
    });

    it(`the console link mail without a code shows none (${locale})`, async () => {
      const withCode = await renderAuthEmail(
        {
          kind: "magic_link",
          to: "a@example.test",
          url: "https://auth.example.test/x",
          code: CODE,
        },
        locale,
      );
      const linkOnly = await renderAuthEmail(
        { kind: "magic_link", to: "a@example.test", url: "https://auth.example.test/x" },
        locale,
      );
      expect(linkOnly.text).not.toMatch(SHOWN);
      // A link-only mail does not promise a code.
      expect(linkOnly.subject).not.toBe(withCode.subject);
    });

    it(`the Ops mail carries its code in the body only and never the address (${locale})`, async () => {
      const input: AuthEmail = {
        kind: "operator_sign_in",
        to: "operator@example.test",
        url: "https://ops.example.test/sign-in/link#t=token",
        code: CODE,
        expiresInMinutes: 10,
      };
      const out = await renderAuthEmail(input, locale);
      expect(out.subject).not.toMatch(SHOWN);
      expect(out.text).toMatch(SHOWN);
      expect(out.text).not.toContain("operator@example.test");
    });
  }
});
