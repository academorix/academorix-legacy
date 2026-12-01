import { expect, openConsole, test } from "../support/console-test";
import { openList, picker } from "../support/ui";

/*
 * S19 — the settings sidebar's scope switcher ("Applies to"): its field sits inside its own
 * block above the settings groups, and the open dropdown floats ON TOP of the nav beneath it —
 * every point of the open list belongs to the list, never to a nav row painted over it.
 *
 * The picker is a searchable Autocomplete (pickers/select-field.tsx): its button has no pointer
 * box of its own, so the field's visible box is the group around it and it opens from the
 * keyboard (as src/__tests__/support/ui.ts `choose` does).
 */

test("the open scope switcher does not overlap the settings nav beneath it", async ({ page }) => {
  // The picker renders only once the structure read model (GET admin/structure) has loaded:
  // until then SettingsScopeProvider has no scopes. Under load that takes longer than the
  // default expect timeout, so wait for the read model explicitly (no retries, same assertion).
  const structureLoaded = page
    .waitForResponse((r) => r.url().includes("/admin/structure") && r.ok(), { timeout: 30_000 })
    .catch(() => null); // a cached read model sends no request; the locator wait below still holds
  await openConsole(page, "/settings/general");
  const menu = page.getByRole("complementary", { name: "Settings" });
  const block = menu.getByRole("region", { name: "Organisation or branch" });
  await expect(block).toBeVisible();
  await structureLoaded;
  const trigger = picker(block, /Organisation or branch/);
  await expect(trigger).toHaveCount(1, { timeout: 30_000 }); // shown once the academy has more than one scope
  const field = block.getByRole("group"); // the Autocomplete's visible trigger box
  await expect(field).toBeVisible();

  // Closed: the switcher's block, field included, ends above the first settings group.
  const firstGroup = menu.getByRole("region").nth(1);
  const blockBox = (await block.boundingBox())!;
  const groupBox = (await firstGroup.boundingBox())!;
  const fieldBox = (await field.boundingBox())!;
  expect(blockBox.y + blockBox.height, "the switcher block ends above the nav").toBeLessThanOrEqual(
    groupBox.y + 1,
  );
  expect(fieldBox.y + fieldBox.height, "the field ends above the nav").toBeLessThanOrEqual(
    groupBox.y + 1,
  );

  // Open: the list floats on top of the nav, and nothing of the nav paints over it.
  await trigger.focus();
  await trigger.press("ArrowDown");
  const list = openList(page);
  await expect(list).toBeVisible();
  await expect(list.getByRole("option").first()).toBeVisible();
  const listBox = (await list.boundingBox())!;
  expect(listBox.y, "the list opens below its field").toBeGreaterThanOrEqual(
    fieldBox.y + fieldBox.height - 2,
  );
  expect(listBox.y + listBox.height, "the list reaches over the nav").toBeGreaterThan(groupBox.y);
  const covered = await list.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const points: [number, number][] = [];
    for (const fx of [0.15, 0.5, 0.85])
      for (const fy of [0.1, 0.5, 0.9]) points.push([r.left + r.width * fx, r.top + r.height * fy]);
    return points.filter(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return !(hit && (el === hit || el.contains(hit) || hit.contains(el)));
    }).length;
  });
  expect(covered, "points of the open list covered by something else").toBe(0);

  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
});
