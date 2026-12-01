import { expect, test } from "../support/live/test";
import { openConsole } from "../support/live/ui";

/*
 * J8 — /marketing/automations is a real screen (TASKLIST S.2): the list loads from the
 * marketing service, "New automation" opens the editor with its three steps, and an unknown id
 * says so plainly. The send pipeline itself is covered by services/academorix/comms/marketing/marketing.test.ts.
 */

test.use({ persona: "owner" });

const BROKEN = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/;

test("the automations list and editor render from the backend", async ({ page }) => {
  await openConsole(page, "/marketing/automations");
  await expect(page.getByRole("heading", { name: "Automations", level: 1 })).toBeVisible();
  await expect(page.getByText(/Available in M\d|arrive with M\d|Coming soon/)).toHaveCount(0);
  await expect(page.getByText(BROKEN)).toHaveCount(0);

  await page.getByRole("button", { name: "New automation" }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: "New automation" })).toBeVisible();
  await expect(editor.getByText("Trigger", { exact: false }).first()).toBeVisible();
  // A required field's label ends in the asterisk HeroUI draws (`Name*`).
  await expect(editor.getByRole("textbox", { name: /^Name\*?$/ })).toBeVisible();
  // A new automation has nothing to archive.
  await expect(editor.getByRole("button", { name: "Archive" })).toHaveCount(0);
});

test("an unknown automation id says it was not found", async ({ page }) => {
  await openConsole(page, "/marketing/automations/aut_00000000000000000000000000");
  await expect(page.getByText("We couldn't find this automation.")).toBeVisible();
});
