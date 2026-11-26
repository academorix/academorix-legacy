import { randomUUID } from "node:crypto";

import { apiAs, asArray, asString, dig, expectOk } from "../support/live/api";
import { ELITE, app, staff } from "../support/live/personas";
import { expect, test } from "../support/live/test";
import { openConsole, pick, toastWith } from "../support/live/ui";
import { picker } from "../support/ui";

/*
 * J3 — the daily operations a console serves, each on the seeded Elite academy:
 *   trials board · attendance registers · a staff → parent message thread · front desk
 *   (arrival check-in, visitor log).
 * Writes use unique text per run so reruns never collide; reads assert the real backend's data.
 */

test.describe("trials board (owner)", () => {
  test.use({ persona: "owner" });

  test("the board shows the pipeline stages with real trialists", async ({ page }) => {
    await openConsole(page, "/teams/trials");
    await expect(page.getByRole("heading", { name: "Trials", level: 1 })).toBeVisible();
    const board = page
      .getByRole("group", { name: "Trial board" })
      .or(page.getByLabel("Trial board"));
    await expect(board.first()).toBeVisible();
    // Each stage is a column with a trialist count; at least one card is on the board.
    await expect(page.getByLabel(/^\d+ trialists$/).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Move / }).first(),
      "the dev seed carries at least one trial candidate",
    ).toBeVisible();
  });
});

test.describe("attendance registers (owner)", () => {
  test.use({ persona: "owner" });

  test("registers list real submitted registers and open one", async ({ page }) => {
    // The same two reads the console's Registers page makes (`attendanceRegisters`, default range
    // "Last 7 days"): the sessions the owner may see that have started, then the saved registers
    // for those session ids. `GET /attendance/registers` answers for the ids it is given only.
    const owner = await apiAs(staff.owner.email, ELITE);
    try {
      const now = new Date();
      const from = new Date(now.getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
      const to = now.toISOString().slice(0, 10);
      const events = expectOk(
        await owner.api.get("/events", {
          view: "coach",
          from: `${from}T00:00:00.000Z`,
          to: `${to}T23:59:59.999Z`,
        }),
        "GET /events (last 7 days)",
      );
      const ids = asArray(dig(events, "items"))
        .filter(
          (s) =>
            asString(dig(s, "event", "status")) !== "cancelled" &&
            (asString(dig(s, "event", "startsAt")) ?? "") <= now.toISOString(),
        )
        .map((s) => asString(dig(s, "event", "id")))
        .filter((id): id is string => !!id);
      expect(ids.length, "the seed has sessions in the last 7 days").toBeGreaterThan(0);
      let registers = 0;
      for (let i = 0; i < ids.length; i += 100) {
        const query = new URLSearchParams(ids.slice(i, i + 100).map((id) => ["eventIds", id]));
        const chunk = expectOk(
          await owner.api.get(`/attendance/registers?${query.toString()}`),
          "GET /attendance/registers",
        );
        registers += asArray(dig(chunk, "registers")).length;
      }
      expect(registers, "the seed has registers").toBeGreaterThan(0);
    } finally {
      await owner.dispose();
    }
    await openConsole(page, "/attendance/registers");
    await expect(page.getByRole("heading", { name: "Registers", level: 1 })).toBeVisible();
    const grid = page.getByRole("grid").first();
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await grid.getByRole("rowheader").first().click();
    await expect(page.getByRole("dialog").first()).toBeVisible();
  });
});

test.describe("messaging (owner → parent)", () => {
  test.use({ persona: "owner" });

  test("a new thread reaches the parent's inbox", async ({ page }) => {
    const subject = `E2E kit reminder ${randomUUID().slice(0, 8)}`;
    const body = "Please bring a water bottle on Saturday.";

    await openConsole(page, "/communication/messages");
    await expect(page.getByRole("heading", { name: "Messages", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "New message" }).click();
    const compose = page.getByRole("dialog", { name: "New message" });
    await compose.getByRole("textbox", { name: "To" }).fill(app.parent.firstName);
    await compose
      .getByRole("button", { name: new RegExp(app.parent.name) })
      .first()
      .click();
    await compose.getByRole("textbox", { name: /Subject/ }).fill(subject);
    await compose.getByRole("textbox", { name: /^Message/ }).fill(body);
    await compose.getByRole("button", { name: "Send" }).click();
    await expect(compose).toBeHidden();

    // The thread opens with the message in it…
    await expect(page.getByRole("list", { name: "Messages" }).getByText(body)).toBeVisible();

    // …and the parent (read as the parent, through the API — the console refuses her) has it.
    const sara = await apiAs(app.parent.email, ELITE);
    try {
      const inbox = expectOk(await sara.api.get("/messages"), "GET /messages as the parent");
      expect(JSON.stringify(inbox)).toContain(subject);
    } finally {
      await sara.dispose();
    }
  });
});

test.describe("front desk (Hessa)", () => {
  test.use({ persona: "frontDesk" });

  test("check an expected athlete in at reception", async ({ page }) => {
    await openConsole(page, "/front-desk");
    await expect(page.getByRole("heading", { name: "Reception", level: 1 })).toBeVisible();
    // One session card's list: the board can hold two sessions with the same title (one "In
    // session", one "Later today"), each with its own arrivals list and the same child in both, so
    // a list matched by name alone is two lists (ACA-2116). Take the first list with a waiting row.
    const list = page
      .getByRole("list", { name: /^Arrivals for / })
      .filter({ has: page.getByRole("button", { name: "Check in" }) })
      .first();
    const waiting = list
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Check in" }) })
      .first();
    await expect(waiting, "an expected arrival on today's board").toBeVisible();
    // Hold on to THIS child. A locator that filters on "has a Check in button" stops matching the
    // row the moment it is checked in and silently moves to the next waiting child, whose row
    // still reads "Arrived · Check in" (the staff "Check in" works: the row's own text changes).
    const name = ((await waiting.locator("span.font-medium").first().innerText()) ?? "")
      .split("\n")[0]!
      .trim();
    expect(name).not.toBe("");
    const arrival = list.getByRole("listitem").filter({ hasText: name });
    await arrival.getByRole("button", { name: "Check in" }).click();
    await expect(arrival).toContainText("Checked in");
  });

  test("log a visitor, see them on site, sign them out", async ({ page }) => {
    const visitor = `E2E Visitor ${randomUUID().slice(0, 6)}`;
    await openConsole(page, "/front-desk/visitors/new");
    const flow = page.getByRole("dialog", { name: "Log a visitor" });
    await flow.getByRole("textbox", { name: /^Name/ }).fill(visitor);
    // The picker, not the field's "About Purpose" help button.
    await pick(page, picker(flow, /Purpose\*?$/), "Delivery");
    await flow.getByRole("textbox", { name: /Here to see/ }).fill("Hessa Al Suwaidi");
    await flow.getByRole("textbox", { name: /Going to/ }).fill("Reception");
    await flow.getByRole("button", { name: "Sign in" }).click();
    await expect(toastWith(page, /signed in/)).toBeVisible();

    await expect(page).toHaveURL(/\/front-desk\/visitors$/);
    const row = page.getByRole("row").filter({ hasText: visitor });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(toastWith(page, /signed out/i)).toBeVisible();
  });
});
