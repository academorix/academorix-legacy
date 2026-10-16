import { expect, test } from "@playwright/test";

/*
 * The WEB half of the desktop app's sign-in (docs/adr/0021): /desktop/sign-in. Signed out, a
 * well-formed link goes to the sign-in page and keeps its way back; a malformed one says so and
 * hands nothing off. (The handoff itself needs a live backend: identity's desktop-handoff tests.)
 */

// Signed out, whatever the project's shared storage state is.
test.use({ storageState: { cookies: [], origins: [] } });

const CHALLENGE = "c".repeat(43);
const STATE = "s".repeat(43);

test("a well-formed link sends a signed-out visitor to sign in, keeping the way back", async ({
  page,
}) => {
  await page.goto(`/desktop/sign-in?challenge=${CHALLENGE}&state=${STATE}`);
  await page.waitForURL(/\/sign-in\?next=/);
  const next = new URL(page.url()).searchParams.get("next");
  expect(next).toBe(`/desktop/sign-in?challenge=${CHALLENGE}&state=${STATE}`);
});

test("a malformed link is refused, with no button that hands anything off", async ({ page }) => {
  await page.goto("/desktop/sign-in?challenge=short&state=x");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: /desktop app/i })).toHaveCount(0);
});
