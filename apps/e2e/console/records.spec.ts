import { athleteId, expect, openConsole, test } from "../support/console-test";

/*
 * Record identity + Activity (spec 056 §14, §16): `/r/<display id>` resolves inside the academy
 * (an unknown id or token reads "not found"), a record shows its display id with Copy ID and
 * opens back from it, and a comment can be posted and deleted (with a confirmation).
 */
test.describe("records + activity (owner)", () => {
  test("an unknown display id or QR token is 'Record not found'", async ({ page }) => {
    for (const ref of ["ATH-999999", "rqr_unknown.forged"]) {
      await openConsole(page, `/r/${ref}`);
      await expect(page.getByText("Record not found")).toBeVisible();
      await expect(page.getByRole("button", { name: "Go to the overview" })).toBeVisible();
    }
  });

  test("a record's display id opens the record again from /r/<id>", async ({ page }) => {
    const adam = await athleteId(page, "Adam Al Mansoori");
    await openConsole(page, `/athletes/${adam}`);
    const profile = page.getByRole("dialog", { name: "Athlete", exact: true });
    const copy = profile.getByRole("button", { name: /^Copy ID ATH-\d{6}$/ });
    await expect(copy).toBeVisible();
    const id = (await copy.getAttribute("aria-label"))!.replace("Copy ID ", "");

    await openConsole(page, `/r/${id.toLowerCase()}`);
    await expect(page).toHaveURL(new RegExp(`/athletes/${adam}$`));
    await expect(
      page.getByRole("dialog", { name: "Athlete", exact: true }).getByText(id),
    ).toBeVisible();
  });

  test("post a comment on an athlete, then delete it after confirming", async ({ page }) => {
    await openConsole(page, `/athletes/${await athleteId(page, "Adam Al Mansoori")}`);
    const profile = page.getByRole("dialog", { name: "Athlete", exact: true });
    await profile.getByRole("tab", { name: "Activity" }).click();
    const activity = profile.getByRole("region", { name: "Activity" });
    const body = `e2e note ${Date.now()}`;
    await activity.getByRole("textbox", { name: "Write a comment" }).fill(body);
    await activity.getByRole("button", { name: "Comment", exact: true }).click();
    const comment = activity.getByRole("article").filter({ hasText: body });
    await expect(comment).toHaveCount(1);

    await comment.getByRole("button", { name: "Comment actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete this comment?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect(confirm).toBeHidden();
    await expect(activity.getByText(body)).toHaveCount(0);
  });
});
