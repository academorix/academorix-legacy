import { asArray, asNumber, asString, dig, expectOk, LiveApi } from "../support/live/api";
import { signUpAcademy } from "../support/live/signup";
import { expect, test } from "../support/live/test";
import { openConsole, pick } from "../support/live/ui";
import { picker, pickMany } from "../support/ui";

/*
 * J1 — a founder signs up and gets going (real backend, no fixtures), on both sign-up paths
 * (ACA-2135: sign-up is open, and a new academy is founding while founding places remain):
 *   (a) founding — /sign-up → account → verification link → academy details → the console with the
 *       founding banner "Founding academy: free until <date>" (the free months' real end, in the
 *       console's locale), never the 15-day trial copy;
 *   (b) the standard 15-day trial (as once the places are used up) — the same sign-up → the 15-day
 *       Pro trial banner → add a team → invite a coach. Also proves the new academy is its own
 *       world: none of Elite's people are visible to it.
 * The path is chosen per run's address through the local-only `POST /dev/tenancy/founding-choice`
 * (signUpAcademy's `path`): used once by that sign-up and forgotten after, so the journey is
 * hermetic and parallel-safe whatever places earlier runs took. The Ops setting
 * `foundingOffer.places` is never written (it can't go below 1, and tenancy reads it through a
 * 60-second cache).
 *
 * Needs a LOCAL backend (the verification link comes from `GET /dev/signup-outbox`); no demo
 * password. Every run creates a new academy with a unique address, so reruns never collide.
 */

test.use({ persona: null });

/** Any wording of the standard trial's length, which a founding academy must never read. */
const FIFTEEN_DAY = /15-day|\b1[45] days?\b/;

test("founding while places remain: the founding banner shows the free months' end, never the 15-day trial", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const api = LiveApi.over(context.request); // the browser's own session cookies
  await signUpAcademy(page, "Falcon Swim", "founding");

  await test.step("the plan answer says founding: Pro, free, the trial is the free months", async () => {
    const plan = expectOk(await api.get("/tenancy/plan"), "GET /tenancy/plan");
    expect(dig(plan, "status")).toBe("trialing");
    expect(dig(plan, "trialKind")).toBe("founding");
    expect(dig(plan, "plan")).toBe("pro");
    expect(dig(plan, "offer", "free")).toBe(true);
    expect(asNumber(dig(plan, "daysLeft"))).toBeGreaterThan(300);
  });

  await test.step("the founding banner names the end date in the console's locale", async () => {
    const plan = expectOk(await api.get("/tenancy/plan"), "GET /tenancy/plan");
    const ends = asString(dig(plan, "trialEndsAt"));
    expect(ends, "the free months end on a date").toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // The console formats with the page's own locale and time zone (trial-copy.ts `longDate`).
    const date = await page.evaluate(
      (iso) =>
        new Intl.DateTimeFormat(document.documentElement.lang || "en", {
          dateStyle: "long",
        }).format(new Date(iso)),
      ends ?? "",
    );
    const banner = page.getByTestId("founding-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(`Founding academy: free until ${date}.`);
    await expect(banner).not.toContainText(FIFTEEN_DAY);
    await expect(banner).not.toContainText(/\b3\d\d days?\b/);
    await expect(page.getByTestId("trial-banner")).toHaveCount(0);
    await expect(banner.getByRole("button", { name: "View plan" })).toBeVisible();
  });
});

test("the standard 15-day trial once places are used up → trial banner → add a team → invite a coach", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const api = LiveApi.over(context.request); // the browser's own session cookies
  const founder = await signUpAcademy(page, "Falcon Swim", "trial");

  await test.step("the 15-day trial banner shows the days left", async () => {
    const banner = page.getByTestId("trial-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/Your 15-day free trial ends in 1[45] days?\b/);
    await expect(page.getByTestId("founding-banner")).toHaveCount(0);
    await expect(banner.getByRole("button", { name: "Choose plan" })).toBeVisible();

    const plan = expectOk(await api.get("/tenancy/plan"), "GET /tenancy/plan");
    expect(dig(plan, "status")).toBe("trialing");
    expect(dig(plan, "trialKind")).toBe("trial");
    expect(dig(plan, "offer")).toBeNull();
    expect(dig(plan, "plan")).toBe("pro");
    expect(asNumber(dig(plan, "daysLeft"))).toBeGreaterThanOrEqual(14);
  });

  await test.step("add a team", async () => {
    await openConsole(page, "/teams/new");
    const flow = page.getByRole("dialog", { name: "New team" });
    await flow.getByRole("textbox", { name: /Team name/ }).fill("U10 Falcons");
    await flow.getByRole("textbox", { name: /Age group/ }).fill("U10");
    // One branch (named after the academy, sign-up M15): the form puts the team there and
    // shows no Branch field; with more than one, the founder picks it.
    const branch = flow.getByRole("button", { name: /Branch/ });
    if (await branch.count()) await pick(page, branch, founder.academy);
    await flow.getByRole("button", { name: "Create team" }).click();
    await expect(flow).toBeHidden();
    await openConsole(page, "/teams");
    await expect(page.getByText("U10 Falcons").first()).toBeVisible();
  });

  await test.step("invite a coach", async () => {
    const teams = expectOk(await api.get("/tenancy/teams"), "GET /tenancy/teams");
    const row = asArray(dig(teams, "teams")).find(
      (r) => asString(dig(r, "team", "name")) === "U10 Falcons",
    );
    const teamId = asString(dig(row, "team", "id"));
    expect(teamId, "the new team's public id").toMatch(/^tea_/);

    // The same flow through the UI (/people/coaches/invite), then verified at the API.
    const coachEmail = `coach.${founder.run}@falcon.example`;
    await openConsole(page, "/people/coaches/invite");
    const flow = page.getByRole("dialog", { name: "Invite a coach" });
    // Backlog E18: one or more addresses, then role (Coach here) and teams; the name is optional.
    await flow.getByRole("textbox", { name: /Email addresses/ }).fill(coachEmail);
    await flow.getByRole("textbox", { name: /^Name/ }).fill("Karim Coach");
    await pickMany(page, picker(flow, /Teams\*?$/), [/^U10 Falcons/]);
    await flow.getByRole("button", { name: "Send invite" }).click();
    await expect(flow).toBeHidden();

    const listed = expectOk(await api.get("/iam/invites"), "GET /iam/invites");
    const mine = asArray(dig(listed, "invites")).find(
      (i) => asString(dig(i, "email")) === coachEmail,
    );
    expect(mine, "the invite is listed").toBeDefined();
    expect(asString(dig(mine, "status"))).toBe("pending");
  });

  await test.step("the new academy sees none of Elite's people", async () => {
    const athletes = expectOk(await api.get("/people/athletes"), "GET /people/athletes");
    expect(asNumber(dig(athletes, "total"))).toBe(0);
    await openConsole(page, "/people/athletes");
    await expect(page.getByText(/Adam Al Mansoori|Layla Al Mansoori|Zain Rahman/)).toHaveCount(0);
  });
});
