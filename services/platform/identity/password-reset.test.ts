import { describe, expect, it } from "vitest";
import { toPublicId } from "@academorix/db";
import { identity, support } from "~encore/clients";

import { idem, testSlug } from "../../lib/testing";
import { supportWorld } from "../support/test-world";
import { getAuth, opsOrigin, resetPageURLFor } from "./better-auth";
import { db } from "./db";
import { devOutboxEntry, renderAuthEmail, type AuthEmail } from "./mailer";
import { RESET_LIMITS } from "./password-reset";
import { deviceHash, deviceLabel, noteSignIn } from "./sign-in-alert";

/*
 * Account email end to end: the mailer's kinds render with the React Email templates (EN + AR);
 * "Forgot password?" emails a console link with a token, the token sets a new password and the
 * old one stops working; every address gets the same answer; the new-sign-in alert fires only
 * for a new device of a verified account. ResendApiKey is unset in tests: delivery is skipped
 * and the link is read back from the local dev outbox (never logged).
 */

const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const OLD = "correct horse battery staple";
const NEW = "a brand new long passphrase";
const email = (label: string) => `${testSlug(label)}@example.test`;

async function verifiedAccount(label: string, locale: "en" | "ar" = "en") {
  const address = email(label);
  await identity.registerAccount({
    email: address,
    password: OLD,
    firstName: "Layla",
    lastName: "Haddad",
    locale,
    callbackURL: CALLBACK,
  });
  const entry = devOutboxEntry(address)!;
  const token = new URL(entry.url).searchParams.get("token")!;
  await getAuth().api.verifyEmail({ query: { token } });
  const u = await db.queryRow<{ id: string; locale: string | null }>`
    SELECT id, locale FROM "user" WHERE email = ${address}`;
  return { address, userId: u!.id, locale: u!.locale };
}

const signIn = (address: string, password: string) =>
  getAuth()
    .api.signInEmail({ body: { email: address, password } })
    .then(() => true)
    .catch(() => false);

describe("account emails (React Email)", () => {
  const cases: AuthEmail[] = [
    {
      kind: "verify_email",
      to: "a@example.test",
      url: "https://x.test/v?token=t1",
      firstName: "Sara",
    },
    { kind: "magic_link", to: "a@example.test", url: "https://x.test/m?token=t2" },
    { kind: "account_exists", to: "a@example.test", url: "http://localhost:3200/sign-in" },
    {
      kind: "reset_password",
      to: "a@example.test",
      url: "http://localhost:3200/reset-password?token=t3",
    },
    {
      kind: "new_sign_in",
      to: "a@example.test",
      device: { browser: "Chrome", os: "macOS" },
      at: new Date("2026-10-03T09:14:00Z"),
      dedupe: "d",
    },
    { kind: "password_breached", to: "a@example.test", dedupe: "r" },
  ];
  for (const c of cases)
    for (const locale of ["en", "ar"] as const)
      it(`renders ${c.kind} in ${locale}`, async () => {
        const out = await renderAuthEmail(c, locale);
        expect(out.subject.length).toBeGreaterThan(5);
        expect(out.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
        expect(out.text.length).toBeGreaterThan(20);
        // Academorix's own frame: the wordmark, never an academy's "on behalf of".
        expect(out.html).toContain("wordmark-en-dark-2x.png");
        expect(out.html).not.toContain("on behalf of");
      });

  it("puts the link in both parts and points account-exists at the console reset page", async () => {
    const reset = await renderAuthEmail(cases[3]!, "en");
    expect(reset.text).toContain("http://localhost:3200/reset-password?token=t3");
    const exists = await renderAuthEmail(cases[2]!, "ar");
    expect(exists.html).toContain("http://localhost:3200/forgot-password");
    const alert = await renderAuthEmail(cases[4]!, "ar");
    expect(alert.text).toContain("Chrome على macOS");
  });
});

describe("POST /identity/password/forgot → /identity/password/reset", () => {
  it("emails a console link whose token sets a new password (and the old one stops working)", async () => {
    const { address, locale } = await verifiedAccount("reset", "ar");
    expect(locale).toBe("ar"); // the sign-up's language is the account's email language
    expect(await identity.forgotPassword({ email: address, locale: "ar" })).toEqual({
      status: "reset_sent",
    });
    const entry = devOutboxEntry(address);
    expect(entry?.kind).toBe("reset_password");
    const link = new URL(entry!.url);
    expect(link.origin).toBe("http://localhost:3200");
    expect(link.pathname).toBe("/reset-password");
    const token = link.searchParams.get("token")!;
    expect(token.length).toBeGreaterThan(10);

    await expect(identity.resetPassword({ token, newPassword: "short" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect(await identity.resetPassword({ token, newPassword: NEW })).toEqual({
      status: "password_reset",
    });
    expect(await signIn(address, NEW)).toBe(true);
    expect(await signIn(address, OLD)).toBe(false);
    // Single use.
    await expect(identity.resetPassword({ token, newPassword: NEW })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("never sends a reset link to an account on the operator roster, on any origin; the ops host page is only for the configured origin", async () => {
    const ops = await verifiedAccount("reset-ops");
    // On the roster (added by an operator holding `roster`): Ops is passwordless, so the account
    // gets no reset link on any origin (operator-sign-in.ts, the password-reset rule).
    const world = await supportWorld("rstops");
    await support.setOperatorRoster(
      {
        userId: toPublicId("user", ops.userId),
        idempotencyKey: idem(),
        capabilities: ["support"],
        reason: "Second support operator for the launch",
      },
      { authData: world.operator },
    );
    await identity.forgotPassword({ email: ops.address, origin: opsOrigin() });
    expect(devOutboxEntry(ops.address)?.kind).not.toBe("reset_password");
    await identity.forgotPassword({ email: ops.address, origin: "https://auth.academorix.com" });
    expect(devOutboxEntry(ops.address)?.kind).not.toBe("reset_password");

    // Any other origin, even a trusted one, falls back to the sign-in host's page.
    const other = await verifiedAccount("reset-other");
    await identity.forgotPassword({ email: other.address, origin: "https://evil.example" });
    expect(new URL(devOutboxEntry(other.address)!.url).origin).toBe("http://localhost:3200");
    // An account that is not on the operator roster never gets an ops link, even when asked.
    const member = await verifiedAccount("reset-member");
    await identity.forgotPassword({ email: member.address, origin: opsOrigin() });
    expect(new URL(devOutboxEntry(member.address)!.url).origin).toBe("http://localhost:3200");
    expect(resetPageURLFor("https://staging.ops.academorix.com")).toBe(resetPageURLFor(null));
  });

  it("answers the same for an unknown address and sends nothing", async () => {
    const address = email("nobody");
    expect(await identity.forgotPassword({ email: address })).toEqual({ status: "reset_sent" });
    expect(devOutboxEntry(address)).toBeNull();
  });

  it("rejects a made-up token and a malformed address", async () => {
    await expect(
      identity.resetPassword({ token: "not-a-real-token", newPassword: NEW }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(identity.forgotPassword({ email: "not an email" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("rate-limits requests per address", async () => {
    const address = email("limited");
    for (let i = 0; i < RESET_LIMITS.email.max; i++)
      await identity.forgotPassword({ email: address });
    await expect(identity.forgotPassword({ email: address })).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });
});

describe("new-sign-in alert", () => {
  it("labels devices coarsely, without versions", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36",
      ),
    ).toEqual({ browser: "Chrome", os: "macOS" });
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toEqual({ browser: "Safari", os: "iOS" });
    expect(deviceLabel(null)).toEqual({ browser: null, os: null });
    // The desktop app's own token: the app, not a browser; the phone app keeps its label.
    expect(
      deviceLabel(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) AcademorixDesktop/1.4.0",
      ),
    ).toEqual({ browser: "Academorix desktop app", os: "macOS" });
    expect(
      deviceLabel(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/605.1.15 (KHTML, like Gecko) AcademorixDesktop/1.4.0",
      ),
    ).toEqual({ browser: "Academorix desktop app", os: "Windows" });
    expect(deviceLabel("Academorix/1.0 CFNetwork/1568 Darwin/24.0")).toEqual({
      browser: "Academorix app",
      os: "iOS",
    });
    // Same browser family, different version → same device.
    const a = deviceHash("u1", deviceLabel("Firefox/130.0 (Windows NT 10.0)"));
    const b = deviceHash("u1", deviceLabel("Firefox/131.0 (Windows NT 10.0)"));
    expect(a).toBe(b);
    expect(deviceHash("u2", deviceLabel("Firefox/130.0 (Windows NT 10.0)"))).not.toBe(a);
  });

  it("stays quiet for a known device, alerts for a new one, and stores only a hash", async () => {
    const { userId } = await verifiedAccount("devices");
    const chrome =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36";
    // Verifying signed the browser in → the first device is already known.
    const first = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM known_devices WHERE user_id = ${userId}`;
    expect(first?.n).toBe(1);
    expect(await noteSignIn({ id: "s1", userId, userAgent: chrome })).toBe("alerted");
    expect(await noteSignIn({ id: "s2", userId, userAgent: chrome })).toBe("known_device");
    const stored = await db.queryAll<{ device_hash: string }>`
      SELECT device_hash FROM known_devices WHERE user_id = ${userId}`;
    expect(stored).toHaveLength(2);
    for (const r of stored) {
      expect(r.device_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(r.device_hash).not.toContain("Chrome");
    }
    // BL 12.10: every sign-in is in the history, labelled coarsely; only the new device is flagged.
    const history = await db.queryAll<{ browser: string | null; new_device: boolean }>`
      SELECT browser, new_device FROM sign_in_events WHERE user_id = ${userId} AND session_id IN ('s1','s2')
      ORDER BY session_id`;
    expect(history).toEqual([
      { browser: "Chrome", new_device: true },
      { browser: "Chrome", new_device: false },
    ]);
  });

  it("never alerts an unverified address", async () => {
    const address = email("unverified");
    await identity.registerAccount({
      email: address,
      password: OLD,
      firstName: "Omar",
      lastName: "Khan",
      locale: "en",
      callbackURL: CALLBACK,
    });
    const u = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${address}`;
    expect(await noteSignIn({ id: "s1", userId: u!.id, userAgent: "Firefox/1 (Windows)" })).toBe(
      "first_device",
    );
    expect(await noteSignIn({ id: "s2", userId: u!.id, userAgent: "Chrome/1 (Linux)" })).toBe(
      "skipped",
    );
  });
});
