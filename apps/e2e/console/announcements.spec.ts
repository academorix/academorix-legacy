import type { Locator, Page } from "@playwright/test";

import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { choose, commitFlow, picker, pickMany, toast } from "../support/ui";

/*
 * Announcements (owner/staff). /communication/announcements/new is the "Send announcement"
 * focus flow (`notifications/send-announcement.tsx`): Audience (who / where / teams, with a live
 * recipient count) → Channels → Content (title, message) → Schedule → Review. The audience
 * starts at Guardians; the review lists each step's answers. Sending answers at once ("Sending
 * announcement") and the fan-out runs in the background; the list shows its progress.
 */

const openFlow = async (page: Page) => {
  await openConsole(page, "/communication/announcements/new");
  const flow = page.getByRole("dialog", { name: "Send announcement" });
  await expect(flow.getByRole("heading", { name: "Audience" })).toBeVisible();
  return flow;
};

const next = (flow: Locator) => flow.getByRole("button", { name: "Continue" }).click();

/** Content step: the required title and message. */
async function compose(flow: Locator, title: string, body: string) {
  await flow.getByRole("textbox", { name: /Title/ }).fill(title);
  await flow.getByRole("textbox", { name: /Message/ }).fill(body);
}

test.describe("announcements (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test("send an announcement to all active athletes and guardians", async ({ page }) => {
    const flow = await openFlow(page);

    await test.step("audience: guardians (the default) and athletes, with the live counts", async () => {
      await expect(flow.getByRole("grid", { name: /^Who/ })).toContainText("Guardians");
      await pickMany(page, picker(flow, /Who\*?$/), [/^Athletes/]);
      await expect(flow.getByRole("grid", { name: /^Who/ })).toContainText("Athletes");
      await expect(flow.getByText(/\d+ guardians? · \d+ athletes?/)).toBeVisible();
      await next(flow);
    });

    await test.step("channels (defaults), then compose: title and body", async () => {
      await next(flow);
      await compose(
        flow,
        "E2E: End-of-term schedule",
        "Last session is on 15 December. Have a great break!",
      );
      await next(flow);
    });

    await test.step("schedule now (default), review shows the audience, send", async () => {
      await next(flow);
      const audience = flow.getByRole("region", { name: "Audience" });
      await expect(audience).toContainText("Guardians");
      await expect(audience).toContainText("Athletes");
      await expect(flow.getByRole("region", { name: "Content" })).toContainText(
        "E2E: End-of-term schedule",
      );
      await commitFlow(flow);
    });

    // The send answers at once and fans out in the background (ACA-2120).
    await expect(toast(page, "Sending announcement")).toBeVisible();
    await expect(flow).toBeHidden();
    // The announcements list shows it.
    await expect(
      page.getByRole("main").getByText("E2E: End-of-term schedule").first(),
    ).toBeVisible();
  });

  test("send to a specific team", async ({ page }) => {
    const flow = await openFlow(page);

    await pickMany(page, picker(flow, /Teams\*?$/), [/^U10 Boys/]);
    await expect(flow.getByRole("grid", { name: /^Teams/ })).toContainText("U10 Boys");
    await next(flow);
    await next(flow);
    await compose(flow, "E2E: Squad update", "Training moved to 17:00 this Thursday.");
    await next(flow);
    await next(flow);
    await expect(flow.getByRole("region", { name: "Audience" })).toContainText("U10 Boys");
    await commitFlow(flow);

    await expect(toast(page, "Sending announcement")).toBeVisible();
  });

  test("schedule for later (demo mode sends immediately)", async ({ page }) => {
    const flow = await openFlow(page);

    await next(flow);
    await next(flow);
    await compose(flow, "E2E: Scheduled test", "This was scheduled.");
    await next(flow);

    // Schedule: "At a set time" opens Send at (an hour from now by default). The pinned page
    // clock is behind the server's, so the server may treat the time as due and send at once.
    await choose(page, picker(flow, /Send\*?$/), "At a set time");
    await expect(flow.getByText("Send at", { exact: true }).first()).toBeVisible();
    await next(flow);

    await commitFlow(flow);
    await expect(toast(page, /Sending announcement|Announcement scheduled/)).toBeVisible();
  });
});
