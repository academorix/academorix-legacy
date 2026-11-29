import { expect, openConsole, test } from "../support/console-test";

/*
 * T2 — while an import file is checked (the server dry run) the Validate step shows an
 * indeterminate progress bar, how many rows are being checked and that nothing is saved yet, over
 * a skeleton of what is coming (import-drawer.tsx). The dry run is held back here so the state
 * is on screen long enough to see; it creates nothing (`dryRun: true`).
 */

const CSV = [
  "name,branch,sport,age_group,level,capacity,season",
  "E2E Check A,,football,U10,foundation,16,",
  "E2E Check B,,football,U12,development,18,",
  "E2E Check C,,football,U14,elite,20,",
].join("\n");

test("the import drawer shows progress and a skeleton while the file is checked", async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/tenancy/teams/import", async (route) => {
    await held;
    await route.fallback();
  });

  await openConsole(page, "/teams/import");
  const drawer = page.getByRole("dialog", { name: "Import teams" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("textbox", { name: "Or paste CSV" }).fill(CSV);
  // The primary's name carries its ⌘↵ hint, so match the start of it.
  const next = drawer.getByRole("button", { name: /^Next\b/ });
  await next.click(); // → Map
  await expect(drawer.getByText("Step 2 of", { exact: false })).toBeVisible();
  await next.click(); // → Validate (dry run)

  const checking = drawer.getByRole("status").filter({
    hasText: "Checking 3 rows against your academy. Nothing is saved yet.",
  });
  await expect(checking).toBeVisible();
  await expect(checking).toHaveAttribute("aria-busy", "true");
  await expect(checking.getByRole("progressbar", { name: "Checking the file…" })).toBeVisible();
  // The skeleton of the summary tiles and the row list (decorative, hidden from AT).
  expect(await checking.locator('[aria-hidden="true"] > *').count()).toBeGreaterThanOrEqual(7);

  release();
  await expect(checking).toBeHidden();
  await expect(drawer.getByText("E2E Check A").first()).toBeVisible();
});
