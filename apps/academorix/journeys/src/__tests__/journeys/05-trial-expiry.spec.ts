import { asString, dig, expectOk, LiveApi } from "../support/live/api";
import { signUpAcademy } from "../support/live/signup";
import { expect, test } from "../support/live/test";
import { billingLoaded, choosePlan, openConsole } from "../support/live/ui";

/*
 * J5 — the 15-day Pro trial and what follows (owner decision 2026-10-03: no Free plan;
 * Starter AED 249 / Pro 449 / Business 1,099 / Enterprise from 3,299 (price book version 4,
 * 2026-11-15); read-only after expiry until a plan is chosen; nothing is ever deleted).
 *
 *   • plan page + choosing a plan during the trial — runs against any local backend.
 *   • expiry → read-only → refused writes → choose a plan → writes work — moves the new
 *     academy's trial into the past through the local-only `POST /dev/expire-trial`
 *     (services/platform/identity/tenancy/src/modules/tenancy/actions/plans.action.ts; tenant from AuthData, refused outside a local backend).
 *
 * Choosing a plan: with no Stripe key the local backend's fake billing takes it at once; with a
 * Stripe test key the console sends the founder to Stripe Checkout (stubbed here), so what
 * follows a paid checkout (the webhook activating the plan) is not part of this journey and
 * those steps skip, saying so.
 */

const STRIPE_SKIP =
  "the local backend has a Stripe test key: the plan is paid on Stripe Checkout, which this journey does not drive";

test.use({ persona: null });

const READ_ONLY_MESSAGE = "Choose a plan to keep working";

test("the plan page offers the four paid plans (no Free) and choosing one ends the trial banner", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  // ACA-2135: the standard 15-day trial (as once founding places are used up), per this address.
  await signUpAcademy(page, "Falcon Swim", "trial");
  const api = LiveApi.over(context.request);

  const billing = billingLoaded(page);
  await openConsole(page, "/settings/plan");
  await billing;
  await expect(page.getByText(/15-day free trial/).first()).toBeVisible();
  await expect(page.getByText(/\bFree\b plan/i)).toHaveCount(0);
  for (const price of ["249", "449", "1,099", "3,299"])
    await expect(page.getByText(price).first(), `AED ${price} is on the plan page`).toBeVisible();

  const outcome = await choosePlan(page, "Starter");
  test.skip(outcome === "checkout", STRIPE_SKIP);
  await expect(page.getByTestId("trial-banner")).toHaveCount(0);

  const plan = expectOk(await api.get("/tenancy/plan"), "GET /tenancy/plan");
  expect(dig(plan, "plan")).toBe("starter");
  expect(dig(plan, "status")).toBe("active");
});

test("trial expiry → read-only with the upgrade message → choose a plan → writes work", async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  // ACA-2135: the standard 15-day trial (as once founding places are used up), per this address.
  await signUpAcademy(page, "Falcon Swim", "trial");
  const api = LiveApi.over(context.request);

  await test.step("expire the trial through the backend hook", async () => {
    expectOk(await api.post("/dev/expire-trial"), "POST /dev/expire-trial");
    await page.reload();
    const banner = page.getByTestId("read-only-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/read-only/i);
  });

  await test.step("reads still work, writes are refused with the upgrade message", async () => {
    expectOk(await api.get("/tenancy/teams"), "reads stay open");
    const refused = await api.post("/iam/invites", {
      email: "during-read-only@falcon.example",
      name: "During Read Only",
      role: "front_desk",
    });
    expect(refused.status).toBe(400);
    expect(refused.code).toBe("failed_precondition");
    expect(refused.message).toBe(READ_ONLY_MESSAGE);
    expect(JSON.stringify(refused.body)).toContain("plan_status");
  });

  await test.step("choose a plan", async () => {
    const billing = billingLoaded(page);
    await page.getByTestId("read-only-banner").getByRole("button", { name: "Choose plan" }).click();
    await expect(page).toHaveURL(/\/settings\/plan$/);
    await billing;
    const outcome = await choosePlan(page, "Pro");
    test.skip(outcome === "checkout", STRIPE_SKIP);
    await expect(page.getByTestId("read-only-banner")).toHaveCount(0);
  });

  await test.step("writes work again", async () => {
    const plan = expectOk(await api.get("/tenancy/plan"), "GET /tenancy/plan");
    expect(asString(dig(plan, "status"))).toBe("active");
    const invite = await api.post("/iam/invites", {
      email: "after-expiry@falcon.example",
      name: "After Expiry",
      role: "front_desk",
    });
    expect(invite.status, `a write after choosing a plan: ${invite.message ?? ""}`).toBe(200);
  });
});
