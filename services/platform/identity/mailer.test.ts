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
        expect(
          locale !== "ar" || out.html.includes('dir="rtl"'),
          "Arabic mail is right-to-left",
        ).toBe(true);
        expect(
          locale !== "ar" || /[\u0600-\u06FF]/.test(out.html),
          "Arabic mail has Arabic letters",
        ).toBe(true);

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

describe("step_up_code email", () => {
  for (const locale of ["en", "ar", "ru"] as const)
    it(`carries the code in the subject and the text in ${locale}`, async () => {
      const out = await renderAuthEmail(
        {
          kind: "step_up_code",
          to: "test@example.test",
          code: "482913",
          expiresInMinutes: 10,
          dedupe: "x",
        },
        locale,
      );
      expect(out.subject).toContain("482913");
      expect(out.text).toContain("482913");
      expect(out.text).not.toContain("test@example.test");
      expect(
        locale !== "ar" || out.html.includes('dir="rtl"'),
        "Arabic mail is right-to-left",
      ).toBe(true);
    });
});
