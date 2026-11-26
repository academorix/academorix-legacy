import { expect, type Locator, type Page } from "@playwright/test";

import { openList } from "../ui";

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
 * Pick an option from a console picker. `trigger` is the field's button; the option is matched
 * by accessible name. Every console picker is a searchable HeroUI Autocomplete since bd23613c5
 * (`pickers/select-field.tsx`), whose trigger button has no pointer box of its own, so the list
 * is opened the keyboard way (focus + ArrowDown, React Aria's model for Select, ComboBox and
 * Autocomplete alike), with a click as the fallback. Retried as one unit while it animates in.
 */
export async function pick(page: Page, trigger: Locator, option: string | RegExp): Promise<void> {
  let attempt = 0;
  await expect(async () => {
    // The popover's list only, never the form's hidden <select multiple> (see `openList`).
    const listbox = openList(page).last();
    if (!(await listbox.isVisible())) {
      if (attempt++ % 2 === 0) {
        await trigger.focus();
        await trigger.press("ArrowDown");
      } else await trigger.click();
    }
    await listbox.getByRole("option", { name: option }).first().click({ timeout: 2_000 });
    await expect(openList(page)).toHaveCount(0, { timeout: 2_000 });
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
 * The commit button of a CreateFlow review step: the one definition in `../ui` (the label is read from "Nothing is
 * saved until you press “<label>”"). This file used to keep its own copy with an exact name match; the shared helper
 * also takes a name that ends in a shortcut hint, so a key hint drawn as text can't break the money journey again
 * (CM-5b, ACA-802).
 */
export { commitFlow } from "../ui";

/**
 * A KPI tile's figure. The tile's link is an overlay with no text of its own (Kpi: a stretched `<Link aria-label>`;
 * the visible value sits under it, outside the link), so `innerText` is always "" and the figure is read from the
 * link's accessible name, "{label}: {value}, {change}, {comparison} — open the details": the part after the label up
 * to the first ", " (a grouped number such as "AED 18,202" has no space after its comma). A dash or a skeleton has
 * no digit there (CM-5b, CM-5d).
 */
export function figureOf(name: string, label: string): string {
  const at = name.indexOf(`${label}:`);
  if (at < 0) return "";
  return (name.slice(at + label.length + 1).split(/, | — open/)[0] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The figure of the KPI tile `label` in `scope` (see `figureOf`). */
export async function kpiFigure(scope: Page | Locator, label: string): Promise<string> {
  const tile = scope.getByRole("link", { name: new RegExp(`^${label}:`) });
  await expect(tile).toBeVisible();
  return figureOf((await tile.getAttribute("aria-label")) ?? "", label);
}

/**
 * Press "Choose <plan>" on Settings → Plan and say what happened. Where the local backend runs
 * the fake billing provider (no Stripe key) the plan is taken at once ("You're on <plan> now");
 * with a Stripe test key the console sends the founder to Stripe Checkout, which is answered
 * here with a stub page (the journey never drives Stripe's own page). The caller waits for the
 * page's `GET /tenancy/billing` first (`billingLoaded`): pressed before it answers, the page
 * takes the no-billing path and a Stripe backend refuses it.
 */
export function billingLoaded(page: Page): Promise<unknown> {
  return page
    .waitForResponse(
      (r) => r.request().method() === "GET" && new URL(r.url()).pathname === "/tenancy/billing",
      { timeout: 15_000 },
    )
    .catch(() => undefined); // already in the page's cache from an earlier screen
}

/** Press "Choose <plan>" (see `billingLoaded`); "chosen" at once, or "checkout" on Stripe. */
export async function choosePlan(page: Page, plan: string): Promise<"chosen" | "checkout"> {
  await page.route(/^https:\/\/checkout\.stripe\.com\//, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<title>Stripe Checkout (stub)</title>",
    }),
  );
  await page.getByRole("button", { name: `Choose ${plan}` }).click();
  const chosen = page.getByText(new RegExp(`You're on ${plan} now`));
  return Promise.any([
    chosen.waitFor({ timeout: 20_000 }).then(() => "chosen" as const),
    page
      .waitForURL(/^https:\/\/checkout\.stripe\.com\//, { timeout: 20_000 })
      .then(() => "checkout" as const),
  ]);
}
