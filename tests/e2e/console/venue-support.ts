import { expect, type Locator, type Page } from "@playwright/test";

import { API_URL } from "../api/support/env";

/*
 * Helpers shared by the Venue specs (venue-live, venue-bench, venue-editor, venue-wall, venue-speed).
 *
 * The demo world seeds two published venues for the Elite academy (services/platform/tenancy/demo-world-
 * operations.ts, "venue-shapes"): Downtown Sports Park (one level) and Marina Aquatics Centre (one building,
 * three levels: Ground, Level 1, Roof level). The ids of the spaces are the sample model's own ids.
 */

export const DOWNTOWN = "Downtown Sports Park";
export const MARINA = "Marina Aquatics Centre";

export interface VenueRow {
  venueId: string;
  name: string;
  status: "not_set_up" | "draft" | "published";
  canManage: boolean;
}

/** The academy's venues, as the signed-in persona sees them (the page's own read, made from the test). */
export async function venueRows(page: Page): Promise<VenueRow[]> {
  const r = await page.request.get(`${API_URL}/facilities/venues`);
  if (!r.ok()) throw new Error(`venue list: ${r.status()} ${await r.text()}`);
  return ((await r.json()) as { venues: VenueRow[] }).venues;
}

export async function venueByName(page: Page, name: string): Promise<VenueRow> {
  const hit = (await venueRows(page)).find((v) => v.name === name);
  if (!hit) throw new Error(`venue "${name}" is not in the demo world`);
  return hit;
}

/** Make `getContext("webgl" | "webgl2" | "experimental-webgl")` answer null before any page script runs. */
export async function withoutWebGL(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) => unknown;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (/webgl/i.test(String(type))) return null;
      return original.call(this, type, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

/** Forget the person's stored Plan / 3D choice, quality and last venue on every load of the page. */
export async function clearVenueChoices(page: Page): Promise<void> {
  await page.addInitScript(() => {
    for (const key of Object.keys(window.localStorage))
      if (key.startsWith("academorix.venue.")) window.localStorage.removeItem(key);
  });
}

// --- the live page ---------------------------------------------------------------------------------

/** Open the live Venue page and wait for its shell. It folds the rail, so the usual shell wait does not apply. */
export async function openLive(page: Page, query = ""): Promise<void> {
  await page.goto(`/venue${query}`);
  await expect(page.getByTestId("venue-live")).toBeVisible();
}

/** Choose a venue in the toolbar's picker (nothing to do when it is already the one shown). */
export async function chooseVenue(page: Page, name: string): Promise<void> {
  const picker = page.getByTestId("venue-picker");
  await expect(picker.or(page.getByText(name, { exact: true }).first())).toBeVisible();
  if ((await picker.count()) === 0) return;
  if (((await picker.textContent()) ?? "").trim() === name) return;
  await picker.click();
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
  await expect(picker).toHaveText(name);
}

/** The Plan / 3D switch's radios (the toolbar's "View" segment). */
export const modeRadio = (page: Page, mode: "Plan" | "3D"): Locator =>
  page.getByRole("radio", { name: mode, exact: true });

/** The live Plan drawing (an SVG group named "<venue>, live"). */
export const livePlan = (page: Page): Locator => page.getByRole("group", { name: /, live$/ });

/** A space as the Plan draws it (a button named after the space), inside the live Plan. */
export const planSpace = (page: Page, name: string): Locator =>
  livePlan(page).getByRole("button", { name, exact: true });

/** The 3D name chip of a space (the engine's label, moved over the canvas every frame). */
export const chipOf = (page: Page, spaceId: string): Locator =>
  page.locator(`[data-space="${spaceId}"]`);

/** The space is the chosen one in 3D: its chip wears the accent border (the pane sets it on the chosen chip). */
export async function expectChosenIn3D(page: Page, spaceId: string): Promise<void> {
  await expect
    .poll(
      () =>
        chipOf(page, spaceId).evaluateAll(
          (els) => (els[0] as HTMLElement)?.style.borderColor ?? "",
        ),
      {
        message: `the 3D chip of ${spaceId} is the chosen one`,
      },
    )
    .toBe("var(--accent)");
}

/** The space is the chosen one in the list, the address and the aside. */
export async function expectChosen(page: Page, spaceId: string, name: string): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`[?&]space=${spaceId}(&|$)`));
  await expect(page.getByTestId(`space-row-${spaceId}`)).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("tab", { name: "Details" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("space-details").getByRole("heading", { name })).toBeVisible();
}

/** Nothing is chosen: no space in the address, no current row, the aside asks for a choice. */
export async function expectNothingChosen(page: Page): Promise<void> {
  await expect(page).not.toHaveURL(/[?&]space=/);
  await expect(page.getByTestId("space-details")).toHaveCount(0);
  await expect(page.locator('[data-testid^="space-row-"][aria-current="true"]')).toHaveCount(0);
}
