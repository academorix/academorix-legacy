import { expect, openConsole, test } from "../support/console-test";
import { addAthlete, archiveAthlete, archiveBySurname, uniqueSurname } from "../support/people";
import { choose, fillDate, picker, setChecked, toast } from "../support/ui";

/** Surnames the tests in this file registered; archived after each test (pass or fail). */
const made: string[] = [];

test.describe("athletes (owner)", () => {
  // Free their places again (the seed's U10 Boys holds 14 of 16) and keep reruns clean.
  test.afterEach(async ({ page }) => {
    while (made.length) await archiveBySurname(page, made.pop()!);
  });

  test("register an athlete: every step, then commit", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    await page.getByRole("button", { name: "Register athlete" }).click();
    await expect(page).toHaveURL(/\/people\/athletes\/new$/);
    const flow = page.getByRole("dialog", { name: "Register athlete" });
    const steps = flow.getByRole("list", { name: "Register athlete progress" });

    // A surname of this run: the duplicate check refuses a second "Test Runner" born the same day.
    const surname = uniqueSurname("Runner");
    made.push(surname);
    await test.step("1 · athlete", async () => {
      await flow.getByLabel("First name").fill("Test");
      await flow.getByLabel("Last name").fill(surname);
      await fillDate(flow.getByRole("group", { name: /Date of birth/ }), "2017-03-14");
      await choose(page, picker(flow, /Gender\*?$/), "Male");
      await flow.getByRole("button", { name: "Continue" }).click();
      await expect(steps.getByRole("button", { name: "Athlete , completed" })).toBeVisible();
    });

    await test.step("2 · guardian in a stacked drawer", async () => {
      await expect(flow.getByText("No guardians yet.")).toBeVisible();
      await flow.getByRole("button", { name: "Add guardian" }).click();
      const guardian = page.getByRole("dialog", { name: "Add guardian" });
      await guardian.getByLabel("First name").fill("Nadia");
      await guardian.getByLabel("Last name").fill("Runner");
      await guardian.getByRole("textbox", { name: "Email" }).fill("nadia.runner@example.com");
      // The select, not the field's "Help: Relationship" button beside it.
      const relationship = guardian
        .getByRole("button", { name: /Relationship/ })
        .and(guardian.locator('[aria-haspopup="listbox"]'));
      await choose(page, relationship, "Mother");
      await setChecked(guardian.getByRole("switch", { name: /emergency medical treatment/ }));
      await guardian.getByRole("button", { name: "Save guardian" }).click();
      await expect(guardian).toBeHidden();
      await expect(flow.getByText("Nadia Runner")).toBeVisible();
      await flow.getByRole("button", { name: "Continue" }).click();
    });

    await test.step("3 · documents (optional)", async () => {
      await expect(flow.getByRole("heading", { name: "Documents", level: 2 })).toBeVisible();
      await flow.getByRole("button", { name: "Continue" }).click();
    });

    await test.step("4 · enrollment with the eligibility check", async () => {
      // The select, not the field's "Help: Team" button beside it.
      const team = flow
        .getByRole("button", { name: /Team$/ })
        .and(flow.locator('[aria-haspopup="listbox"]'));
      await choose(page, team, /^U10 Boys/);
      const eligibility = flow.getByRole("region", { name: "Eligibility" });
      await expect(eligibility.getByText("Age · Pass")).toBeVisible();
      await flow.getByRole("button", { name: "Continue" }).click();
    });

    await test.step("5 · membership and first invoice", async () => {
      // The picker, not the field's "About Membership plan" help button.
      await choose(page, picker(flow, /Membership plan$/), /Football · Monthly/);
      const invoice = flow.getByRole("region", { name: "First invoice" });
      await expect(invoice).toContainText("AED 450");
      await expect(invoice).toContainText("Nadia Runner");
      await flow.getByRole("button", { name: "Continue" }).click();
    });

    await test.step("6 · review and commit", async () => {
      await expect(flow.getByRole("region", { name: /^Enrol+ment$/ })).toContainText("U10 Boys");
      await expect(
        flow.getByText("Nothing is saved until you press “Register athlete”."),
      ).toBeVisible();
      const commit = flow.getByRole("button", { name: "Register athlete" });
      await expect(commit).toBeEnabled();
      await commit.click();
    });

    await expect(toast(page, `Test ${surname} registered`)).toBeVisible();
    await expect(page).toHaveURL(/\/people\/athletes\/ath_[a-z0-9_]+$/);
    await expect(
      page
        .getByRole("dialog", { name: "Athlete", exact: true })
        .getByRole("heading", { name: `Test ${surname}` }),
    ).toBeVisible();
  });

  test("register: required fields block Continue", async ({ page }) => {
    await openConsole(page, "/people/athletes/new");
    const flow = page.getByRole("dialog", { name: "Register athlete" });
    await flow.getByRole("button", { name: "Continue" }).click();
    await expect(flow.getByRole("textbox", { name: /First name/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(
      flow.getByRole("heading", { name: "Athlete", level: 2, exact: true }),
    ).toBeVisible();
  });

  test("transfer: request → approve → complete", async ({ page }) => {
    // Its own U10 Boys athlete: a completed transfer moves the child for good.
    const surname = uniqueSurname("Transfer");
    const adam = await addAthlete(page, { firstName: "Adam", lastName: surname, team: "U10 Boys" });
    try {
      await openConsole(page, `/people/athletes/${adam}`);
      const profile = page.getByRole("dialog", { name: "Athlete", exact: true });
      await expect(profile.getByRole("heading", { name: `Adam ${surname}` })).toBeVisible();
      // UK spelling since 8fb9f0b42.
      await profile.getByRole("tab", { name: /Enrolments/ }).click();
      await profile.getByRole("button", { name: "Request transfer" }).first().click();

      const flow = page.getByRole("dialog", { name: "Transfer athlete" });
      await expect(page).toHaveURL(new RegExp(`/people/athletes/${adam}/transfer\\?enrollment=`));
      await flow.getByRole("button", { name: "Continue" }).click(); // From
      await choose(page, flow.getByRole("button", { name: /New team/ }), /^U12 Girls/);
      await flow.getByLabel("Reason").fill("Moving up a squad for the season");
      await flow.getByRole("button", { name: "Continue" }).click(); // To
      await expect(flow.getByRole("switch", { name: /Skill ratings/ })).toBeChecked();
      await flow.getByRole("button", { name: "Continue" }).click(); // Carry-over
      await expect(flow.getByRole("switch", { name: /Approve it now/ })).not.toBeChecked();
      await flow.getByRole("button", { name: "Continue" }).click(); // Approval
      await expect(flow.getByRole("region", { name: "Approval" })).toContainText(
        "Goes to the approval queue",
      );
      await flow.getByRole("button", { name: "Request transfer" }).click();
      await expect(flow).toBeHidden();
      // The enrolment says a move is pending; the request itself lives on the Transfers tab
      // (People 360, c91fe0a4d).
      await expect(profile.getByText("Transfer to U12 Girls — awaiting approval")).toBeVisible();
      await profile.getByRole("tab", { name: /^Transfers/ }).click();

      const transfer = profile
        .getByRole("listitem")
        .filter({ hasText: "Moving up a squad for the season" });
      await expect(transfer).toContainText("Awaiting approval");

      await transfer.getByRole("button", { name: "Approve" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Approve transfer to U12 Girls?" });
      await confirm.getByRole("button", { name: "Approve" }).click();
      await expect(confirm).toBeHidden();
      await expect(transfer).toContainText("Approved by Reem Aziz");

      await transfer.getByRole("button", { name: "Complete transfer" }).click();
      await expect(toast(page, "Moved to U12 Girls")).toBeVisible();
      await expect(profile.getByText("Transfer to U12 Girls")).toHaveCount(0);
    } finally {
      await archiveAthlete(page, adam);
    }
  });

  test("bulk archive two athletes with a reason", async ({ page }) => {
    // Archiving can't be undone from here, so the test archives two athletes it adds itself.
    const surname = uniqueSurname("Archive");
    await addAthlete(page, { firstName: "Faris", lastName: surname });
    await addAthlete(page, { firstName: "Hamza", lastName: surname });
    await openConsole(page, "/people/athletes");
    await page.getByRole("searchbox", { name: "Search" }).fill(surname);
    const faris = page.getByRole("checkbox", { name: new RegExp(`^Select row Faris ${surname}`) });
    const hamza = page.getByRole("checkbox", { name: new RegExp(`^Select row Hamza ${surname}`) });
    await setChecked(faris);
    await setChecked(hamza);
    const bar = page.getByRole("toolbar", { name: "Bulk actions for 2 selected athletes" });
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: "Archive" }).click();

    const confirm = page.getByRole("alertdialog", { name: "Archive 2 athletes?" });
    await confirm.getByRole("button", { name: "Archive" }).click();
    await expect(confirm.getByRole("textbox", { name: /Reason/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await confirm
      .getByRole("textbox", { name: /Reason/ })
      .fill("Left the academy — family relocated");
    await confirm.getByRole("button", { name: "Archive" }).click();
    await expect(confirm).toBeHidden();

    await expect(faris).toHaveCount(0);
    await expect(hamza).toHaveCount(0);
  });
});
