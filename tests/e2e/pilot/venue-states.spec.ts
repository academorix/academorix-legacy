import { API_URL, isLocalApi } from "../api/support/env";
import { scanA11y } from "../support/a11y";
import { expect, test } from "../support/console-test";

/*
 * Pilot-path states of the live Venue page (/venue): loading, empty (no venue, venue not set up for a
 * manager and for everyone else) and error (the list fails, then recovers on "Try again"). Each state
 * is made by answering the page's own reads (GET /facilities/venues and .../model) differently in the
 * browser; nothing is written to the server, so it is read-only like the other pilot specs.
 *
 * RUNS ON THE TESTBED ONLY, against a local seeded `encore run` and the console served (the same setup
 * as tests/e2e/console/*; no Playwright project points at ./pilot yet, see the hand-over). The file
 * skips itself against a deployed API. Axe results of each state are report-only (attached JSON).
 *
 * Wording is the English locale's (`console.venue.*`, `console.state.retry`).
 */
const SLOW = { timeout: 45_000 };

type Rec = Record<string, unknown>;
const LIST = `${API_URL}/facilities/venues`;
const MODEL = /\/facilities\/venues\/[^/]+\/model(\?.*)?$/;

test.beforeAll(() => {
  test.skip(!isLocalApi, "pilot e2e runs against local services only, never a deployed host");
});

test.use({ persona: "owner", viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ page }) => {
  // A venue chosen in an earlier test must not decide which one this test shows.
  await page.addInitScript(() => {
    try {
      for (const k of Object.keys(window.localStorage))
        if (k.includes("venue")) window.localStorage.removeItem(k);
    } catch {
      /* storage blocked: the assertions below still hold */
    }
  });
});

test.describe("live Venue page: states", () => {
  test("loading: one status line while the list is on its way, then the venue", async ({
    page,
  }, testInfo) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    await page.route(LIST, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/venue");
    const status = page.getByRole("status").filter({ hasText: "Loading the venue" });
    await expect(status).toBeVisible();
    await scanA11y(page, testInfo, "venue-state-loading");
    release();
    await expect(page.getByTestId("venue-live")).toBeVisible();
    await expect(status).toBeHidden(SLOW);
  });

  test("empty: an academy with no venue says so and points to Facilities", async ({
    page,
  }, testInfo) => {
    await page.route(LIST, (route) => route.fulfill({ json: { venues: [] } }));
    await page.goto("/venue");
    await expect(page.getByText("No venues yet")).toBeVisible(SLOW);
    await expect(page.getByText("Add a venue under Facilities to see it here.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open Facilities" })).toBeVisible();
    await scanA11y(page, testInfo, "venue-state-none");
  });

  for (const manager of [true, false]) {
    test(`not set up: ${manager ? "a manager is offered Draw this venue" : "everyone else is told to ask"}`, async ({
      page,
    }, testInfo) => {
      // The venue is the real first one of the demo world; only its shape is withheld.
      await page.route(LIST, async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as { venues: Rec[] };
        const first = body.venues[0];
        if (!first) throw new Error("the demo world has no venue");
        await route.fulfill({
          response: res,
          json: { venues: [{ ...first, status: "not_set_up", canManage: manager }] },
        });
      });
      await page.route(MODEL, async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as Rec;
        await route.fulfill({ response: res, json: { ...body, model: null } });
      });
      await page.goto("/venue");
      await expect(page.getByText(/is not set up yet$/)).toBeVisible(SLOW);
      const draw = page.getByRole("button", { name: "Draw this venue" });
      if (manager) {
        await expect(draw).toBeVisible();
        await expect(
          page.getByText("Draw it once and everyone sees what is on, live."),
        ).toBeVisible();
      } else {
        await expect(draw).toHaveCount(0);
        await expect(page.getByText("Ask your admin to draw it.")).toBeVisible();
      }
      await scanA11y(page, testInfo, `venue-state-not-set-up-${manager ? "manager" : "other"}`);
    });
  }

  test("error: the list failing is an alert with Try again, and Try again recovers", async ({
    page,
  }, testInfo) => {
    await page.route(LIST, (route) =>
      route.fulfill({
        status: 500,
        json: { code: "internal", message: "the venues could not be read" },
      }),
    );
    await page.goto("/venue");
    // The query retries a few times before it gives up, so the alert comes after a short wait.
    const alert = page.getByTestId("error-note");
    await expect(alert).toBeVisible(SLOW);
    await expect(alert).toHaveAttribute("role", "alert");
    await expect(alert).toHaveAttribute("data-error-category", "server");
    await scanA11y(page, testInfo, "venue-state-error");
    await page.unroute(LIST);
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("venue-live")).toBeVisible();
    await expect(page.getByTestId("error-note")).toHaveCount(0, SLOW);
  });
});
