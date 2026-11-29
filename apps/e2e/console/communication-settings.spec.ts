import type { Page } from "@playwright/test";

import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { commitFlow, pickMany, picker, setChecked, toast } from "../support/ui";

interface AudienceWire {
  scopeIds: string[];
  teamIds: string[];
  personas: string[];
}

const audienceOf = (body: string | null): AudienceWire => {
  try {
    return JSON.parse(body ?? "") as AudienceWire;
  } catch {
    return { scopeIds: [], teamIds: [], personas: [] };
  }
};

/** The next audience preview the page asks for whose audience matches `which`. */
async function audiencePreview(
  page: Page,
  which: (audience: AudienceWire) => boolean,
): Promise<{ recipients: number; guardians: number }> {
  const response = await page.waitForResponse(
    (r) =>
      r.url().includes("/notifications/admin/audience/preview") &&
      r.request().method() === "POST" &&
      r.ok() &&
      which(audienceOf(r.request().postData())),
  );
  const body = (await response.json()) as {
    recipients: number;
    byPersona: Record<string, number>;
  };
  return { recipients: body.recipients, guardians: body.byPersona.guardian ?? 0 };
}

/** The headline count ("42 people", "1 person"). */
const peopleLine = (n: number) => new RegExp(`^${n} (people|person)$`);
/** The per-persona line under it ("42 guardians", "1 guardian"); guardians come first. */
const guardiansLine = (n: number) => new RegExp(`^${n} guardians?\\b`);

test.describe("communication & settings (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test("send an announcement to one team's guardians", async ({ page }) => {
    await openConsole(page, "/communication/announcements");
    // The live count is the page's own audience preview (useAudiencePreview →
    // POST /notifications/admin/audience/preview); the seed's numbers drift, so read them there.
    const wholeAcademy = audiencePreview(page, (a) => a.teamIds.length === 0);
    await page
      .getByRole("button", { name: /Send announcement|New announcement/ })
      .first()
      .click();
    const flow = page.getByRole("dialog", { name: "Send announcement" });

    // Audience — guardians of the whole academy, then narrowing to a team updates the live count.
    const all = await wholeAcademy;
    expect(all.guardians, "the academy has guardians to reach").toBeGreaterThan(0);
    await expect(flow.getByText(peopleLine(all.recipients))).toBeVisible();
    await expect(flow.getByText(guardiansLine(all.guardians))).toBeVisible();

    const oneTeam = audiencePreview(page, (a) => a.teamIds.length === 1);
    await pickMany(page, picker(flow, /Teams\*?$/), ["U10 Boys · Downtown Sports Park"]);
    const team = await oneTeam;
    expect(team.guardians, "the team has guardians").toBeGreaterThan(0);
    expect(team.guardians, "one team is fewer guardians than the academy").toBeLessThan(
      all.guardians,
    );
    await expect(flow.getByText(guardiansLine(team.guardians))).toBeVisible();
    await expect(flow.getByText(guardiansLine(all.guardians))).toBeHidden();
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

    // The send fans out to every recipient before it answers (1–22 s on a busy machine).
    await expect(flow).toBeHidden({ timeout: 45_000 });
    await expect(toast(page, /sent|scheduled|Announcement/i)).toBeVisible();
    await expect(
      page.getByRole("main").getByText("Pitch change on Wednesday").first(),
    ).toBeVisible();
  });

  test("settings: the unsaved-changes bar discards, then saves", async ({ page }) => {
    await openConsole(page, "/settings/general");
    const bar = page.getByRole("region", { name: "Unsaved changes" });
    const phone = page.getByRole("textbox", { name: /^Phone/ });
    const email = page.getByRole("textbox", { name: /^Email/ });
    await expect(phone).toBeEditable();
    // The organisation's contact (email AND phone) is required since #52 (0dd925afd); the bare
    // seed leaves both empty, so give the empty ones a value first (a save of its own). With
    // only the email filled, Save rightly refuses on the empty phone (item 46, train 13b).
    const emptyEmail = !(await email.inputValue());
    const emptyPhone = !(await phone.inputValue());
    if (emptyEmail) await email.fill("office@elite.academy");
    if (emptyPhone) await phone.fill("+971 4 000 0001");
    if (emptyEmail || emptyPhone) {
      await bar.getByRole("button", { name: "Save" }).click();
      await expect(bar).toBeHidden();
    }
    await expect(bar).toBeHidden();
    // Other tests save a phone here too: discarding returns to whatever was saved.
    const saved = await phone.inputValue();

    await phone.fill("+971 4 000 0000");
    await expect(bar).toBeVisible();
    // Discarding edits is a press-again button, not a dialog (ui.md, "Confirming").
    await bar.getByRole("button", { name: "Discard" }).click();
    await bar.getByRole("button", { name: "Press again to discard" }).click();
    await expect(bar).toBeHidden();
    await expect(phone).toHaveValue(saved);

    // A number of this run only, so the value read back after a reload is this save's.
    const next = `+971 4 555 ${String(Date.now() % 10_000).padStart(4, "0")}`;
    await phone.fill(next);
    await bar.getByRole("button", { name: "Save" }).click();
    await expect(bar).toBeHidden();
    await expect(toast(page, /saved/i)).toBeVisible();
    await expect(phone).toHaveValue(next);
    await page.reload();
    await expect(page.getByRole("textbox", { name: /^Phone/ })).toHaveValue(next);
  });
});
