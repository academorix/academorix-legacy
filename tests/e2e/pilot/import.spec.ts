import type { Locator, Page } from "@playwright/test";

import { expect, openConsole, test } from "../support/console-test";
import { API_URL, isLocalApi } from "../api/support/env";
import { uniqueSurname } from "../support/people";
import { setChecked } from "../support/ui";

/*
 * Pilot, week 1: the import of an academy's people, the way a migrating academy meets it (Oryx's
 * import is Thu 26 Nov). Three files in the order the academy sends them, each through the console's
 * import drawer (Upload, Map, Validate, Confirm, Complete) with made-up, Oryx-shaped CSVs:
 *
 *   1. teams       "U11/12 Blue", "U13 Red" (a team name with a slash is how Oryx names them)
 *   2. athletes    INTO those teams, minutes after the teams file. This is the PR 871 case: teams
 *                  imported without a season were invisible to the athletes import ("No team
 *                  called ..."); imported teams now join the current season, so the athletes
 *                  land. One row names a team that does not exist: its message is read, and the
 *                  good rows still import.
 *   3. guardians   linked to those athletes by full name; a bad email and an unknown athlete are
 *                  read as messages, the good row links.
 *
 * Everything is made up (fictional names, @example.test addresses, a random surname per run so a
 * second run never collides). LOCAL ONLY (lead's e2e safety guard): the file skips unless the API
 * is on this machine, and "Hold family invite emails" is switched on before every confirm that
 * has it, so no invite is sent (the local providers are fakes anyway). Writes persist in the local
 * database like the other console journeys (re-seed for a clean slate).
 *
 * FOR THE TESTBED: needs `encore run` seeded and the console project (owner persona). The `pilot`
 * folder needs a Playwright project: see the wiring note at the end of this file. The teams use
 * football and the age group "Open" (no age rule), so the athletes' birth dates cannot fail an age
 * check; if the seed academy has football switched off, change SPORT below.
 */

const SPORT = "football";
// The demo academy has more than one branch (Downtown Sports Park, Marina Aquatics Centre), and a team row with an
// empty `branch` reads "Name the branch" there: the file names it. Both teams go to the branch the athletes train at.
const BRANCH = "Downtown Sports Park";
const stamp = Date.now().toString(36);
const surname = uniqueSurname("Oryx");

const TEAM_A = `U11/12 Blue ${stamp}`;
const TEAM_B = `U13 Red ${stamp}`;
const NO_SUCH_TEAM = `U99 Ghost ${stamp}`;

const csv = (...lines: string[]) => lines.join("\n");

const TEAMS_CSV = csv(
  "name,branch,sport,age_group,level,capacity,season",
  `${TEAM_A},${BRANCH},${SPORT},Open,development,18,`,
  `${TEAM_B},${BRANCH},${SPORT},Open,advanced,20,`,
);

const ATHLETES = {
  omar: { first: "Omar", gender: "male", dob: "2015-03-09", team: TEAM_A },
  lina: { first: "Lina", gender: "female", dob: "2014-11-21", team: TEAM_B },
  ghost: { first: "Sami", gender: "male", dob: "2015-06-02", team: NO_SUCH_TEAM },
} as const;

const fullName = (a: { first: string }) => `${a.first} ${surname}`;

const ATHLETES_CSV = csv(
  "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_last_name,guardian_email,guardian_phone,relationship,team,jersey,id",
  ...Object.values(ATHLETES).map(
    (a, i) =>
      `${a.first},${surname},${a.dob},${a.gender},Rania,${surname},rania.${stamp}.${i}@example.test,+971500000${100 + i},mother,${a.team},${i + 7},`,
  ),
);

const GUARDIANS_CSV = csv(
  "athlete,first_name,last_name,email,phone,relationship,primary,can_pick_up",
  `${fullName(ATHLETES.omar)},Khalid,${surname},khalid.${stamp}@example.test,+971500000201,father,no,yes`,
  `${fullName(ATHLETES.lina)},Mona,${surname},not-an-email,,aunt,no,no`,
  `Nobody Here${stamp},Zed,${surname},zed.${stamp}@example.test,,other,no,no`,
);

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  test.skip(!isLocalApi, `local services only: ${API_URL} is not a local API`);
});

/** Paste the CSV and walk Upload → Map → Validate; the dry run has finished when this returns. */
async function check(page: Page, route: string, title: string, text: string) {
  await openConsole(page, route);
  const drawer = page.getByRole("dialog", { name: title });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("textbox", { name: "Or paste CSV" }).fill(text);
  // The primary's name carries its keyboard hint, so match the start of it.
  const next = drawer.getByRole("button", { name: /^Next\b/ });
  await next.click(); // → Map (the headers are the field names, so every column is matched)
  await expect(drawer.getByText("Step 2 of", { exact: false })).toBeVisible();
  await next.click(); // → Validate: the server dry run, nothing is saved
  await expect(drawer.getByText("Step 3 of", { exact: false })).toBeVisible();
  await expect(
    drawer.getByRole("status").filter({ hasText: /Checking \d+ rows? against your academy/ }),
  ).toBeHidden();
  return { drawer, next };
}

/** Confirm → Import → Complete: holds the family invite emails first, then reads the success title. */
async function finish(drawer: Locator, next: Locator, success: RegExp) {
  await next.click(); // → Confirm
  const hold = drawer.getByRole("switch", { name: "Hold family invite emails" });
  if (await hold.count()) await setChecked(hold, true);
  await drawer.getByRole("button", { name: /^Import$/ }).click();
  await expect(drawer.getByText(success).first()).toBeVisible({ timeout: 30_000 });
}

test("1. teams: two Oryx-shaped teams import and join the current season", async ({ page }) => {
  const { drawer, next } = await check(page, "/teams/import", "Import teams", TEAMS_CSV);
  await expect(drawer.getByText(TEAM_A).first()).toBeVisible();
  await expect(drawer.getByText(TEAM_B).first()).toBeVisible();
  // Both rows are ready: nothing to fix.
  await expect(drawer.getByText("What to fix")).toBeHidden();
  await finish(drawer, next, /2 teams imported/);
});

test("2. athletes into those teams: the season case lands, a missing team reads as a message", async ({
  page,
}) => {
  const { drawer, next } = await check(
    page,
    "/people/athletes/import",
    "Import athletes",
    ATHLETES_CSV,
  );

  // PR 871: the teams imported a moment ago are found (they have a season), so these rows are ready.
  for (const a of [ATHLETES.omar, ATHLETES.lina]) {
    const row = drawer.getByRole("listitem").filter({ hasText: fullName(a) });
    await expect(row.getByText("Ready")).toBeVisible();
    await expect(row).not.toContainText("No team called");
  }

  // The bad row: the team does not exist in any season. The message names the team and says where
  // to give a team a season (the text PR 871 added), and it is listed under "What to fix".
  const bad = drawer.getByRole("listitem").filter({ hasText: fullName(ATHLETES.ghost) });
  await expect(bad).toContainText(
    `No team called "${NO_SUCH_TEAM}" in a season. If the team exists, give it a season first (Teams, then edit the team)`,
  );
  await expect(drawer.getByText("What to fix")).toBeVisible();

  // Only the good rows are created; the bad one is skipped, not fatal.
  await finish(drawer, next, /2 athletes imported/);
});

test("3. guardians linked by athlete name: a bad email and an unknown athlete read as messages", async ({
  page,
}) => {
  const { drawer, next } = await check(
    page,
    "/people/guardians/import",
    "Import guardians",
    GUARDIANS_CSV,
  );

  const ok = drawer.getByRole("listitem").filter({ hasText: `Khalid ${surname}` });
  await expect(ok.getByText("Ready")).toBeVisible();

  const badEmail = drawer.getByRole("listitem").filter({ hasText: `Mona ${surname}` });
  await expect(badEmail).toContainText(`"not-an-email" isn't an email`);

  const unknown = drawer.getByRole("listitem").filter({ hasText: `Zed ${surname}` });
  await expect(unknown).toContainText(
    `No athlete "Nobody Here${stamp}" whose guardians you can manage`,
  );

  await finish(drawer, next, /1 guardian linked/);
});

/*
 * WIRING FOR THE OWNING LANE (not done here: playwright.config.ts is outside this lane's file
 * list). This spec needs the console project's server, owner login and viewport, but its folder is
 * new. Add a project beside "console" with the same `dependencies: ["console-setup"]` and `use`,
 * and `testDir: "./pilot"`, `testMatch: /import\.spec\.ts/` (the family billing spec in this
 * folder needs the separate browserless `pilot-api` project described in its own file).
 */
