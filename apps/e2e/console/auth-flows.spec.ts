import { createHmac } from "node:crypto";

import type { APIRequestContext, Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { scanA11y } from "../support/a11y";
import { hasDemoPassword, mailpitAnswers } from "../support/console-auth";
import { expect, test } from "../support/console-test";
import { confirmOneTimeLink } from "../support/one-time-link";
import { personas } from "../support/personas";

/*
 * The console's authentication flows against the REAL local backend (`encore run`, seeded with
 * `POST /dev/seed`; ACADEMORIX_DEMO_PASSWORD exported; Mailpit on :8025 for the emailed link):
 *
 *   - password → one-time passkey offer → sign-in with the passkey (Chromium virtual
 *     authenticator over CDP)
 *   - magic link, read from Mailpit
 *   - the 2FA challenge (TOTP enrolled through Better Auth, then removed)
 *   - an unknown email gets the same answer as a known one (no existence leak)
 *
 * Mutating tests use the front-desk persona, never the owner whose storage state the rest of the
 * suite shares, and undo what they enrol.
 */

const MAILPIT = (process.env.MAILPIT_URL ?? "http://localhost:8025").replace(/\/$/, "");
const NEEDS_PASSWORD = "ACADEMORIX_DEMO_PASSWORD is not set: the password form cannot be exercised";
const NEEDS_MAILPIT = `Mailpit does not answer on ${MAILPIT}: the emailed link cannot be read`;
const password = () => {
  const p = process.env.ACADEMORIX_DEMO_PASSWORD;
  if (!p) throw new Error("ACADEMORIX_DEMO_PASSWORD is not set");
  return p;
};

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s) from a base32 secret. */
function totp(secretBase32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secretBase32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, "0");
}

async function openSignIn(page: Page) {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Academy console", level: 1 })).toBeVisible();
  const necessary = page
    .locator("[data-consent-banner]")
    .getByRole("button", { name: /^(Necessary only|الضروري فقط)$/ });
  if (await necessary.isVisible().catch(() => false)) await necessary.click();
}

/**
 * Type the email: a fill that lands while the page is still settling (the consent banner, the
 * academy's branding) can be dropped, so fill until the field holds it.
 */
async function typeEmail(page: Page, email: string) {
  const field = page.getByLabel("Work email");
  await expect(async () => {
    await field.fill(email);
    await expect(field).toHaveValue(email, { timeout: 1_000 });
  }).toPass();
}

async function passwordSignIn(page: Page, email: string) {
  await openSignIn(page);
  await typeEmail(page, email);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Password", { exact: true }).fill(password());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

const origin = (page: Page) => ({ origin: new URL(page.url()).origin });

/**
 * Signed in: the front desk's own dashboard (role dashboards since b02a4b64b title it "Front desk
 * today" rather than "Overview"). Every flow here signs in as the front desk.
 */
const deskDashboard = (page: Page) =>
  page.getByRole("heading", { name: "Front desk today", level: 1 });

test.describe("console authentication flows (real API)", () => {
  test.use({ persona: null });
  // The passkey and two-step tests both change the front desk's account: run this group's tests
  // one after another (a password sign-in during the other's enrolment sees its challenge).
  test.describe.configure({ mode: "default" });

  test("an unknown email is answered exactly like a known one", async ({ page, request }) => {
    const ask = async (api: APIRequestContext, email: string) => {
      const r = await api.post(`${API_URL}/identity/lookup`, { data: { email } });
      expect(r.ok()).toBe(true);
      return (await r.json()) as Record<string, unknown>;
    };
    const known = await ask(request, personas.frontDesk.email);
    const unknown = await ask(request, `nobody-${Date.now()}@example.com`);
    const { email: _a, ...knownRest } = known;
    const { email: _b, ...unknownRest } = unknown;
    expect(unknownRest).toEqual(knownRest);

    // And on screen: both land on the same method step, with the same controls.
    const methodStep = async (email: string) => {
      await openSignIn(page);
      await typeEmail(page, email);
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
      return page.getByRole("button").allInnerTexts();
    };
    expect(await methodStep(`nobody-${Date.now()}@example.com`)).toEqual(
      await methodStep(personas.frontDesk.email),
    );
  });

  test("password sign-in, then a passkey offer, then sign-in with the passkey", async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "the CDP virtual authenticator is Chromium-only");
    test.skip(!hasDemoPassword(), NEEDS_PASSWORD);
    // Two sign-ins, a sign-out and four console loads: more than the default minute when busy.
    test.slow();
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    await passwordSignIn(page, personas.frontDesk.email);
    try {
      // The one-time offer (it does not show when this account already has a passkey).
      const offer = page.getByTestId("passkey-offer");
      await expect(offer).toBeVisible();
      await offer.getByRole("button", { name: "Create a passkey" }).click();
      await expect(deskDashboard(page)).toBeVisible();

      // Sign out, then sign in with the passkey from the email step.
      await page.request.post(`${API_URL}/auth/sign-out`, { headers: origin(page), data: {} });
      await openSignIn(page);
      await page.getByRole("button", { name: "Use a passkey" }).click();
      await expect(deskDashboard(page)).toBeVisible();
    } finally {
      // Undo, also after a failure (a passkey left behind would hide the offer next run): with
      // no session (the passkey sign-in failed), sign in through the API with the password first.
      const passkeys = () =>
        page.request.get(`${API_URL}/auth/passkey/list-user-passkeys`, { headers: origin(page) });
      let list = await passkeys();
      if (!list.ok()) {
        await page.request.post(`${API_URL}/auth/sign-in/email`, {
          headers: origin(page),
          data: { email: personas.frontDesk.email, password: password() },
        });
        list = await passkeys();
      }
      if (list.ok())
        for (const pk of (await list.json()) as { id: string }[])
          await page.request.post(`${API_URL}/auth/passkey/delete-passkey`, {
            headers: origin(page),
            data: { id: pk.id },
          });
    }
  });

  test("magic link: emailed, opened from Mailpit, signs the browser in", async ({ page }) => {
    test.skip(!(await mailpitAnswers(MAILPIT)), NEEDS_MAILPIT);
    const email = personas.frontDesk.email;
    const since = Date.now();
    await openSignIn(page);
    await typeEmail(page, email);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(page.getByTestId("magic-sent")).toContainText(email);
    // The shortcuts and the cooldown.
    await expect(page.getByRole("link", { name: "Open Gmail" })).toBeVisible();
    // During the cooldown the button reads "Send a new one in {seconds}s", then "Send a new link and code".
    await expect(page.getByRole("button", { name: /Send a new (one|link)/ })).toBeDisabled();

    let link = "";
    await expect(async () => {
      const found = await page.request.get(
        `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=5`,
      );
      const { messages } = (await found.json()) as { messages: { ID: string; Created: string }[] };
      const fresh = messages.find((m) => Date.parse(m.Created) >= since - 5_000);
      expect(fresh, "a magic-link email in Mailpit").toBeTruthy();
      const body = (await (
        await page.request.get(`${MAILPIT}/api/v1/message/${fresh!.ID}`)
      ).json()) as { Text: string; HTML: string };
      link = /https?:\/\/[^\s"<>]*token=[^\s"<>]+/.exec(`${body.Text}\n${body.HTML}`)?.[0] ?? "";
      expect(link, "a link with a token").not.toBe("");
    }).toPass({ timeout: 30_000 });

    // ACA-2199: the link opens a page with one button; only pressing it signs in.
    await page.goto(link.replace(/&amp;/g, "&"));
    await confirmOneTimeLink(page, "magic-link");
    await expect(deskDashboard(page)).toBeVisible();
  });

  test("two-step verification: the challenge accepts a TOTP, and not a wrong code", async ({
    page,
  }) => {
    test.skip(!hasDemoPassword(), NEEDS_PASSWORD);
    test.slow(); // two password sign-ins and a challenge
    const email = personas.frontDesk.email;
    // Enrol TOTP on a throwaway session, as the account's own settings page would.
    await passwordSignIn(page, email);
    await expect(deskDashboard(page)).toBeVisible();
    const headers = origin(page);
    const enable = await page.request.post(`${API_URL}/auth/two-factor/enable`, {
      headers,
      data: { password: password() },
    });
    expect(enable.ok()).toBe(true);
    const { totpURI } = (await enable.json()) as { totpURI: string };
    const secret = new URL(totpURI).searchParams.get("secret")!;
    const verified = await page.request.post(`${API_URL}/auth/two-factor/verify-totp`, {
      headers,
      data: { code: totp(secret) },
    });
    expect(verified.ok()).toBe(true);

    try {
      await page.request.post(`${API_URL}/auth/sign-out`, { headers, data: {} });
      await passwordSignIn(page, email);
      const challenge = page.getByTestId("two-factor");
      await expect(challenge).toBeVisible();
      await expect(challenge.getByRole("button", { name: /backup code/i })).toBeVisible();
      await expect(challenge.getByText(/Trust this device for 30 days/)).toBeVisible();

      // A wrong code is refused inline and keeps the challenge.
      const code = challenge.getByLabel("Authentication code");
      await code.fill("000000");
      await expect(challenge.getByRole("alert")).toBeVisible();
      await expect(challenge).toBeVisible();

      // The right code, typed key by key: the field submits on the sixth digit (a bulk fill over
      // the wrong code does not count as completing it again).
      await code.clear();
      await code.pressSequentially(totp(secret));
      await expect(deskDashboard(page)).toBeVisible();
    } finally {
      // Undo: remove the second factor so the seed account signs in plainly again — also when
      // the test stopped between sign-out and the challenge (no session): sign in through the
      // API with the code first. A factor left behind blocks every later front-desk sign-in.
      const disable = () =>
        page.request.post(`${API_URL}/auth/two-factor/disable`, {
          headers: origin(page),
          data: { password: password() },
        });
      let off = await disable();
      if (!off.ok()) {
        await page.request.post(`${API_URL}/auth/sign-in/email`, {
          headers: origin(page),
          data: { email, password: password() },
        });
        await page.request.post(`${API_URL}/auth/two-factor/verify-totp`, {
          headers: origin(page),
          data: { code: totp(secret) },
        });
        off = await disable();
      }
      expect(off.ok(), `two-factor disable answered ${off.status()}`).toBe(true);
    }
  });
});

test.describe("sign-in layout", () => {
  test.use({ persona: null });

  test("375 px: one column, no brand panel, no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await openSignIn(page);
    await expect(page.getByTestId("auth-brand-panel")).toBeHidden();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("the slides carry no invented figures and say they are examples", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSignIn(page);
    const panel = page.getByTestId("auth-brand-panel");
    await expect(panel).toBeVisible();
    await expect(panel).not.toContainText(/48,200|91\s?%|\b214\b/);
    await expect(panel.getByText("Example").first()).toBeAttached();
  });

  for (const path of ["/sign-in", "/sign-up", "/forgot-password"]) {
    test(`axe: ${path} has no serious or critical violations (LTR and RTL)`, async ({
      page,
    }, testInfo) => {
      for (const lang of ["en", "ar"] as const) {
        await page.goto(path);
        await page.evaluate((l) => {
          document.documentElement.lang = l;
          document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
        }, lang);
        await expect(page.getByRole("main")).toBeVisible();
        const { violations } = await scanA11y(page, testInfo, `${path}-${lang}`);
        expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual(
          [],
        );
      }
    });
  }
});
