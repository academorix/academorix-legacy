import { expect, test } from "../support/console-test";
import {
  chooseVenue,
  chipOf,
  clearVenueChoices,
  expectChosen,
  expectChosenIn3D,
  expectNothingChosen,
  livePlan,
  MARINA,
  modeRadio,
  openLive,
  planSpace,
  withoutWebGL,
} from "./venue-support";

/*
 * The live Venue page (/venue), T4 "Behaviour" of VENUE-3D-REQUIREMENTS 9.2 (G6, G7, G9, G10, G11, W7):
 * the choice of Plan or 3D is remembered, a space chosen in the list opens the aside on Details and is the
 * same space in Plan and 3D, Escape clears it, the floor rail switches levels, the whole path works from the
 * keyboard through the list, reduced motion and a device with no graphics start in Plan with one plain line.
 *
 * Runs on the Marina Aquatics Centre of the demo world (three levels). Specs that need a graphics context
 * run in Chromium only (headless Chromium has software WebGL: Playwright passes --enable-unsafe-swiftshader);
 * the Plan-only specs run in every browser project.
 */

test.describe("live Venue page: 3D", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(
      browserName !== "chromium",
      "3D needs software WebGL, which only the Chromium project has",
    );
  });

  test("opens in Plan or 3D as the person last chose", async ({ page }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    // a new person on a wide screen starts in 3D
    await expect(modeRadio(page, "3D")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("venue-quality")).toBeVisible();

    await modeRadio(page, "Plan").click();
    await expect(modeRadio(page, "Plan")).toHaveAttribute("aria-checked", "true");
    await expect(livePlan(page)).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("venue-live")).toBeVisible();
    await expect(modeRadio(page, "Plan")).toHaveAttribute("aria-checked", "true");
    await expect(livePlan(page)).toBeVisible();
    await expect(page.getByTestId("venue-quality")).toHaveCount(0);

    await modeRadio(page, "3D").click();
    await expect(page.getByTestId("venue-quality")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("venue-live")).toBeVisible();
    await expect(modeRadio(page, "3D")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("venue-quality")).toBeVisible();
    await expect(livePlan(page)).toHaveCount(0);
  });

  test("Levels is a view of its own for a venue with floors, remembered, and leaves when the floors close", async ({
    page,
  }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    await expect(modeRadio(page, "Levels")).toBeVisible();
    await modeRadio(page, "Levels").click();
    await expect(modeRadio(page, "Levels")).toHaveAttribute("aria-checked", "true");
    await page.reload();
    await expect(page.getByTestId("venue-live")).toBeVisible();
    await expect(modeRadio(page, "Levels")).toHaveAttribute("aria-checked", "true");

    // putting the floors back together (the rail's lift button) leaves Levels for plain 3D
    await page.getByRole("button", { name: "Lift the levels apart" }).click();
    await expect(modeRadio(page, "3D")).toHaveAttribute("aria-checked", "true");
  });

  test("a space chosen in the list opens Details and is the same space in Plan and 3D", async ({
    page,
  }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    await modeRadio(page, "Plan").click();

    await page.getByTestId("space-row-pool").click();
    await expectChosen(page, "pool", "Pool hall");
    await expect(planSpace(page, "Pool hall")).toHaveAttribute("aria-current", "true");

    // the same space is the chosen one in 3D
    await modeRadio(page, "3D").click();
    await expectChosen(page, "pool", "Pool hall");
    await expectChosenIn3D(page, "pool");

    // choosing another from the list while in 3D moves the choice, and Plan agrees when we go back
    await page.getByTestId("space-row-reception").click();
    await expectChosen(page, "reception", "Reception");
    await expectChosenIn3D(page, "reception");
    await modeRadio(page, "Plan").click();
    await expect(planSpace(page, "Reception")).toHaveAttribute("aria-current", "true");
    await expect(planSpace(page, "Pool hall")).not.toHaveAttribute("aria-current", "true");
  });

  test("a space chosen in the Plan is the chosen one in the list and in 3D", async ({ page }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    await modeRadio(page, "Plan").click();
    await planSpace(page, "Reception").click();
    await expectChosen(page, "reception", "Reception");
    await modeRadio(page, "3D").click();
    await expect(chipOf(page, "reception")).toHaveCount(1);
    await expectChosenIn3D(page, "reception");
  });

  test("Escape clears the chosen space everywhere", async ({ page }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    await page.getByTestId("space-row-changing").click();
    await expectChosen(page, "changing", "Changing rooms");
    await page.keyboard.press("Escape");
    await expectNothingChosen(page);
    await expect(
      page.getByRole("complementary", { name: "Venue details" }).getByText(/^Choose a space/),
    ).toBeVisible();
    await expect(chipOf(page, "changing").first()).toHaveAttribute("data-selected", "false");
  });

  test("the whole path works from the keyboard through the list", async ({ page }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    await modeRadio(page, "3D").click();
    await expect(page.getByTestId("venue-quality")).toBeVisible();

    const pool = page.getByTestId("space-row-pool");
    await pool.focus();
    await page.keyboard.press("Enter");
    await expectChosen(page, "pool", "Pool hall");
    await expectChosenIn3D(page, "pool");

    // Tab walks to the next row; Enter chooses it
    await page.keyboard.press("Tab");
    const next = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? "",
    );
    expect(next).toMatch(/^space-row-/);
    await page.keyboard.press("Enter");
    const nextId = next.replace("space-row-", "");
    await expect(page).toHaveURL(new RegExp(`[?&]space=${nextId}(&|$)`));
    await expect(page.getByTestId(next)).toHaveAttribute("aria-current", "true");
    await expectChosenIn3D(page, nextId);

    // the aside's own clear button is reachable and works with the keyboard
    const clear = page.getByRole("button", { name: "Clear the chosen space" });
    await clear.focus();
    await page.keyboard.press("Enter");
    await expectNothingChosen(page);

    // and Escape clears a choice made again by the keyboard
    await pool.focus();
    await page.keyboard.press("Space");
    await expectChosen(page, "pool", "Pool hall");
    await pool.focus();
    await page.keyboard.press("Escape");
    await expectNothingChosen(page);
  });
});

test.describe("live Venue page: floors", () => {
  test("the floor rail switches levels on the three-level Marina Aquatics Centre", async ({
    page,
  }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    await modeRadio(page, "Plan").click();
    const rail = page.getByRole("group", { name: "Levels" });
    await expect(rail).toBeVisible();
    const floor = (name: string) => rail.getByRole("button", { name, exact: true });
    await expect(floor("Level Ground")).toBeVisible();
    await expect(floor("Level Level 1")).toBeVisible();
    await expect(floor("Level Roof level")).toBeVisible();
    await expect(floor("All floors")).toHaveAttribute("aria-pressed", "true");

    // the Plan draws one floor at a time, starting with the ground floor
    await expect(planSpace(page, "Reception")).toBeVisible();
    await expect(planSpace(page, "Studio 1")).toHaveCount(0);

    await floor("Level Level 1").click();
    await expect(floor("Level Level 1")).toHaveAttribute("aria-pressed", "true");
    await expect(planSpace(page, "Studio 1")).toBeVisible();
    await expect(planSpace(page, "Studio 2")).toBeVisible();
    await expect(planSpace(page, "Viewing gallery")).toBeVisible();
    await expect(planSpace(page, "Reception")).toHaveCount(0);

    await floor("Level Roof level").click();
    await expect(floor("Level Roof level")).toHaveAttribute("aria-pressed", "true");
    await expect(planSpace(page, "Fitness room")).toBeVisible();
    await expect(planSpace(page, "Roof padel court")).toBeVisible();
    await expect(planSpace(page, "Studio 1")).toHaveCount(0);

    await floor("Level Ground").click();
    await expect(planSpace(page, "Reception")).toBeVisible();
    await expect(planSpace(page, "Fitness room")).toHaveCount(0);

    await floor("All floors").click();
    await expect(floor("All floors")).toHaveAttribute("aria-pressed", "true");
  });

  test("choosing a space on another floor brings its floor up in the Plan", async ({ page }) => {
    await openLive(page);
    await chooseVenue(page, MARINA);
    await modeRadio(page, "Plan").click();
    const rail = page.getByRole("group", { name: "Levels" });
    await rail.getByRole("button", { name: "Level Level 1", exact: true }).click();
    await page.getByTestId("space-row-fitness").click();
    await expectChosen(page, "fitness", "Fitness room");
    await expect(
      rail.getByRole("button", { name: "Level Roof level", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(planSpace(page, "Fitness room")).toHaveAttribute("aria-current", "true");
  });

  test("choosing a space on an upper floor while All floors is on shows it in the Plan", async ({
    page,
  }) => {
    // G6 / T4: Plan and 3D keep the same selection. With "All floors" the Plan draws the ground floor, so the
    // chosen space must still be findable: its floor comes up, or the Plan says where it is.
    await openLive(page);
    await chooseVenue(page, MARINA);
    await modeRadio(page, "Plan").click();
    await page.getByTestId("space-row-studio-1").click();
    await expectChosen(page, "studio-1", "Studio 1");
    await expect(planSpace(page, "Studio 1")).toHaveAttribute("aria-current", "true");
  });
});

test.describe("live Venue page: reduced motion and no graphics", () => {
  test("with reduced motion and no stored choice it starts in Plan and says why in one plain line", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await clearVenueChoices(page);
    await openLive(page);
    await chooseVenue(page, MARINA);
    await expect(modeRadio(page, "Plan")).toHaveAttribute("aria-checked", "true");
    await expect(livePlan(page)).toBeVisible();
    await expect(page.getByTestId("venue-quality")).toHaveCount(0);
    await expect(page.getByTestId("no-3d")).toContainText(/asks for less motion/);

    // everything still works in the Plan
    await page.getByTestId("space-row-pool").click();
    await expectChosen(page, "pool", "Pool hall");
    await page.keyboard.press("Escape");
    await expectNothingChosen(page);
  });

  test("3D stays available on request under reduced motion", async ({ page, browserName }) => {
    test.skip(
      browserName !== "chromium",
      "3D needs software WebGL, which only the Chromium project has",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await clearVenueChoices(page);
    await openLive(page);
    await chooseVenue(page, MARINA);
    await expect(page.getByTestId("no-3d")).toBeVisible();
    await modeRadio(page, "3D").click();
    await expect(page.getByTestId("no-3d")).toHaveCount(0);
    await expect(page.getByTestId("venue-quality")).toBeVisible();
  });

  test("with no WebGL every task still works in the Plan", async ({ page }) => {
    await withoutWebGL(page);
    await clearVenueChoices(page);
    await openLive(page);
    await chooseVenue(page, MARINA);
    // a wide screen would start in 3D; with no graphics it falls back to the Plan with one plain line
    await expect(page.getByTestId("no-3d")).toContainText(
      /3D needs graphics this device does not offer/,
    );
    await expect(modeRadio(page, "Plan")).toHaveAttribute("aria-checked", "true");
    await expect(modeRadio(page, "3D")).toBeDisabled();
    await expect(livePlan(page)).toBeVisible();

    // choose from the list: Details open, the Plan marks the space
    await page.getByTestId("space-row-pool").click();
    await expectChosen(page, "pool", "Pool hall");
    await expect(planSpace(page, "Pool hall")).toHaveAttribute("aria-current", "true");

    // choose in the Plan
    await planSpace(page, "Reception").click();
    await expectChosen(page, "reception", "Reception");

    // Escape clears
    await page.keyboard.press("Escape");
    await expectNothingChosen(page);

    // the floor rail
    const rail = page.getByRole("group", { name: "Levels" });
    await rail.getByRole("button", { name: "Level Level 1", exact: true }).click();
    await expect(planSpace(page, "Studio 1")).toBeVisible();

    // from the keyboard
    const gallery = page.getByTestId("space-row-gallery");
    await gallery.focus();
    await page.keyboard.press("Enter");
    await expectChosen(page, "gallery", "Viewing gallery");
    await page.keyboard.press("Escape");
    await expectNothingChosen(page);
  });
});
