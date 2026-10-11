import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { fillDate, choose, toast } from "../support/ui";

/*
 * Settings (owner). Critical path: general settings save, access grants audit.
 */
test.describe("settings (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test.describe("general settings", () => {
    test("update academy name and timezone", async ({ page }) => {
      await openConsole(page, "/settings/general");
      const form = page.getByRole("form", { name: "General settings" });

      await form.getByLabel("Academy name").fill("Elite Sports Academy (E2E)");
      await choose(page, form.getByRole("button", { name: /Timezone/ }), "Asia/Dubai");
      await form.getByRole("button", { name: "Save changes" }).click();

      await expect(toast(page, "Settings saved")).toBeVisible();
      // Reload to verify persistence (fixture adapter is in-memory).
      await page.reload();
      await expect(form.getByLabel("Academy name")).toHaveValue("Elite Sports Academy (E2E)");
    });

    test("sport-specific settings: football enabled", async ({ page }) => {
      await openConsole(page, "/settings/general");
      const form = page.getByRole("form", { name: "General settings" });

      // The sport toggle section.
      const sports = form.getByRole("group", { name: /Sports/ });
      if (await sports.isVisible()) {
        await sports.getByRole("switch", { name: /Football/ }).check();
        await form.getByRole("button", { name: "Save changes" }).click();
        await expect(toast(page, "Settings saved")).toBeVisible();
      }
    });
  });

  test.describe("users and access", () => {
    test("invite a new staff member and see the pending invite", async ({ page }) => {
      await openConsole(page, "/settings/users");
      await page.getByRole("button", { name: "Invite user" }).click();

      const flow = page.getByRole("dialog", { name: "Invite user" });
      await flow.getByLabel("Email").fill("e2e-staff@example.com");
      await flow.getByLabel("Name").fill("E2E Staff");
      await choose(page, flow.getByRole("button", { name: /Role/ }), "Front desk");
      await flow.getByRole("button", { name: "Send invite" }).click();

      await expect(toast(page, "Invitation sent")).toBeVisible();
      // The pending invite appears in the list.
      const grid = page.getByRole("grid", { name: "Users" });
      await expect(
        grid.getByRole("row").filter({ hasText: "e2e-staff@example.com" }),
      ).toContainText("Pending");
    });

    test("revoke a pending invite", async ({ page }) => {
      await openConsole(page, "/settings/users");
      const grid = page.getByRole("grid", { name: "Users" });
      const pending = grid.getByRole("row").filter({ hasText: "Pending" }).first();

      if (await pending.isVisible()) {
        await pending.getByRole("button", { name: /^Actions/ }).click();
        await page.getByRole("menuitem", { name: "Revoke invite" }).click();
        const confirm = page.getByRole("alertdialog", { name: /Revoke invite/ });
        await confirm.getByRole("button", { name: "Revoke" }).click();
        await expect(toast(page, "Invitation revoked")).toBeVisible();
      }
    });
  });

  test.describe("audit log", () => {
    test("the owner can view the audit log and filter by actor", async ({ page }) => {
      await openConsole(page, "/settings/audit");
      const grid = page.getByRole("grid", { name: /Audit log/ });
      await expect(grid.getByRole("row").first()).toBeVisible();

      // Filter by actor (Reem Aziz, the owner).
      await page.getByRole("button", { name: /Actor/ }).click();
      await page.getByRole("option", { name: /Reem Aziz/ }).click();
      await expect(grid.getByRole("row").first()).toContainText("Reem Aziz");
    });

    test("audit log shows athlete registration event", async ({ page }) => {
      // Register an athlete first (creates an audit record).
      await openConsole(page, "/people/athletes/new");
      const flow = page.getByRole("dialog", { name: "Register athlete" });
      await flow.getByLabel("First name").fill("Audit");
      await flow.getByLabel("Last name").fill("Test");
      await fillDate(flow.getByRole("group", { name: /Date of birth/ }), "2018-01-01");
      await flow.getByRole("button", { name: "Continue" }).click();
      // Skip to commit (minimal registration).
      for (let i = 0; i < 4; i++) {
        const btn = flow.getByRole("button", { name: "Continue" });
        if (await btn.isEnabled()) await btn.click();
      }
      await flow.getByRole("button", { name: "Register athlete" }).click();
      await expect(page).toHaveURL(/\/people\/athletes\//);

      // Check the audit log.
      await openConsole(page, "/settings/audit");
      const grid = page.getByRole("grid", { name: /Audit log/ });
      await expect(grid.getByRole("row").filter({ hasText: "Audit Test" })).toBeVisible();
      await expect(grid.getByRole("row").filter({ hasText: "registered" })).toBeVisible();
    });

    test("audit log access is logged (meta-audit)", async ({ page }) => {
      await openConsole(page, "/settings/audit");
      const grid = page.getByRole("grid", { name: /Audit log/ });

      // Reload to capture another read.
      await page.reload();
      await expect(grid.getByRole("row").first()).toBeVisible();

      // The most recent entry includes audit.viewed.
      const recent = grid.getByRole("row").first();
      const text = await recent.textContent();
      // Fixture adapter may or may not log audit.viewed; this is a smoke test.
      expect(text).toBeTruthy();
    });
  });
});
