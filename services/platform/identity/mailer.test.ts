import { describe, expect, it } from "vitest";

import { renderAuthEmail, type AuthEmail } from "./mailer";

/*
 * Factor-added / factor-removed emails: the mailer renders the factor-changed
 * template (EN + AR + RU) with the console links (/me/security, /forgot-password),
 * Arabic shows RTL and Arabic letters, subjects differ by kind + factor, and the
 * text part never contains the recipient address.
 */

describe("factor_added and factor_removed emails", () => {
  const cases: Array<{
    kind: "factor_added" | "factor_removed";
    factor: "totp" | "passkey" | "backup_codes";
  }> = [
    { kind: "factor_added", factor: "totp" },
    { kind: "factor_removed", factor: "passkey" },
    { kind: "factor_added", factor: "backup_codes" },
  ];

  for (const c of cases)
    for (const locale of ["en", "ar", "ru"] as const)
      it(`renders ${c.kind} ${c.factor} in ${locale}`, async () => {
        const input: AuthEmail = {
          kind: c.kind,
          to: "test@example.test",
          factor: c.factor,
          at: new Date("2026-10-14T09:30:00Z"),
          firstName: "Layla",
          dedupe: "test-dedupe",
        };
        const out = await renderAuthEmail(input, locale);

        // Subject is non-empty.
        expect(out.subject.length).toBeGreaterThan(5);

        // HTML contains both console links.
        expect(out.html).toContain("/me/security");
        expect(out.html).toContain("/forgot-password");

        // Arabic has RTL and Arabic letters.
        if (locale === "ar") {
          expect(out.html).toContain('dir="rtl"');
          expect(out.html).toMatch(/[\u0600-\u06FF]/);
        }

        // Text part never contains the recipient address.
        expect(out.text).not.toContain("test@example.test");

        // Reasonable length.
        expect(out.text.length).toBeGreaterThan(20);
      });

  it("subject differs by kind and factor", async () => {
    const addedTotp: AuthEmail = {
      kind: "factor_added",
      to: "a@example.test",
      factor: "totp",
      at: new Date("2026-10-14T09:30:00Z"),
      firstName: null,
      dedupe: "d1",
    };
    const removedPasskey: AuthEmail = {
      kind: "factor_removed",
      to: "b@example.test",
      factor: "passkey",
      at: new Date("2026-10-14T09:30:00Z"),
      firstName: null,
      dedupe: "d2",
    };

    const enAdded = await renderAuthEmail(addedTotp, "en");
    const enRemoved = await renderAuthEmail(removedPasskey, "en");

    expect(enAdded.subject).not.toBe(enRemoved.subject);
    expect(enAdded.subject).toContain("authenticator app");
    expect(enAdded.subject).toContain("added");
    expect(enRemoved.subject).toContain("passkey");
    expect(enRemoved.subject).toContain("removed");
  });

  it("Russian locale renders with Cyrillic characters", async () => {
    const input: AuthEmail = {
      kind: "factor_added",
      to: "test@example.test",
      factor: "passkey",
      at: new Date("2026-10-14T09:30:00Z"),
      firstName: "Александр",
      dedupe: "test",
    };
    const out = await renderAuthEmail(input, "ru");

    expect(out.subject.length).toBeGreaterThan(5);
    expect(out.text).toMatch(/[\u0400-\u04FF]/);
    expect(out.html).toContain('dir="ltr"');
    expect(out.html).toContain("/me/security");
    expect(out.html).toContain("/forgot-password");
  });
});

describe("password_changed email", () => {
  const input: AuthEmail = {
    kind: "password_changed",
    to: "test@example.test",
    at: new Date("2026-10-14T09:30:00Z"),
    firstName: "Layla",
    dedupe: "usr:1",
  };

  for (const locale of ["en", "ar", "ru"] as const)
    it(`renders in ${locale} with the security links and no address`, async () => {
      const out = await renderAuthEmail(input, locale);
      expect(out.subject.length).toBeGreaterThan(5);
      expect(out.html).toContain("/me/security");
      expect(out.html).toContain("/forgot-password");
      expect(out.text).not.toContain("test@example.test");
      expect(out.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
    });

  it("names the change in the English subject", async () => {
    expect((await renderAuthEmail(input, "en")).subject).toBe(
      "Your Academorix password was changed",
    );
  });
});

describe("sign-in mails that carry a typed code", () => {
  const code = "482916";
  const inputs: AuthEmail[] = [
    { kind: "magic_link", to: "t@example.test", url: "https://auth.example.test/l?t=abc", code },
    {
      kind: "operator_sign_in",
      to: "t@example.test",
      url: "https://ops.example.test/sign-in/link#t=abc",
      code,
      expiresInMinutes: 10,
    },
  ];
  for (const input of inputs)
    for (const locale of ["en", "ar", "ru"] as const)
      it(`${input.kind} in ${locale}: the code is in the body, never in the subject`, async () => {
        const out = await renderAuthEmail(input, locale);
        expect(out.subject).not.toContain(code);
        // The magic-link mail shows the code in two groups of three ("482 916").
        const shown = new RegExp(`${code.slice(0, 3)} ?${code.slice(3)}`);
        expect(out.html).toMatch(shown);
        expect(out.text).toMatch(shown);
      });

  it("a magic link without a code renders no code block", async () => {
    const out = await renderAuthEmail(
      { kind: "magic_link", to: "t@example.test", url: "https://auth.example.test/l?t=abc" },
      "en",
    );
    expect(out.text).not.toMatch(/\b\d{6}\b/);
  });
});
