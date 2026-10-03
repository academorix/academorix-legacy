import { expect, type Locator, type Page } from "@playwright/test";

/*
 * UI helpers for the live journeys. Role-based locators only; every wait is an expectation on
 * something the user can see, so nothing here sleeps.
 */

export const shell = (page: Page): Locator =>
  page.getByRole("complementary", { name: /Console navigation|التنقل في لوحة التحكم/ });

/** Decline optional analytics so the consent banner never covers the page under test. */
export async function declineConsent(page: Page): Promise<void> {
  const necessary = page
    .locator("[data-consent-banner]")
    .getByRole("button", { name: /^(Necessary only|الضروري فقط)$/ });
  if (await necessary.isVisible()) await necessary.click();
}

/** Open a console route and wait for the shell (the session is real, so this proves sign-in held). */
export async function openConsole(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(shell(page)).toBeVisible();
  await declineConsent(page);
}

/**
 * Pick an option from a HeroUI ComboBox/Select-style picker. `trigger` is the field's button;
 * the option is matched by accessible name. Retried as one unit while the listbox animates in.
 */
export async function pick(page: Page, trigger: Locator, option: string | RegExp): Promise<void> {
  await expect(async () => {
    const listbox = page.getByRole("listbox").last();
    if (!(await listbox.isVisible())) await trigger.click();
    await listbox.getByRole("option", { name: option }).first().click({ timeout: 2_000 });
    await expect(page.getByRole("listbox")).toHaveCount(0, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

/** The HeroUI toast / alert region every console mutation reports through. */
export function toastWith(page: Page, text: string | RegExp): Locator {
  return page
    .getByRole("alertdialog")
    .filter({ hasText: text })
    .or(page.getByRole("alert").filter({ hasText: text }))
    .or(page.getByRole("status").filter({ hasText: text }))
    .first();
}

/** No horizontal page scroll — the cheapest RTL / responsive regression catch. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** Set the console UI language before first paint (a per-browser preference). */
export async function useLocale(page: Page, locale: "en" | "ar"): Promise<void> {
  await page.addInitScript((value) => {
    try {
      window.localStorage.setItem("academorix.console.locale", value);
    } catch {
      /* storage blocked: the assertion on <html dir> will say so */
    }
  }, locale);
}

/** Type into a React Aria DateField (month / day / year segments, en locale order). */
export async function fillDate(group: Locator, date: Date): Promise<void> {
  const pad = (n: number): string => String(n).padStart(2, "0");
  await group
    .getByRole("spinbutton", { name: /^month/ })
    .pressSequentially(pad(date.getMonth() + 1));
  await group.getByRole("spinbutton", { name: /^day/ }).pressSequentially(pad(date.getDate()));
  await group
    .getByRole("spinbutton", { name: /^year/ })
    .pressSequentially(String(date.getFullYear()));
}

/**
 * The commit button of a CreateFlow review step. Every flow's review says
 * "Nothing is saved until you press “<label>”", so the label is read from the page.
 */
export async function commitFlow(flow: Locator): Promise<void> {
  const hint = flow.getByText(/Nothing is saved until you press/);
  await expect(hint).toBeVisible();
  const label = /press “(.+?)”/.exec((await hint.textContent()) ?? "")?.[1];
  expect(label, "commit label on the review step").toBeTruthy();
  const button = flow.getByRole("button", { name: label ?? "", exact: true });
  await expect(button).toBeEnabled();
  await button.click();
}
