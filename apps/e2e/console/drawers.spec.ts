import type { Locator, Page } from "@playwright/test";

import { expect, openConsole, test } from "../support/console-test";
import { addAthlete, archiveAthlete, uniqueSurname } from "../support/people";
import { choose, picker } from "../support/ui";

type Stacked = {
  profile: Locator;
  edit: Locator;
  lower: Locator;
  upper: Locator;
};

/** Athlete drawer, then Edit details over it; runs `check` and archives the athlete after. */
async function withStackedDrawers(
  page: Page,
  surnamePrefix: string,
  options: { arabic?: boolean },
  check: (layers: Stacked) => Promise<void>,
) {
  const surname = uniqueSurname(surnamePrefix);
  const athlete = await addAthlete(page, {
    firstName: "Ana",
    lastName: surname,
    dateOfBirth: "2011-06-02",
    team: "Riyadh Performance Squad",
  });
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    if (options.arabic) {
      await page.addInitScript(() => {
        try {
          window.localStorage.setItem("academorix.console.locale", "ar");
        } catch {
          /* storage blocked: the test fails on dir=rtl */
        }
      });
    }
    await openConsole(page, `/people/athletes/${athlete}`);
    const lower = page.locator('[data-overlay-depth="1"]');
    const upper = page.locator('[data-overlay-depth="2"]');
    await expect(lower).toBeVisible();
    const profile = options.arabic
      ? lower
      : page.getByRole("dialog", { name: "Athlete", exact: true });
    await expect(profile.getByRole("heading", { name: new RegExp(surname) })).toBeVisible();
    // The edit button carries the drawer's own title ("Edit details" / "تعديل البيانات").
    await profile
      .getByRole("button", { name: options.arabic ? /تعديل البيانات/ : "Edit details" })
      .first()
      .click();
    const edit = options.arabic ? upper : page.getByRole("dialog", { name: "Edit details" });
    await expect(edit).toBeVisible();
    await check({ profile, edit, lower, upper });
  } finally {
    await archiveAthlete(page, athlete);
  }
}

/*
 * Console overlays (components/dashboard/drawer): route drawers stack (a drawer over a drawer
 * over the page), close one level at a time, and guard unsaved input.
 */
test.describe("drawers (owner)", () => {
  test("a drawer stacks over a route drawer and closes one level at a time", async ({ page }) => {
    // Its own athlete: a transfer another test requested for a seeded child hides the button.
    // The Riyadh squad has room (U10 Boys is nearly full and other tests register into it).
    const surname = uniqueSurname("Drawer");
    const adam = await addAthlete(page, {
      firstName: "Adam",
      lastName: surname,
      dateOfBirth: "2010-04-20",
      team: "Riyadh Performance Squad",
    });
    try {
      await openConsole(page, `/people/athletes/${adam}`);
      const profile = page.getByRole("dialog", { name: "Athlete", exact: true });
      await expect(profile.getByRole("heading", { name: `Adam ${surname}` })).toBeVisible();
      // UK spelling since 8fb9f0b42.
      await profile.getByRole("tab", { name: /Enrolments/ }).click();
      await profile.getByRole("button", { name: "Request transfer" }).first().click();

      const transfer = page.getByRole("dialog", { name: "Transfer athlete" });
      await expect(transfer).toBeVisible();
      await expect(profile).toBeAttached(); // still mounted underneath
      await expect(page).toHaveURL(new RegExp(`/people/athletes/${adam}/transfer`));

      // Escape closes only the top overlay (an untouched flow has nothing to guard).
      await page.keyboard.press("Escape");
      await expect(transfer).toBeHidden();
      await expect(profile).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/people/athletes/${adam}$`));

      await profile.getByRole("button", { name: "Close" }).first().click();
      await expect(profile).toBeHidden();
      await expect(page).toHaveURL(/\/people\/athletes$/);
      await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
    } finally {
      await archiveAthlete(page, adam);
    }
  });

  test("the drawer under a stacked drawer steps back (ACA-2377)", async ({ page }) => {
    await withStackedDrawers(page, "Stack", {}, async ({ profile, edit, lower, upper }) => {
      // A first-level drawer has nothing to go back to: Close only.
      await expect(profile.getByRole("button", { name: "Back" })).toHaveCount(0);
      await expect(lower).toHaveAttribute("inert", "");
      await expect(upper).not.toHaveAttribute("inert", "");
      // No resize grip on the covered layer; one Back on the page, the stacked layer's.
      await expect(lower.locator('[data-slot="drawer-resize-handle"]')).toHaveCount(0);
      await expect(page.locator('button[aria-label="Back"]')).toHaveCount(1);
      await expect(edit.getByRole("button", { name: "Back" })).toHaveCount(1);
      // Dimmed, never see-through (the scrim must not wash it white).
      await expect.poll(() => lower.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
      await expect
        .poll(() => lower.evaluate((el) => getComputedStyle(el).filter))
        .toContain("brightness(0.9)");
      // The top layer's grip bar is hidden until pointed at or focused (keyboard unchanged).
      const grip = upper.locator('[data-slot="drawer-resize-handle"]');
      const bar = grip.locator("span");
      await expect(grip).toHaveCount(1);
      await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
      await grip.hover();
      await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
      await page.mouse.move(0, 0);
      await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
      await grip.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
      // At least 24 px of the drawer behind shows beside the top one, after the step back.
      await expect
        .poll(async () => {
          const a = await lower.boundingBox();
          const b = await upper.boundingBox();
          return a && b ? Math.round(b.x - a.x) : 0;
        })
        .toBeGreaterThanOrEqual(24);

      // Escape closes the top layer only; the one behind comes forward again.
      await page.keyboard.press("Escape");
      await expect(edit).toBeHidden();
      await expect(profile).toBeVisible();
      await expect(lower).not.toHaveAttribute("inert", "");
    });
  });

  test("the step back keeps its offset and drops the movement under reduced motion (ACA-2377)", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await withStackedDrawers(page, "Calm", {}, async ({ lower, upper }) => {
      await expect(lower).toHaveAttribute("inert", "");
      await expect
        .poll(async () => {
          const a = await lower.boundingBox();
          const b = await upper.boundingBox();
          return a && b ? Math.round(b.x - a.x) : 0;
        })
        .toBeGreaterThanOrEqual(24);
      // The layer behind carries the step back on its content wrapper, with no transition.
      const content = lower.locator("xpath=ancestor::*[contains(@style, '--drawer-dir')][1]");
      await expect
        .poll(() => content.evaluate((el) => getComputedStyle(el).transitionDuration))
        .toMatch(/^0s(, 0s)*$/);
    });
  });

  test("the step back mirrors in Arabic: docked left, strip on the page side (ACA-2377)", async ({
    page,
  }) => {
    await withStackedDrawers(page, "Arab", { arabic: true }, async ({ lower, upper }) => {
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(lower).toHaveAttribute("inert", "");
      await expect(lower.locator('[data-slot="drawer-resize-handle"]')).toHaveCount(0);
      // Docked left: the layer behind sits 24 px or more toward the page (to the right).
      await expect
        .poll(async () => {
          const a = await lower.boundingBox();
          const b = await upper.boundingBox();
          return a && b ? Math.round(a.x - b.x) : 0;
        })
        .toBeGreaterThanOrEqual(24);
    });
  });

  test("dirty guard: cancel keeps the input, discard closes", async ({ page }) => {
    await openConsole(page, "/people/athletes/new");
    const flow = page.getByRole("dialog", { name: "Register athlete" });
    await flow.getByLabel("First name").fill("Unsaved");

    await flow.getByRole("button", { name: "Close" }).click();
    const guard = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
    await expect(guard).toBeVisible();
    await guard.getByRole("button", { name: "Cancel" }).click();
    await expect(guard).toBeHidden();
    await expect(flow.getByLabel("First name")).toHaveValue("Unsaved");

    await page.keyboard.press("Escape");
    await expect(guard).toBeVisible();
    await guard.getByRole("button", { name: "Discard changes" }).click();
    await expect(flow).toBeHidden();
    await expect(page).toHaveURL(/\/people\/athletes$/);
  });

  test("a clean drawer closes without a prompt", async ({ page }) => {
    await openConsole(page, "/people/athletes/new");
    const flow = page.getByRole("dialog", { name: "Register athlete" });
    await flow.getByRole("button", { name: "Cancel" }).click();
    await expect(flow).toBeHidden();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  test("a stacked form drawer guards its own input", async ({ page }) => {
    await openConsole(page, "/people/athletes/new");
    const flow = page.getByRole("dialog", { name: "Register athlete" });
    await flow.getByLabel("First name").fill("Guard");
    await flow.getByLabel("Last name").fill("Stack");
    const dob = flow.getByRole("group", { name: /Date of birth/ });
    await dob.getByRole("spinbutton", { name: /^month/ }).pressSequentially("03");
    await dob.getByRole("spinbutton", { name: /^day/ }).pressSequentially("14");
    await dob.getByRole("spinbutton", { name: /^year/ }).pressSequentially("2017");
    // The picker, not the field's "About Gender" help button.
    await choose(page, picker(flow, /Gender\*?$/), "Female");
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByRole("button", { name: "Add guardian" }).click();

    const guardian = page.getByRole("dialog", { name: "Add guardian" });
    await guardian.getByLabel("First name").fill("Half-typed");
    await guardian.getByRole("button", { name: "Close" }).click();
    const guard = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
    await guard.getByRole("button", { name: "Discard changes" }).click();
    await expect(guardian).toBeHidden();
    // The flow underneath keeps its own state.
    await expect(flow).toBeVisible();
    await expect(
      flow.getByRole("heading", { name: "Guardians & consents", level: 2 }),
    ).toBeVisible();
  });
});
