import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { Locator, Page } from "@playwright/test";

import { expect, openConsole, test } from "../support/console-test";
import { uniqueSurname } from "../support/people";
import { ownerApi, startedTrialSession } from "../support/trials";

/*
 * The six console pages that left "planned" on 2026-09-29: Regions, Rosters, Trials, Private
 * sessions, Registers, Memberships. A basic journey per page (owner / front desk), what the
 * coach sees (his teams, no contact details, no payments, no access to regions / memberships),
 * and 1440 + 375 screenshots with the no-horizontal-scroll check. Screenshots are attached to
 * the report; with E2E_PAGES_SHOTS=<dir> they are also written there.
 */

const PAGES = [
  {
    path: "/academy/regions",
    heading: "Regions",
    slug: "regions",
    // The empty state's title, anchored at the end: the "Get started" tip above the page starts
    // "If regions aren't part of your structure yet, press …" and must not be the match.
    ready: /part of your structure yet$/,
  },
  { path: "/teams/rosters", heading: "Rosters", slug: "rosters", ready: "grid:Roster" },
  { path: "/teams/trials", heading: "Trials", slug: "trials", ready: "cards:Invited trialists" },
  {
    path: "/schedule/private-sessions",
    heading: "Private sessions",
    slug: "private-sessions",
    ready: "grid:Private sessions",
  },
  {
    path: "/attendance/registers?range=month",
    heading: "Registers",
    slug: "registers",
    ready: "grid:Registers",
  },
  {
    path: "/finance/memberships",
    heading: "Memberships",
    slug: "memberships",
    ready: "grid:Memberships",
  },
] as const;

/** Wait until the page shows data (fixture latency isn't network, so networkidle isn't enough). */
async function ready(page: Page, what: string | RegExp) {
  if (typeof what === "string" && what.startsWith("grid:")) {
    const name = what.slice(5);
    // Desktop: a data row under the header. Below 768 the table is a card list.
    await expect(
      page
        .getByRole("grid", { name })
        .getByRole("row")
        .nth(1)
        .or(page.getByRole("list", { name }).getByRole("listitem").first()),
    ).toBeVisible();
    return;
  }
  if (typeof what === "string" && what.startsWith("cards:")) {
    await expect(
      page
        .getByRole("grid", { name: what.slice(6) })
        .getByRole("row")
        .first(),
    ).toBeVisible();
    return;
  }
  await expect(page.getByText(what).first()).toBeVisible();
}

const SHOTS = process.env.E2E_PAGES_SHOTS;

async function shoot(page: Page, name: string) {
  const body = await page.screenshot({ fullPage: false });
  await test.info().attach(`${name}.png`, { body, contentType: "image/png" });
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false });
  }
}

// --- trials board (HeroUI Pro Kanban: one grid per column, a row per card) ---------------------

const column = (page: Page, stage: string) =>
  page.getByRole("grid", { name: `${stage} trialists` });

/** A card by its candidate id — names repeat across teams in the seed. */
const trialist = (page: Page, stage: string, key: string) =>
  column(page, stage).locator(`[role="row"][data-key="${key}"]`);

/** The candidate id (the row's collection key) and the child's name (Kanban.Card textValue). */
async function cardOf(card: Locator): Promise<{ key: string; name: string }> {
  return {
    key: (await card.getAttribute("data-key"))!,
    name: (await card.getAttribute("aria-label"))!,
  };
}

/** A real pointer drag (react-aria's HTML5 drag and drop) onto the target column. */
async function dragCard(page: Page, card: Locator, to: string) {
  const target = column(page, to);
  await target.scrollIntoViewIfNeeded();
  await card.dragTo(target);
}

async function noHorizontalScroll(page: Page) {
  const { scroll, vw } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    vw: window.innerWidth,
  }));
  expect(scroll, "no horizontal page scroll").toBeLessThanOrEqual(vw);
}

// No pinned clock (ACA-2169). The demo world is built around the server's real "now" (eight weeks
// back, four ahead, the oldest session kept only from this hour of the day), while the Registers
// page asks for the 30 days before the browser's clock. A browser pinned to 28 September asked for
// 30 August to 28 September, which holds only the seed's very first day: sessions of that day exist
// for a run early enough in the day and not for a later one, and from the seed of 24 November on, for
// none. The grid was empty on afternoon runs (and always, later). Nothing on these pages needs a
// pinned date: no screenshot or assertion reads a calendar day.

test.describe("console pages — owner", () => {
  for (const p of PAGES)
    for (const width of [1440, 375] as const)
      test(`${p.slug} at ${width}px renders without horizontal scroll`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
        await page.goto(p.path);
        await expect(page.getByRole("heading", { level: 1, name: p.heading })).toBeVisible();
        await expect(page.getByText(/Arrives in M\d/)).toHaveCount(0);
        await ready(page, p.ready);
        await page.waitForTimeout(300);
        await noHorizontalScroll(page);
        await shoot(page, `${p.slug}-${width}`);
      });

  test("regions: turn the level on, open a region", async ({ page }) => {
    await openConsole(page, "/academy/regions");
    // The page renders the action twice (header + body); either turns the level on.
    await page.getByRole("button", { name: "Turn on regions" }).first().click();
    const grid = page.getByRole("grid", { name: "Regions" });
    const sport = grid.getByRole("row").filter({ hasText: "Elite Sport region" });
    await expect(sport).toContainText("2");
    await sport.getByRole("rowheader").click();
    const drawer = page.getByRole("dialog").last();
    await expect(drawer.getByRole("heading", { name: "Branches" })).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Downtown Sports Park" })).toBeVisible();
  });

  test("registers: a row opens the attendance register", async ({ page }) => {
    await openConsole(page, "/attendance/registers?range=month");
    const grid = page.getByRole("grid", { name: "Registers" });
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await grid.getByRole("row").nth(1).getByRole("rowheader").click();
    await expect(page.getByRole("dialog", { name: "Attendance register" })).toBeVisible();
  });

  test("memberships: pause one with a reason", async ({ page }) => {
    await openConsole(page, "/finance/memberships");
    const grid = page.getByRole("grid", { name: "Memberships" });
    const row = grid.getByRole("row").filter({ hasText: "Active" }).first();
    const name = (await row.getByRole("rowheader").innerText()).split("\n")[0]!;
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Pause" }).click();
    const dialog = page.getByRole("alertdialog", { name: /^Pause .* membership\?$/ });
    const reasonInput = dialog.getByRole("textbox", { name: /Reason/ });
    await reasonInput.waitFor({ state: "visible" });
    await reasonInput.fill("E2E: injury break");
    const pauseButton = dialog.getByRole("button", { name: "Pause membership" });
    await pauseButton.waitFor({ state: "visible" });
    // Wait for animations to complete
    await page.waitForTimeout(500);
    await pauseButton.click({ force: true });
    await expect(dialog).toBeHidden();
    await expect(grid.getByRole("row").filter({ hasText: name }).first()).toContainText("Paused");
  });

  test("trials: record an outcome and convert to a registration", async ({ page }) => {
    // The seed has only upcoming trials: this test's child has attended a session that started.
    const child = { firstName: "Outcome", lastName: uniqueSurname("Trial") };
    const api = await ownerApi();
    try {
      await startedTrialSession(api, "U12 Girls", [], [child]);
    } finally {
      await api.dispose();
    }
    await openConsole(page, "/teams/trials");
    const attended = page.getByRole("grid", { name: "Attended trialists" });
    await attended.getByRole("row").filter({ hasText: child.lastName }).click();
    const drawer = page.getByRole("dialog").last();
    await drawer.getByRole("button", { name: "Offer a place" }).click();
    await drawer.getByRole("button", { name: "Save outcome" }).click();
    await drawer.getByRole("button", { name: "Convert to registration" }).click();
    await expect(drawer.getByRole("link", { name: "Open the registration request" })).toBeVisible();
  });

  test("trials: drag a trialist Invited → Attended → Offer, then convert", async ({ page }) => {
    // A walk-in came to a session that has started, with attendance not yet recorded.
    const walkIn = { firstName: "Walk-in", lastName: uniqueSurname("Trial") };
    const api = await ownerApi();
    try {
      await startedTrialSession(api, "U12 Girls", [walkIn]);
    } finally {
      await api.dispose();
    }
    await openConsole(page, "/teams/trials");
    const card = column(page, "Invited")
      .getByRole("row")
      .filter({ hasText: walkIn.lastName })
      .first();
    const { key } = await cardOf(card);

    await dragCard(page, card, "Attended");
    await expect(page.getByText("Marked attended").first()).toBeVisible();
    const inAttended = trialist(page, "Attended", key);
    await expect(inAttended).toContainText("Awaiting outcome");
    await expect(trialist(page, "Invited", key)).toHaveCount(0);

    await dragCard(page, inAttended, "Offer");
    const inOffer = trialist(page, "Offer", key);
    await expect(inOffer).toContainText("Offered");
    await inOffer.getByRole("button", { name: "Convert to registration" }).click();
    await expect(inOffer).toContainText("Registration sent");
    await expect(inOffer.getByRole("button", { name: "Convert to registration" })).toHaveCount(0);
  });

  test("trials: declining by drag asks for the family's reason", async ({ page }) => {
    const child = { firstName: "Decline", lastName: uniqueSurname("Trial") };
    const api = await ownerApi();
    try {
      await startedTrialSession(api, "U12 Girls", [], [child]);
    } finally {
      await api.dispose();
    }
    await openConsole(page, "/teams/trials");
    const card = column(page, "Attended")
      .getByRole("row")
      .filter({ hasText: child.lastName })
      .first();
    const { key, name } = await cardOf(card);

    await dragCard(page, card, "Declined");
    const dialog = page.getByRole("alertdialog", { name: `Decline ${name}?` });
    await expect(dialog).toBeVisible();
    // Cancelling puts the card back.
    await dialog.getByRole("button", { name: "Keep as is" }).click();
    await expect(dialog).toBeHidden();
    await expect(trialist(page, "Attended", key)).toBeVisible();
    await expect(trialist(page, "Declined", key)).toHaveCount(0);

    await dragCard(page, trialist(page, "Attended", key), "Declined");
    await dialog.getByRole("button", { name: "Decline" }).click();
    await expect(dialog.getByRole("textbox", { name: /Reason for the family/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await dialog.getByRole("textbox", { name: /Reason for the family/ }).fill("E2E: squad full");
    await dialog.getByRole("button", { name: "Decline" }).click();
    await expect(dialog).toBeHidden();
    await expect(trialist(page, "Declined", key)).toContainText("Declined");
    await expect(page.getByText("Outcome saved: Declined").first()).toBeVisible();
  });
});

test.describe("console pages — front desk", () => {
  test.use({ persona: "frontDesk" });

  test("rosters: pick a team, see its staff and players", async ({ page }) => {
    await openConsole(page, "/teams/rosters");
    await page.getByRole("button", { name: /U12 Girls/ }).click();
    await expect(page.getByRole("region", { name: "U12 Girls staff" })).toContainText(
      "Daniel Costa",
    );
    const grid = page.getByRole("grid", { name: "Roster" });
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await expect(grid).toContainText(/Cleared|No clearance on file|Clearance expired/);
    await expect(page.getByRole("button", { name: "Add athlete" })).toBeEnabled();
  });

  test("private sessions: bookings with payment, coaches' availability, the booking flow opens", async ({
    page,
  }) => {
    await openConsole(page, "/schedule/private-sessions");
    const grid = page.getByRole("grid", { name: "Private sessions" });
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await expect(grid).toContainText(/Invoiced|Paid|Overdue/);
    await page.getByRole("radio", { name: "Availability" }).click();
    await expect(page.getByRole("heading", { name: "Daniel Costa" })).toBeVisible();
    await page.getByRole("button", { name: "Book a session" }).click();
    await expect(page.getByRole("dialog", { name: "Book a private session" })).toBeVisible();
  });
});

test.describe("console pages — coach", () => {
  test.use({ persona: "consoleCoach" });

  test("sees his trials without contact details and cannot invite", async ({ page }) => {
    await openConsole(page, "/teams/trials");
    await expect(page.getByRole("heading", { level: 1, name: "Trials" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Invite" })).toHaveCount(0);
    await expect(column(page, "Invited").getByRole("row").first()).toContainText(
      "Guardian via front desk",
    );
    await page.getByRole("grid", { name: "Invited trialists" }).getByRole("row").first().click();
    await expect(page.getByText("Contact details stay with the front desk.")).toBeVisible();
  });

  test("trials: moves his role can't make snap back with the reason", async ({ page }) => {
    // Daniel coaches U12 Girls: a child there who has attended is his to judge.
    const child = { firstName: "Judged", lastName: uniqueSurname("Trial") };
    const api = await ownerApi();
    try {
      await startedTrialSession(api, "U12 Girls", [], [child]);
    } finally {
      await api.dispose();
    }
    await openConsole(page, "/teams/trials");
    // An upcoming trial: attendance waits for the session.
    const upcoming = column(page, "Invited")
      .getByRole("row")
      .filter({ hasNotText: "Walk-in" })
      .first();
    const { key } = await cardOf(upcoming);
    await dragCard(page, upcoming, "Attended");
    await expect(
      page.getByText("Attendance can be recorded once the session starts."),
    ).toBeVisible();
    await expect(trialist(page, "Invited", key)).toBeVisible();
    await expect(trialist(page, "Attended", key)).toHaveCount(0);

    // Nothing goes back to Invited — inviting stays with the front desk.
    const judged = column(page, "Attended").getByRole("row").filter({ hasText: child.lastName });
    const { key: judgedKey } = await cardOf(judged);
    await dragCard(page, judged, "Invited");
    await expect(page.getByText(/Inviting stays with the front desk/)).toBeVisible();
    await expect(trialist(page, "Attended", judgedKey)).toBeVisible();

    // He records the outcome, but converting is the workspace's.
    await expect(
      column(page, "Offer").getByRole("button", { name: "Convert to registration" }),
    ).toHaveCount(0);
    await dragCard(page, trialist(page, "Attended", judgedKey), "Waitlist");
    await expect(trialist(page, "Waitlist", judgedKey)).toContainText("Waitlisted");
  });

  test("sees his own private sessions, no payment", async ({ page }) => {
    await openConsole(page, "/schedule/private-sessions");
    const grid = page.getByRole("grid", { name: "Private sessions" });
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await expect(grid).not.toContainText(/Invoiced|Overdue/);
    await expect(grid).not.toContainText("Lina Park");
  });

  test("rosters and registers: his teams, read-only", async ({ page }) => {
    await openConsole(page, "/teams/rosters");
    await expect(page.getByRole("button", { name: /Advanced Swim Squad/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /U12 Girls/ })).toBeVisible();
    await openConsole(page, "/attendance/registers?range=month");
    await expect(page.getByRole("grid", { name: "Registers" })).not.toContainText(
      "Advanced Swim Squad",
    );
  });

  for (const path of ["/academy/regions", "/finance/memberships"])
    test(`can't open ${path}`, async ({ page }) => {
      await openConsole(page, path);
      await expect(page.getByText(/Your role can.t see/)).toBeVisible();
    });
});
