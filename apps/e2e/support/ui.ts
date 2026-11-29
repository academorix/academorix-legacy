import { expect, type Locator, type Page } from "@playwright/test";

/*
 * HeroUI v3 / React Aria helpers. HeroUI renders checkbox, switch and radio inputs visually
 * hidden under a styled control, so a pointer click is intercepted by the control (or, on the
 * landing, by a sticky header that opens a hover mega menu). The input itself is focusable,
 * so toggle it the way a keyboard user does — focus + Space — and assert the new state.
 */
export async function setChecked(control: Locator, checked = true) {
  if ((await control.isChecked()) === checked) return;
  await control.focus();
  await control.press("Space");
  await expect(control).toBeChecked({ checked });
}

/**
 * A console picker's trigger (`components/dashboard/pickers` → SelectField): the button that
 * opens a HeroUI Select (short lists) or Autocomplete (search in the popover). Its accessible
 * name is "<value> <label>" ("Choose… Team*", "All Status"), so match the label at the end.
 * The rendered trigger is React Aria's Select button inside the field's group:
 * `<button class="react-aria-Button" aria-haspopup="listbox" aria-expanded aria-labelledby>`
 * (CI run 43285426132). `aria-haspopup` keeps the field's "About <label>" help button, which
 * ends in the same label, out of the match.
 *
 * List filters are not pickers: tables filter through the "+ Filter" menu (`setFilter`).
 */
export function picker(scope: Page | Locator, label: RegExp): Locator {
  return scope.getByRole("button", { name: label }).and(scope.locator('[aria-haspopup="listbox"]'));
}

/**
 * The open picker lists on the page. Every console picker (a HeroUI Autocomplete, React Aria
 * Select) also keeps a native `<select>` for the form; a multiple picker's is `<select multiple>`,
 * whose implicit role is listbox and which counts as visible (a 1 px box), so
 * `getByRole("listbox")` can find it while the popover is closed. The popover's list carries an
 * explicit `role="listbox"`: match that, and only while it is shown.
 */
export function openList(page: Page): Locator {
  return page.locator('[role="listbox"]:visible');
}

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Set a list filter the way the table offers it (`crud/filter-bar.tsx`, launch feedback #44):
 * the "+ Filter" button opens a menu of fields, each field a submenu of its values (the first is
 * "all", e.g. "Competition and friendly", which clears it). A set filter shows as a chip
 * "Field: Value" under "Active filters". Desktop widths; phones put the filters in a sheet.
 */
export async function setFilter(page: Page, field: string, value: string | RegExp) {
  // The menu is named by its trigger, which also shows the "F" shortcut ("Filter F").
  const fields = page.getByRole("menu", { name: /^Filter(\s+F)?$/ });
  if (!(await fields.isVisible().catch(() => false)))
    await page
      .getByRole("button", { name: /^Filter\b/ })
      .first()
      .click();
  await expect(fields).toBeVisible();
  // A field with a value set reads "Type Friendly": match the field name at the start.
  await fields.getByRole("menuitem", { name: new RegExp(`^${escapeRe(field)}(\\s|$)`) }).click();
  // The submenu is named like its item: the field, then its current value when one is set
  // ("Type Friendly").
  const values = page.getByRole("menu", { name: new RegExp(`^${escapeRe(field)}(\\s|$)`) });
  const exact = typeof value === "string";
  await values
    .getByRole("menuitemradio", { name: value, exact })
    .or(values.getByRole("menuitem", { name: value, exact }))
    .first()
    .click();
  await expect(fields).toBeHidden();
}

/** Open a picker from the keyboard (the Autocomplete's button has no pointer box of its own). */
async function openPicker(trigger: Locator) {
  await trigger.focus();
  await trigger.press("ArrowDown");
}

/**
 * Pick an option from a console picker. `trigger` is its button (`picker(scope, /Label$/)`, or
 * any button locator naming the label). Retries while an opening drawer is still animating
 * (the popover closes if focus moves).
 */
export async function choose(page: Page, trigger: Locator, option: string | RegExp) {
  for (let attempt = 0; ; attempt++) {
    const listbox = openList(page).last();
    if (!(await listbox.isVisible().catch(() => false))) await openPicker(trigger);
    try {
      await listbox
        .getByRole("option", { name: option, exact: typeof option === "string" })
        .first()
        .click({ timeout: 3_000 });
      break;
    } catch (e) {
      if (attempt >= 3) throw e;
      await page.waitForTimeout(400);
    }
  }
  await expect(openList(page)).toHaveCount(0);
}

/** Add values to a multiple picker (the list stays open; chips appear under the field). */
export async function pickMany(page: Page, field: Locator, options: readonly (string | RegExp)[]) {
  for (const option of options) {
    for (let attempt = 0; ; attempt++) {
      const listbox = openList(page).last();
      if (!(await listbox.isVisible().catch(() => false))) await openPicker(field);
      try {
        await listbox
          .getByRole("option", { name: option, exact: typeof option === "string" })
          .first()
          .click({ timeout: 3_000 });
        break;
      } catch (e) {
        if (attempt >= 3) throw e;
        await page.waitForTimeout(400);
      }
    }
  }
  // Close the list only (Esc inside the popover, where focus is — the popover stops it there);
  // never Esc the drawer (it may be dirty).
  if (
    await openList(page)
      .last()
      .isVisible()
      .catch(() => false)
  )
    await page.keyboard.press("Escape");
  await expect(openList(page)).toHaveCount(0);
}

/** Keyboard variant of `choose`: open with ArrowDown, take the first option with Enter. */
export async function chooseFirstByKeyboard(page: Page, trigger: Locator) {
  await openPicker(trigger);
  const listbox = openList(page).last();
  await expect(listbox).toBeVisible();
  // A searchable picker focuses its search field; ↓ moves into the list (a plain Select has
  // its first option focused already).
  const search = page.getByRole("searchbox").last();
  if (await search.evaluate((el) => el === document.activeElement).catch(() => false))
    await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(listbox).toBeHidden();
}

/** Type into a React Aria DateField (segments) — month/day/year in en locale order. */
export async function fillDate(group: Locator, iso: string) {
  const [y, m, d] = iso.split("-");
  await group.getByRole("spinbutton", { name: /^month/ }).pressSequentially(m!);
  await group.getByRole("spinbutton", { name: /^day/ }).pressSequentially(d!);
  await group.getByRole("spinbutton", { name: /^year/ }).pressSequentially(y!);
}

/** The HeroUI toast region — every console mutation reports through it. */
export function toast(page: Page, text: string | RegExp) {
  return page
    .getByRole("alertdialog")
    .filter({ hasText: text })
    .or(page.getByRole("alert").filter({ hasText: text }))
    .first();
}

/**
 * The commit button of a CreateFlow review step. Every flow's review says
 * “Nothing is saved until you press “<label>””, so the label is read from the page instead
 * of being hard-coded per flow.
 */
export async function commitFlow(flow: Locator) {
  const hint = flow.getByText(/Nothing is saved until you press/);
  await expect(hint).toBeVisible();
  const label = /press “(.+?)”/.exec((await hint.textContent()) ?? "")?.[1];
  expect(label, "commit label on the review step").toBeTruthy();
  // The button's name may end in its shortcut hint ("Issue invoice Ctrl+Enter", "… ⌘↩"), so
  // match the label at the start and allow only key words and symbols after it (never "Save
  // and next" for "Save").
  const escaped = label!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const keyHint = String.raw`(?:\s|\+|Ctrl|Control|Shift|Command|Cmd|Enter|Return|[⌘⇧↩↵⏎])*`;
  const button = flow.getByRole("button", { name: new RegExp(`^${escaped}${keyHint}$`) });
  await expect(button).toBeEnabled();
  await button.click();
}
