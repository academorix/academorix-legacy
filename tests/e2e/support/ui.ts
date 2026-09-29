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
 * Pick an option from a console picker (a HeroUI ComboBox — `components/dashboard/pickers`).
 * `trigger` is the field's chevron button ("Show suggestions <Label>") or its combobox input.
 * Retries while an opening drawer is still animating (the popover closes if focus moves).
 */
export async function choose(page: Page, trigger: Locator, option: string | RegExp) {
  for (let attempt = 0; ; attempt++) {
    const listbox = page.getByRole("listbox").last();
    if (!(await listbox.isVisible().catch(() => false))) await trigger.click();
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
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

/** Add values to a multiple ComboBox (chips appear under it). */
export async function pickMany(page: Page, field: Locator, options: readonly (string | RegExp)[]) {
  for (const option of options) {
    for (let attempt = 0; ; attempt++) {
      const listbox = page.getByRole("listbox").last();
      if (!(await listbox.isVisible().catch(() => false))) await field.click();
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
  // Close the list only (Esc on the combobox input); never Esc the drawer (it may be dirty).
  if (
    await page
      .getByRole("listbox")
      .last()
      .isVisible()
      .catch(() => false)
  )
    await field.press("Escape");
}

/** Keyboard variant of `choose`: open with ArrowDown, take the first option with Enter. */
export async function chooseFirstByKeyboard(page: Page, trigger: Locator) {
  await trigger.focus();
  await trigger.press("ArrowDown");
  const listbox = page.getByRole("listbox").last();
  await expect(listbox).toBeVisible();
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
  const button = flow.getByRole("button", { name: label!, exact: true });
  await expect(button).toBeEnabled();
  await button.click();
}
