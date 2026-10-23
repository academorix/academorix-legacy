import { describe, expect, it } from "vitest";

import { ACADEMY_FRAMED_KINDS, frameOf, renderAuthEmail, type AuthEmail } from "./mailer";

/*
 * Spec 057 V.14: verify-email, magic-link and reset-password take the academy frame only when
 * exactly one entitled academy is known; security mails stay Academorix-framed.
 */

const branding = (source: "academy" | "fallback") => ({
  academy: { id: "ten_x", name: "Harbour Lions", shortName: null },
  logoUrl: null,
  palette: null,
  theme: null,
  email: { fromName: "Harbour Lions", replyTo: null },
  defaultLocale: "en",
  pushAcademyName: true,
  logoOn: "light" as const,
  source,
});

describe("account mail framing (V.14)", () => {
  it("frames only an entitled academy", () => {
    expect(frameOf(branding("academy"))).toEqual({
      name: "Harbour Lions",
      logoUrl: null,
      palette: null,
    });
    expect(frameOf(branding("fallback"))).toBeNull();
    expect(frameOf(null)).toBeNull();
  });

  it("security mails never take an academy frame", () => {
    expect([...ACADEMY_FRAMED_KINDS].sort()).toEqual(
      ["magic_link", "reset_password", "verify_email"].sort(),
    );
    for (const k of ["new_sign_in", "password_breached", "account_exists"] as const)
      expect(ACADEMY_FRAMED_KINDS).not.toContain(k);
  });

  it("renders the academy band and 'on behalf of' when framed", async () => {
    const input: AuthEmail = {
      kind: "magic_link",
      to: "a@example.test",
      url: "http://localhost:3200/m?t=1",
    };
    const plain = await renderAuthEmail(input, "en");
    expect(plain.html).not.toContain("Harbour Lions");
    const framed = await renderAuthEmail(input, "en", frameOf(branding("academy")));
    expect(framed.html).toContain("Harbour Lions");
    expect(framed.html).toContain("http://localhost:3200/m?t=1");
  });
});
