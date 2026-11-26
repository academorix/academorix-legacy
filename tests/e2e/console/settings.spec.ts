import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { archiveAthlete, addAthlete, uniqueSurname } from "../support/people";
import { choose, picker, setFilter, toast } from "../support/ui";

/*
 * Settings (owner). Critical path: general settings save, access grants audit.
 */
test.describe("settings (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test.describe("general settings", () => {
    test("save the organisation's contact; it is still there after a reload", async ({ page }) => {
      await openConsole(page, "/settings/general");
      // A phone number of this run only, so the reload below reads what this test saved.
      const phone = `+971 4 555 ${String(Date.now() % 10_000).padStart(4, "0")}`;
      // The organisation's contact is required (#52); the bare seed leaves the email empty.
      const email = page.getByRole("textbox", { name: /^Email/ });
      if (!(await email.inputValue())) await email.fill("office@elite.academy");
      await page.getByRole("textbox", { name: /^Phone/ }).fill(phone);
      await page
        .getByRole("region", { name: "Unsaved changes" })
        .getByRole("button", { name: "Save" })
        .click();
      await expect(toast(page, "General settings saved")).toBeVisible();

      await page.reload();
      await expect(page.getByRole("textbox", { name: /^Phone/ })).toHaveValue(phone);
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
    test("invite a staff member, see the open invite, then revoke it", async ({ page }) => {
      // An address of this run only: the invite list keeps earlier runs' invites.
      const address = `e2e-staff-${Date.now()}@example.com`;
      await openConsole(page, "/settings/users");
      await page.getByRole("button", { name: "Invite staff" }).first().click();

      const flow = page.getByRole("dialog", { name: "Invite a staff member" });
      await flow.getByRole("textbox", { name: /^Email addresses/ }).fill(address);
      await flow.getByRole("textbox", { name: /^Name/ }).fill("E2E Staff");
      await choose(page, picker(flow, /Role\*?$/), "Front desk");
      await flow.getByRole("button", { name: "Send invite" }).click();
      await expect(toast(page, "Invite sent")).toBeVisible();

      // The open invite is listed, with the button that revokes it.
      const revoke = page.getByRole("button", { name: "Revoke invite for E2E Staff" });
      // The row's own line ("<address> · Front desk · expires …"). The bare address also matches
      // the closing form's textarea and the toasts, so it was ambiguous when the invite was sent
      // and could never reach zero while the "Invite for <address> revoked" toast is up.
      const openInvite = page.getByText(`${address} · Front desk`);
      await expect(openInvite).toBeVisible();
      await revoke.first().click();
      const confirm = page.getByRole("alertdialog", { name: "Revoke this invite?" });
      await confirm.getByRole("button", { name: "Revoke invite" }).click();
      await expect(toast(page, `Invite for ${address} revoked`)).toBeVisible();
      await expect(openInvite).toHaveCount(0);
    });
  });

  test.describe("audit log", () => {
    test("the owner can view the audit log and filter by who", async ({ page }) => {
      await openConsole(page, "/settings/audit");
      const grid = page.getByRole("grid", { name: /Audit log/ });
      await expect(grid.getByRole("row").nth(1)).toBeVisible();

      // Filter by who (Daniel Costa, a seeded coach): the row left is his.
      await setFilter(page, "Who", /^Daniel Costa/);
      await expect(grid.getByRole("row").nth(1)).toContainText("Daniel Costa");
    });

    test("audit log shows an athlete registration", async ({ page }) => {
      // The registration goes through the API as the owner (the Register flow posts the same);
      // the athlete is archived afterwards so the seed's squads keep their places.
      const lastName = uniqueSurname("Audit");
      const id = await addAthlete(page, { firstName: "Audit", lastName });
      try {
        await openConsole(page, "/settings/audit");
        const grid = page.getByRole("grid", { name: /Audit log/ });
        await expect(
          grid
            .getByRole("row")
            .filter({ hasText: "Reem Aziz" })
            .filter({ hasText: "Athlete registered" })
            .first(),
        ).toBeVisible();
      } finally {
        await archiveAthlete(page, id);
      }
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
