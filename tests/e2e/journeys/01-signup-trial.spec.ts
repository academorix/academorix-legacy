import { asArray, asNumber, asString, dig, expectOk, LiveApi } from "../support/live/api";
import { signUpAcademy } from "../support/live/signup";
import { expect, test } from "../support/live/test";
import { openConsole, pick } from "../support/live/ui";
import { picker, pickMany } from "../support/ui";

/*
 * J1 — a founder signs up and gets going (real backend, no fixtures):
 *   /sign-up → account → verification link (the local backend's dev outbox) → academy details →
 *   the console on a blank academy with the 15-day Pro trial banner → add a team → invite a coach.
 * Also proves the new academy is its own world: none of Elite's people are visible to it.
 *
 * Needs a LOCAL backend (the verification link comes from `GET /dev/signup-outbox`); no demo
 * password. Every run creates a new academy with a unique address, so reruns never collide.
 */

test.use({ persona: null });

test("sign up → trial banner → add a team → invite a coach", async ({ page, context }) => {
  test.setTimeout(180_000);
  const api = LiveApi.over(context.request); // the browser's own session cookies
  const founder = await signUpAcademy(page);

  await test.step("the 15-day trial banner shows the days left", async () => {
    const banner = page.getByTestId("trial-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/\b1[45] days?\b/);
    await expect(banner.getByRole("button", { name: "Choose plan" })).toBeVisible();

    const plan = expectOk(await api.get("/tenancy/plan"), "GET /tenancy/plan");
    expect(dig(plan, "status")).toBe("trialing");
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
