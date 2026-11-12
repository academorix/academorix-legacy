import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { commitFlow, pickMany, picker, setChecked, toast } from "../support/ui";

test.describe("communication & settings (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test("send an announcement to one team's guardians", async ({ page }) => {
    await openConsole(page, "/communication/announcements");
    await page
      .getByRole("button", { name: /Send announcement|New announcement/ })
      .first()
      .click();
    const flow = page.getByRole("dialog", { name: "Send announcement" });

    // Audience — narrowing to a team updates the live count.
    await expect(flow.getByText("41 guardians")).toBeVisible();
    await pickMany(page, picker(flow, /Teams\*?$/), ["U10 Boys · Downtown Sports Park"]);
    await expect(flow.getByText("41 guardians")).toBeHidden();
    await flow.getByRole("button", { name: "Continue" }).click();

    // Channels — in-app always; keep push, drop email.
    await setChecked(flow.getByRole("switch", { name: /^Email/ }), false);
    await flow.getByRole("button", { name: "Continue" }).click();

    // Content — required fields.
    await flow.getByRole("button", { name: "Continue" }).click();
    await expect(flow.getByRole("textbox", { name: /Title/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await flow.getByRole("textbox", { name: /Title/ }).fill("Pitch change on Wednesday");
    await flow
      .getByRole("textbox", { name: /Message/ })
      .fill("Training moves to Pitch 3 this Wednesday. Same time.");
    await flow.getByRole("button", { name: "Continue" }).click();

    // Schedule — send now (default).
    await flow.getByRole("button", { name: "Continue" }).click();
    await expect(flow.getByRole("region", { name: "Content" })).toContainText(
      "Pitch change on Wednesday",
    );
    await commitFlow(flow);

    await expect(flow).toBeHidden();
    await expect(toast(page, /sent|scheduled|Announcement/i)).toBeVisible();
    await expect(
      page.getByRole("main").getByText("Pitch change on Wednesday").first(),
    ).toBeVisible();
  });

  test("settings: the unsaved-changes bar discards, then saves", async ({ page }) => {
    await openConsole(page, "/settings/general");
    const bar = page.getByRole("region", { name: "Unsaved changes" });
    const phone = page.getByRole("textbox", { name: "Phone" });
    await expect(bar).toBeHidden();

    await phone.fill("+971 4 000 0000");
    await expect(bar).toBeVisible();
    // Discarding edits is a press-again button, not a dialog (ui.md, "Confirming").
    await bar.getByRole("button", { name: "Discard" }).click();
    await bar.getByRole("button", { name: "Press again to discard" }).click();
    await expect(bar).toBeHidden();
    await expect(phone).toHaveValue("");

    await phone.fill("+971 4 555 0101");
    await page.getByRole("textbox", { name: "Invoice prefix" }).fill("ESA-");
    await expect(page.getByText("Preview: ESA-1001")).toBeVisible();
    await bar.getByRole("button", { name: "Save" }).click();
    await expect(bar).toBeHidden();
    await expect(toast(page, /saved/i)).toBeVisible();
    await expect(phone).toHaveValue("+971 4 555 0101");
  });
});
