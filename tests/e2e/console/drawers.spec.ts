import { expect, openConsole, test } from "../support/console-test";
import { addAthlete, archiveAthlete, uniqueSurname } from "../support/people";
import { choose, picker } from "../support/ui";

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
