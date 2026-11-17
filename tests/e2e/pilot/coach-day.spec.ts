import type { Locator, Page } from "@playwright/test";

import { isLocalApi } from "../api/support/env";
import { expect, openConsole, test } from "../support/console-test";
import { toast } from "../support/ui";

/*
 * Pilot week one: the day of a coach and the front desk (Oryx go / no-go, Mon 23 Nov).
 *
 * RUNS ON THE TESTBED ONLY: it needs a seeded `encore run` (the demo world: Elite Sports Academy)
 * and the console build, like every spec under tests/e2e/console. Nothing here starts a server.
 *
 * PLAYWRIGHT PROJECT: tests/e2e/playwright.config.ts has no project whose testDir is ./pilot
 * today, so `--project=console` (testDir ./console) does not find this file. The build lane adds
 * one entry to `projects` (next to the `console` one; it reuses the same `console-setup` sign-in
 * project, so the persona storage states in .auth/ exist):
 *
 *     {
 *       name: "pilot",
 *       testDir: "./pilot",
 *       dependencies: ["console-setup"],
 *       use: { ...devices["Desktop Chrome"], baseURL: CONSOLE_URL, viewport: { width: 1440, height: 900 } },
 *     },
 *
 * Run: pnpm --filter @academorix/e2e exec playwright test --project=pilot pilot/coach-day.spec.ts
 *
 * The journey, in two halves that share what the first one learned (the file is serial, so both
 * halves run in one worker, in order):
 *   1. the coach (Daniel Costa, persona consoleCoach): signs in, finds a session of his team on
 *      the schedule, takes that team's register (draft, then submit) and sees it saved;
 *   2. the front desk (Hessa Al Suwaidi, persona frontDesk; a coach has no /front-desk access):
 *      checks a child in, and the desk's numbers agree with each other and, where the coach's
 *      session is on today's board, with the children the coach just marked.
 *
 * Data discipline: nothing is hard-coded but the invented demo teams of the seed. Every session
 * and child is the first one the page offers. A register or a check-in can't be undone, so a
 * rerun on the same database takes the next open register / the next child still expected, and
 * the first half skips itself (with the reason) when every recent register is already in.
 */

test.describe.configure({ mode: "serial" });

// E2E safety (the lead's guard): LOCAL services only, never staging or any deployed host. This journey submits a
// register and checks a child in (neither can be undone), so it refuses to run against a remote API. Local services
// use the fake providers: no real email, text or push is sent.
test.beforeAll(() => {
  test.skip(!isLocalApi, "pilot e2e runs against local services only, never a deployed host");
});

/** Daniel's teams in the demo world (tests/e2e/support/personas.ts): U12 Girls, Junior Tennis, assistant on U10. */
const COACH_TEAMS = /U12 Girls|Junior Tennis|U10/;

/** What the coach half learned, for the desk half. */
const day: {
  team: string | null;
  title: string | null;
  rosterSize: number;
  names: string[];
  inCount: number;
} = { team: null, title: null, rosterSize: 0, names: [], inCount: 0 };

/** The get-started tip card sits over the top of some pages: put it away first (rsvp.spec.ts). */
async function putAwayTips(page: Page) {
  const tips = page.getByTestId("get-started-card");
  if (await tips.isVisible()) await tips.getByRole("button", { name: "Dismiss" }).click();
  await expect(tips).toBeHidden();
}

test.describe("coach day (Daniel Costa)", () => {
  test.use({ persona: "consoleCoach" });

  test("signs in and lands on his own dashboard", async ({ page }) => {
    await openConsole(page, "/");
    await expect(page.getByRole("heading", { name: "Hello, Daniel", level: 1 })).toBeVisible();
    for (const panel of ["My sessions today", "Attendance to take"])
      await expect(page.getByRole("heading", { name: panel })).toBeVisible();
    // A coach has no front desk: the desk half of this file is another persona's.
    await expect(
      page.getByRole("complementary", { name: "Console navigation" }).getByText("Front desk"),
    ).toHaveCount(0);
  });

  test("the schedule lists a session of his team and opens it", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    await putAwayTips(page);
    await expect(page.getByRole("heading", { name: "Schedule", level: 1 })).toBeVisible();

    // The list view groups sessions by day, which is the readable form of "today".
    await page.getByRole("radio", { name: "List" }).click();
    await expect(page.getByRole("radio", { name: "List" })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Today", exact: true }).click();
    const days = page.getByRole("list", { name: "Sessions by day" });
    await expect(days).toBeVisible();

    // Today's heading reads "Tue 17 Nov" (en-GB, academy time); match the weekday-less day number
    // so a month spelling difference ("Sept") can't break it. No session today: the first one shown.
    const dayNumber = new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      timeZone: "Asia/Dubai",
    });
    const today = days
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: new RegExp(`^\\S+ ${dayNumber} `) }) });
    const ofToday = today.getByRole("button").filter({ hasText: COACH_TEAMS });
    const ofAny = days.getByRole("button").filter({ hasText: COACH_TEAMS });
    await expect(ofAny.first(), "a session of the coach's team in the schedule").toBeVisible();
    const session = (await ofToday.count()) > 0 ? ofToday.first() : ofAny.first();
    if ((await ofToday.count()) === 0)
      test.info().annotations.push({
        type: "note",
        description: "no session of the coach's team today: the first one in range was used",
      });

    await session.click();
    // The session panel is a region named "<team> session" with the team as its heading.
    const panel = page.getByRole("region", { name: /session$/ });
    await expect(panel).toBeVisible();
    const team = (await panel.getByRole("heading", { level: 2 }).innerText()).trim();
    expect(team).toMatch(COACH_TEAMS);
    await expect(panel.getByText("Coaches", { exact: true })).toBeVisible();
    // The coach sees the session; only owners, admins and managers change it.
    await expect(panel.getByRole("button", { name: "Cancel session" })).toHaveCount(0);
    day.team = team;
  });

  test("takes the register: draft, reopen, submit, saved", async ({ page }) => {
    await openConsole(page, "/");
    await expect(page.getByRole("heading", { name: "Attendance to take" })).toBeVisible();
    await expect(page.getByRole("status", { name: "Loading registers" })).toHaveCount(0, {
      timeout: 30_000,
    });
    const due = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Take register" }) });
    test.skip((await due.count()) === 0, "every recent register is already submitted: re-seed");

    // The team the schedule step found, when it has a register waiting; else the first one due.
    const ofTeam = day.team ? due.filter({ hasText: day.team }) : due;
    const row = (await ofTeam.count()) > 0 ? ofTeam.first() : due.first();
    // The row reads "<team>" then "<title> · <date>".
    const [team, subtitle] = (await row.innerText()).split("\n").map((l) => l.trim());
    const [title, ...dateParts] = (subtitle ?? "").split(" · ");
    const date = dateParts.join(" · ");
    expect(team, "register row team").toBeTruthy();
    expect(title, "register row title").toBeTruthy();
    expect(team).toMatch(COACH_TEAMS);
    const thisRegister = () => due.filter({ hasText: team! }).filter({ hasText: subtitle! });

    await test.step("open the register and mark everyone", async () => {
      await thisRegister().getByRole("button", { name: "Take register" }).click();
      const drawer = page.getByRole("dialog", { name: "Attendance register" });
      await expect(drawer.getByRole("heading", { name: `${team} — register` })).toBeVisible();
      const athletes = drawer.getByRole("list", { name: "Athletes" });
      await expect(athletes).toBeVisible();
      const rosterSize = await athletes.getByRole("listitem").count();
      expect(rosterSize, "the team has athletes to mark").toBeGreaterThan(0);
      // Names come from each row's "Attendance for <name>" group; invented demo names only.
      const names = (
        await athletes
          .getByRole("group")
          .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""))
      ).map((l) => l.replace(/^Attendance for /, ""));
      expect(names).toHaveLength(rosterSize);

      await drawer.getByRole("button", { name: "Mark the rest present" }).click();
      await expect(drawer.getByText(`${rosterSize}/${rosterSize} marked`)).toBeVisible();
      // One child is late: the second status in the row.
      await athletes.getByRole("button", { name: `Late: ${names[0]}`, exact: true }).click();
      await expect(
        athletes.getByRole("button", { name: `Late: ${names[0]}`, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        athletes.getByRole("button", { name: `Present: ${names[0]}`, exact: true }),
      ).toHaveAttribute("aria-pressed", "false");

      await drawer.getByRole("button", { name: "Save draft" }).click();
      await expect(toast(page, "Draft saved")).toBeVisible();
      day.title = title!;
      day.rosterSize = rosterSize;
      day.names = names;
      day.inCount = rosterSize;
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
    });

    await test.step("the draft is still there when it is opened again", async () => {
      await thisRegister().getByRole("button", { name: "Take register" }).click();
      const drawer = page.getByRole("dialog", { name: "Attendance register" });
      const athletes = drawer.getByRole("list", { name: "Athletes" });
      await expect(drawer.getByText(`${day.rosterSize}/${day.rosterSize} marked`)).toBeVisible();
      await expect(
        athletes.getByRole("button", { name: `Late: ${day.names[0]}`, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(athletes.getByRole("button", { name: /^Present: /, pressed: true })).toHaveCount(
        day.rosterSize - 1,
      );

      await drawer.getByRole("button", { name: /^Submit register/ }).click();
      await expect(toast(page, "Register submitted")).toBeVisible();
      await expect(drawer).toBeHidden();
    });

    await test.step("it is no longer due on the dashboard", async () => {
      await expect(thisRegister()).toHaveCount(0);
    });

    await test.step("the registers page shows it submitted, all marked, and locked", async () => {
      await openConsole(page, "/attendance/registers?range=month");
      const grid = page.getByRole("grid", { name: "Registers" });
      const saved = grid
        .getByRole("row")
        .filter({ hasText: team! })
        .filter({ hasText: title! })
        .filter({ hasText: date });
      await expect(saved.first()).toContainText("Submitted");
      await expect(saved.first()).toContainText(`${day.rosterSize}/${day.rosterSize}`);

      await saved.first().getByRole("rowheader").click();
      const drawer = page.getByRole("dialog", { name: "Attendance register" });
      await expect(drawer.getByText(/This register was submitted/)).toBeVisible();
      const late = drawer
        .getByRole("list", { name: "Athletes" })
        .getByRole("button", { name: `Late: ${day.names[0]}`, exact: true });
      await expect(late).toHaveAttribute("aria-pressed", "true");
      await expect(late).toBeDisabled();
    });
  });
});

/** One arrivals row: the name (before the badges and the state pill) and whether the child is still expected. */
const parseArrival = (text: string) => ({
  name: text
    .replace(
      /\s*(Medical alert)?\s*(Expected|Not coming|Arrived|Checked in|In session|Waiting for pickup|Picked up)[\s\S]*$/,
      "",
    )
    .trim(),
  expected: /\bExpected\b/.test(text),
  here: !/\b(Expected|Not coming|Picked up)\b/.test(text),
});

/** "3 here · 9 expected · 0 not coming · 0 picked up": the session card's counts line. */
async function readCounts(line: Locator) {
  const m = /(\d+) here · (\d+) expected · (\d+) not coming · (\d+) picked up/.exec(
    (await line.innerText()) ?? "",
  );
  expect(m, "the session's counts line").toBeTruthy();
  return { here: Number(m![1]), expected: Number(m![2]) };
}

test.describe("front desk day (Hessa Al Suwaidi)", () => {
  test.use({ persona: "frontDesk" });

  test("a child is checked in and the desk's counts agree", async ({ page }) => {
    await openConsole(page, "/front-desk");
    await expect(page.getByRole("heading", { name: "Reception", level: 1 })).toBeVisible();
    // Today's sessions load after the page.
    await expect(page.getByRole("status", { name: "Loading today's sessions" })).toHaveCount(0, {
      timeout: 30_000,
    });
    const arrivals = page.getByRole("list", { name: /^Arrivals for / });
    await expect(
      arrivals.getByRole("listitem").filter({ hasText: "Expected" }).first(),
      "a child still expected on today's board",
    ).toBeVisible();

    // The coach's session, when it is on today's board (a register is for a session that has
    // started, so it is there only when it is today's); else the first session with a child left.
    const coachList = day.title
      ? page.getByRole("list", { name: `Arrivals for ${day.title}`, exact: true })
      : null;
    const onBoard = coachList ? (await coachList.count()) > 0 : false;
    if (!onBoard)
      test.info().annotations.push({
        type: "note",
        description: "the coach's session is not on today's desk board: no cross-check with it",
      });

    const everyone = (await arrivals.getByRole("listitem").allInnerTexts()).map(parseArrival);
    const coachRows = onBoard
      ? (await coachList!.getByRole("listitem").allInnerTexts()).map(parseArrival)
      : [];
    // A check-in can't be undone: take a child still expected, whose name the board shows once
    // (the generated squads repeat a few), and hold the row by that name so it stays this row.
    const unique = (n: string) => everyone.filter((r) => r.name === n).length === 1;
    const pick =
      coachRows.find((r) => r.expected && unique(r.name)) ??
      everyone.find((r) => r.expected && unique(r.name));
    expect(pick?.name, "a child still expected whose name is unique on the board").toBeTruthy();
    const name = pick!.name;
    const list = arrivals
      .filter({ has: page.getByRole("listitem").filter({ hasText: name }) })
      .first();
    const child = list.getByRole("listitem").filter({ hasText: name });
    const counts = list.locator("..").getByText(/\d+ here · \d+ expected · \d+ not coming/);
    // The strip is a KpiStrip (role group); its second figure is "On site".
    const onSite = page
      .getByRole("group", { name: "Today at a glance" })
      .getByRole("definition")
      .nth(1);

    const before = await readCounts(counts);
    const siteBefore = Number(await onSite.textContent());

    await test.step("check the child in", async () => {
      await expect(child).toContainText("Expected");
      await child.getByRole("button", { name: "Check in" }).click();
      await expect(child).toContainText("Checked in");
      await expect(child.getByRole("button", { name: "Pickup" })).toBeVisible();
    });

    await test.step("the desk's numbers agree with each other", async () => {
      // The session's "here" is one more and "expected" one fewer.
      await expect.poll(async () => (await readCounts(counts)).here).toBe(before.here + 1);
      expect((await readCounts(counts)).expected).toBe(before.expected - 1);
      // …and it is exactly the children the list shows as here.
      const rows = (await list.getByRole("listitem").allInnerTexts()).map(parseArrival);
      expect((await readCounts(counts)).here).toBe(rows.filter((r) => r.here).length);
      // Other workers may check children in too: at least this one more on the day's strip.
      await expect.poll(async () => Number(await onSite.textContent())).toBeGreaterThan(siteBefore);
    });

    await test.step("the desk and the coach are talking about the same children", async () => {
      test.skip(!onBoard || day.names.length === 0, "the coach's session is not on today's board");
      // Every child the coach marked present or late is on the desk's list for that session.
      const text = await coachList!.first().innerText();
      for (const marked of day.names) expect(text).toContain(marked);
      expect(
        (await coachList!.first().getByRole("listitem").count()) >= day.inCount,
        "the desk's list is at least as long as the coach's marked register",
      ).toBe(true);
    });
  });
});
