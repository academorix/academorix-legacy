import { expect, type Locator, type Page } from "@playwright/test";

/*
 * Picking from a console picker (`pickers/select-field.tsx`, a HeroUI Autocomplete) without
 * mistaking the form's own control for the open list. React Aria keeps a native `<select>` next
 * to every picker; a multiple picker's is a `<select multiple>`, whose implicit role is listbox
 * and which counts as visible (1 px), so `getByRole("listbox").last()` can be that select while
 * the popover is closed. The popover's list carries an explicit `role="listbox"`.
 */

/** Open picker lists only (explicit role; never a native `<select>`). */
export const openLists = (page: Page): Locator => page.locator('[role="listbox"]');

/**
 * Pick one option. `trigger` is the picker's button (`picker(scope, /Label$/)`). The list is
 * opened the keyboard way (focus + ArrowDown) and retried as one unit while it animates in; a
 * multiple list, which stays open while picking, is closed with Esc (focus is inside it).
 */
export async function pickOption(
  page: Page,
  trigger: Locator,
  option: string | RegExp,
): Promise<void> {
  const lists = openLists(page);
  const before = await lists.count();
  await expect(async () => {
    if ((await lists.count()) === before) {
      await trigger.focus();
      await trigger.press("ArrowDown");
    }
    await lists.last().getByRole("option", { name: option }).first().click({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  if ((await lists.count()) > before) await page.keyboard.press("Escape");
  await expect(lists).toHaveCount(before);
}
