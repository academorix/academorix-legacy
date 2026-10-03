import { asString, dig, expectOk, LiveApi } from "../support/live/api";
import { trialExpiryHookAvailable } from "../support/live/env";
import { signUpAcademy } from "../support/live/signup";
import { expect, test } from "../support/live/test";
import { openConsole } from "../support/live/ui";

/*
 * J5 — the 15-day Pro trial and what follows (owner decision 2026-10-03: no Free plan;
 * Starter AED 249 / Pro 449 / Business 799 / Enterprise from 2,500; read-only after expiry
 * until a plan is chosen; nothing is ever deleted).
 *
 *   • plan page + choosing a plan during the trial — runs against any local backend.
 *   • expiry → read-only → refused writes → choose a plan → writes work — needs a way to move
 *     an academy's trial into the past. The only expiry paths today are the hourly cron body
 *     and `POST /internal/tenancy/plan` (both unexposed), so that journey is `fixme` until the
 *     backend offers a LOCAL-ONLY hook (contract in docs/TESTING.md, "Backend hooks the suite
 *     needs"). Set E2E_TRIAL_EXPIRY_HOOK=1 once it exists and the same test runs.
 */

test.use({ persona: null });

const READ_ONLY_MESSAGE = "Choose a plan to keep working";

test("the plan page offers the four paid plans (no Free) and choosing one ends the trial banner", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await signUpAcademy(page);
  const api = LiveApi.over(context.request);

  await openConsole(page, "/settings/plan");
  await expect(page.getByText(/15-day free trial/).first()).toBeVisible();
  await expect(page.getByText(/\bFree\b plan/i)).toHaveCount(0);
  for (const price of ["249", "449", "799", "2,500"])
    await expect(page.getByText(price).first(), `AED ${price} is on the plan page`).toBeVisible();

  await page.getByRole("button", { name: "Choose Starter" }).click();
  await expect(page.getByText(/You're on Starter now/)).toBeVisible();
  await expect(page.getByTestId("trial-banner")).toHaveCount(0);

  const plan = expectOk(await api.get("/tenancy/plan"), "GET /tenancy/plan");
  expect(dig(plan, "plan")).toBe("starter");
  expect(dig(plan, "status")).toBe("active");
});

test("trial expiry → read-only with the upgrade message → choose a plan → writes work", async ({
  page,
  context,
}) => {
  test.fixme(
    !trialExpiryHookAvailable,
    "needs a local-only backend hook that expires the caller's academy trial " +
      "(proposed: POST /dev/expire-trial, tenant from AuthData) — see docs/TESTING.md",
  );
  test.setTimeout(240_000);
  await signUpAcademy(page);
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
    await page.getByTestId("read-only-banner").getByRole("button", { name: "Choose plan" }).click();
    await expect(page).toHaveURL(/\/settings\/plan$/);
    await page.getByRole("button", { name: "Choose Pro" }).click();
    await expect(page.getByText(/You're on Pro now/)).toBeVisible();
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
