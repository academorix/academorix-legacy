import { describe, expect, it } from "vitest";

import {
  ACADEMY_FRAMED_KINDS,
  frameOf,
  hintOfLink,
  renderAuthEmail,
  withFragmentLinks,
  type AuthEmail,
} from "../services/mailer.service";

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
      logoOn: "light",
      logoDarkUrl: null,
      palette: null,
      contact: null,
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
    // #65: the academy names the mail ("Sign in to Harbour Lions"), Academorix only when unframed.
    expect(framed.subject).toBe("Your Harbour Lions sign-in link");
    expect(framed.html).toContain("Sign in to Harbour Lions");
    expect(plain.subject).toBe("Your Academorix sign-in link");
  });
});

describe("the academy a link names (V.14)", () => {
  const origin = "https://console.academorix.com";
  const link = (cb: string) =>
    `https://api.academorix.com/auth/magic-link/verify?token=t&callbackURL=${encodeURIComponent(cb)}`;

  it("reads an invite, a workspace slug or a custom domain from the callback", () => {
    expect(
      hintOfLink(
        link("https://console.academorix.com/sign-up?verified=1&invite=ten_ab.cd"),
        origin,
      ),
    ).toEqual({ invite: "ten_ab.cd" });
    expect(
      hintOfLink(link("https://console.academorix.com/sign-in?workspace=Elite"), origin),
    ).toEqual({
      workspace: "elite",
    });
    expect(hintOfLink(link("https://elite.academorix.com/sign-in"), origin)).toEqual({
      workspace: "elite",
    });
    expect(hintOfLink(link("https://club.example.org/sign-in"), origin)).toEqual({
      host: "club.example.org",
    });
  });

  it("reads the invite an invitee is signing in to accept (the sign-in page's next)", () => {
    const next = encodeURIComponent("/invite/accept?token=ten_ab.cd");
    expect(hintOfLink(link(`https://console.academorix.com/sign-in?next=${next}`), origin)).toEqual(
      {
        invite: "ten_ab.cd",
      },
    );
    // Only the invite page of the same origin counts; any other destination names nothing.
    for (const other of ["/schedule", "//evil.example/invite/accept?token=ten_ab.cd"])
      expect(
        hintOfLink(
          link(`https://console.academorix.com/sign-in?next=${encodeURIComponent(other)}`),
          origin,
        ),
      ).toBeNull();
  });

  it("names nothing for the console itself, our own hosts or junk", () => {
    expect(hintOfLink(link("https://console.academorix.com/sign-in"), origin)).toBeNull();
    expect(
      hintOfLink(link("https://auth.academorix.com/sign-in"), origin, ["auth.academorix.com"]),
    ).toBeNull();
    expect(hintOfLink("not a url", origin)).toBeNull();
    expect(hintOfLink(link("https://a.b.academorix.com/"), origin)).toBeNull();
  });
});

describe("every account email's link carries its credential in the fragment (ACA-2952)", () => {
  it("moves a token or code out of the query, whoever built the link", () => {
    const verify = withFragmentLinks({
      kind: "verify_email",
      to: "a@example.test",
      url: "https://api.test/auth/verify-email?token=t1&callbackURL=https%3A%2F%2Fconsole.test%2F",
    });
    expect(verify.url).toBe(
      "https://api.test/auth/verify-email?callbackURL=https%3A%2F%2Fconsole.test%2F#token=t1",
    );
    const reset = withFragmentLinks({
      kind: "reset_password",
      to: "a@example.test",
      url: "https://auth.test/reset-password#token=t3",
    });
    expect(reset.url).toBe("https://auth.test/reset-password#token=t3");
    const plain = withFragmentLinks({
      kind: "account_exists",
      to: "a@example.test",
      url: "https://auth.test/sign-in",
    });
    expect(plain.url).toBe("https://auth.test/sign-in");
    // The app's magic link keeps the form its flag chose (identity.appLinksInFragment).
    const app = withFragmentLinks({
      kind: "magic_link",
      to: "a@example.test",
      url: "https://academorix.com/auth/magic?token=t4",
    });
    expect(app.url).toBe("https://academorix.com/auth/magic?token=t4");
  });
});
