import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

import { API_URL } from "../api/support/env";
import { ConsoleSignIn } from "../support/console-auth";
import { expect, openConsole, test } from "../support/console-test";

/*
 * Dynamic branding (feature-audit row 3.15, apps/academorix/help/src/internal/runbooks/console-branding.md). An academy's theme is
 * saved with PATCH /tenancy/theme (services/platform/identity/tenancy/src/modules/theme/actions/theme.action.ts `checkedTheme`, which refuses an
 * accent that fails the contrast gate, packages/figentra/theming/src/core/accent-gate.ts) and painted
 * by apps/academorix/console/src/components/theme/theme.tsx (CSS variables + data-academy-* attributes on the root). The
 * academy is shared by every worker, so the tests run serially and always reset the theme to the
 * Academorix baseline (`theme: null`).
 *
 * Ops (lime, never the academy's brand) has no fixture in this suite; the runbook covers it by hand.
 */
test.describe.configure({ mode: "serial" });

const PASSING_ACCENT = "#1f6feb";
const FAILING_ACCENT = "#facc15";
const STATUS_TOKENS = ["--danger", "--success", "--warning"] as const;

const baseTheme = (accent: string) => ({
  logo: { light: null, dark: null },
  favicon: null,
  primary: accent,
  accent,
  radius: "md",
  fontId: null,
  // The Academorix baseline mode is dark: a theme saved in light would compare status tokens across
  // two modes (review of row 3.15).
  defaultMode: "dark",
  allowUserMode: true,
});

function saveTheme(page: Page, theme: ReturnType<typeof baseTheme> | null) {
  return page.request.patch(`${API_URL}/tenancy/theme`, {
    headers: { origin: new URL(page.url()).origin, "Idempotency-Key": randomUUID() },
    data: { theme },
  });
}

/** The root's computed value of each token (what the browser paints with). */
function rootTokens(page: Page, names: readonly string[]): Promise<Record<string, string>> {
  return page.evaluate((list) => {
    const cs = getComputedStyle(document.documentElement);
    return Object.fromEntries(list.map((n) => [n, cs.getPropertyValue(n).trim()]));
  }, names);
}

test.describe("dynamic branding (owner)", () => {
  test.afterEach(async ({ page }) => {
    // Reset also after a failure: the academy is shared.
    if (page.url().startsWith("http")) await saveTheme(page, null);
  });

  test("a passing accent repaints --accent and leaves the status tokens alone", async ({
    page,
  }) => {
    await openConsole(page, "/");
    await saveTheme(page, null);
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    const before = await rootTokens(page, ["--accent", ...STATUS_TOKENS]);
    expect(before["--accent"]).not.toBe("");

    const saved = await saveTheme(page, baseTheme(PASSING_ACCENT));
    expect(saved.ok(), `PATCH /tenancy/theme: ${saved.status()} ${await saved.text()}`).toBe(true);
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();

    await expect
      .poll(async () => (await rootTokens(page, ["--accent"]))["--accent"])
      .not.toBe(before["--accent"]);
    const after = await rootTokens(page, STATUS_TOKENS);
    for (const token of STATUS_TOKENS)
      expect(after[token], `${token} must not follow the academy accent`).toBe(before[token]);
  });

  test("an accent that fails the contrast gate is refused with a reason and nothing changes", async ({
    page,
  }) => {
    await openConsole(page, "/");
    await saveTheme(page, null);
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    const before = await rootTokens(page, ["--accent", ...STATUS_TOKENS]);

    const refused = await saveTheme(page, baseTheme(FAILING_ACCENT));
    expect(refused.status()).toBeGreaterThanOrEqual(400);
    expect(refused.status()).toBeLessThan(500);
    const body = await refused.text();
    expect(body, "the refusal names the reason").toContain("CONTRAST_UNRESOLVABLE");

    const stored = await page.request.get(`${API_URL}/tenancy/theme`);
    expect(((await stored.json()) as { theme: unknown }).theme).toBeNull();

    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    expect(await rootTokens(page, ["--accent", ...STATUS_TOKENS])).toEqual(before);
  });
});

test.describe("dynamic branding at sign-out", () => {
  // A fresh sign-in of its own: signing out must not end the shared persona session.
  test.use({ persona: null });

  test("sign-out clears the academy brand on the sign-in page", async ({
    page,
    browser,
    signInPage,
  }) => {
    test.slow();
    await signInPage.signIn("reem@elite.academy");
    await saveTheme(page, null);
    // Read the baseline from a fresh paint, so a brand left by an earlier run cannot leak into it.
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    const baseline = await rootTokens(page, ["--accent"]);
    try {
      const saved = await saveTheme(page, baseTheme(PASSING_ACCENT));
      expect(saved.ok(), `PATCH /tenancy/theme: ${saved.status()}`).toBe(true);
      await page.reload();
      await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
      await expect
        .poll(async () => (await rootTokens(page, ["--accent"]))["--accent"])
        .not.toBe(baseline["--accent"]);

      await page.request.post(`${API_URL}/auth/sign-out`, {
        headers: { origin: new URL(page.url()).origin },
        data: {},
      });
      await signInPage.open();
      // The brand is cleared after the session check settles (console-session.tsx): poll, no sleep.
      await expect
        .poll(async () => (await rootTokens(page, ["--accent"]))["--accent"])
        .toBe(baseline["--accent"]);
      await expect(page.locator("html")).not.toHaveAttribute("data-theme-hash", /.+/);
    } finally {
      // Put the academy back to the baseline with a session of its own.
      const ctx = await browser.newContext();
      try {
        const p = await ctx.newPage();
        const again = new ConsoleSignIn(p);
        await again.signIn("reem@elite.academy");
        await saveTheme(p, null);
      } finally {
        await ctx.close();
      }
    }
  });
});

test.describe("dynamic branding in Ops", () => {
  test.skip(
    true,
    "no Ops fixture in this suite: verify by hand (apps/academorix/help/src/internal/runbooks/console-branding.md)",
  );
  test("Ops stays lime whatever the academy sets", () => {});
});
