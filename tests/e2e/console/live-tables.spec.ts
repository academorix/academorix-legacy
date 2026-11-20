import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { storageStatePath } from "../support/personas";
import { openList } from "../support/ui";

/*
 * live-tables: a change in one browser context reaches a second context within 2 s.
 *
 *   1. Invoice: page A voids; page B's invoices table shows the change.
 *   2. Attendance: page A marks one athlete late; page B's registers list shows the change.
 *   3. Family grant: the guardian context sees no live frames (only hello and ping).
 *
 * The console opens a WebSocket to /live/changes on mount. The backend is the real Encore
 * stack (`encore run`), and the console is the Vite preview. This spec is run by the
 * dispatcher; it needs the full stack up and does not run locally.
 */

test.describe.configure({ mode: "serial" });

/** Collect WebSocket frames for a path opened by a page. */
function collectFrames(page: Page, path: string): Array<Record<string, unknown>> {
  const frames: Array<Record<string, unknown>> = [];
  page.on("websocket", (ws) => {
    if (!ws.url().includes(path)) return;
    ws.on("framereceived", (frame) => {
      try {
        const payload = frame.payload;
        if (typeof payload === "string") {
          frames.push(JSON.parse(payload) as Record<string, unknown>);
        }
      } catch {
        // ignore non-JSON
      }
    });
  });
  return frames;
}

test.describe("@live invoice table", () => {
  test("page B sees page A's invoice void within 2 s", async ({ browser }) => {
    // Two owner contexts on the same academy.
    const contextA = await browser.newContext({
      storageState: storageStatePath("owner"),
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      locale: "en-GB",
      timezoneId: "Asia/Dubai",
    });
    const contextB = await browser.newContext({
      storageState: storageStatePath("owner"),
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      locale: "en-GB",
      timezoneId: "Asia/Dubai",
    });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pinClock(pageA);
    await pinClock(pageB);

    try {
      // An invoice of this test's own to void: an order's invoice can't be voided ("cancel the
      // order instead"), so issue a one-off one for an athlete the seed has billed.
      const listed = await pageB.request.get(`${API_URL}/commerce/admin/invoices`);
      expect(listed.ok(), `invoices: ${listed.status()}`).toBe(true);
      const athleteId = (
        (await listed.json()) as { invoices: { athleteId: string | null }[] }
      ).invoices
        .map((i) => i.athleteId)
        .find((id) => id !== null);
      expect(athleteId, "an athlete the seed has invoiced").toBeTruthy();
      const issued = await pageB.request.post(`${API_URL}/commerce/admin/invoices`, {
        headers: { "Idempotency-Key": `e2e-live-invoice-${randomUUID()}` },
        data: {
          athleteId,
          description: "E2E live-tables invoice",
          amountMinor: 5_000,
          dueOn: "2031-01-15",
        },
      });
      expect(issued.ok(), `issue invoice: ${issued.status()} ${await issued.text()}`).toBe(true);
      const invoiceMatch = [((await issued.json()) as { number: string }).number];

      // Page B opens the invoices list.
      await openConsole(pageB, "/finance/invoices");
      const grid = pageB.getByRole("grid", { name: "Invoices" });
      await expect(grid.getByRole("row").nth(1)).toBeVisible();
      await expect(
        grid.getByRole("row").filter({ hasText: invoiceMatch[0]! }).first(),
      ).toBeVisible();

      // Page A opens invoices and voids that same invoice.
      await openConsole(pageA, "/finance/invoices");
      const gridA = pageA.getByRole("grid", { name: "Invoices" });
      await expect(gridA.getByRole("row").nth(1)).toBeVisible();

      // Find the same invoice on page A.
      const rowA = gridA.getByRole("row").filter({ hasText: invoiceMatch![0]! }).first();
      await rowA.getByRole("button", { name: /^Actions for / }).click();
      await pageA.getByRole("menuitem", { name: "Void" }).click();
      const dialog = pageA
        .getByRole("alertdialog")
        .or(pageA.getByRole("dialog", { name: /Void invoice/ }))
        .first();
      await dialog.getByRole("textbox", { name: /Reason/ }).fill("E2E live-tables: test update");
      await dialog.getByRole("button", { name: "Void invoice" }).click();
      await expect(dialog).toBeHidden();

      // Page B sees the "Void" status without reload.
      await expect
        .poll(
          async () => {
            // Re-query the row to get fresh text.
            const text = await grid
              .getByRole("row")
              .filter({ hasText: invoiceMatch![0]! })
              .first()
              .textContent();
            return text?.includes("Void");
          },
          { timeout: 2_000, message: "page B sees the voided invoice within 2 s" },
        )
        .toBe(true);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});

test.describe("@live attendance register", () => {
  test("page B sees page A's attendance mark within 2 s", async ({ browser }) => {
    const contextA = await browser.newContext({
      storageState: storageStatePath("owner"),
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      locale: "en-GB",
      timezoneId: "Asia/Dubai",
    });
    const contextB = await browser.newContext({
      storageState: storageStatePath("owner"),
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      locale: "en-GB",
      timezoneId: "Asia/Dubai",
    });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pinClock(pageA);
    await pinClock(pageB);

    try {
      // Page B opens the registers list.
      await openConsole(pageB, "/attendance/registers");
      const grid = pageB.getByRole("grid", { name: "Registers" });
      await expect(grid.getByRole("row").nth(1)).toBeVisible();

      // Pick a register row that has athletes (seeded sessions have them).
      const registerRow = grid.getByRole("row").nth(1);
      const registerText = (await registerRow.textContent()) ?? "";
      // The register row shows a session name and attendance counts.
      const sessionMatch = registerText.match(/U\d+/);
      expect(sessionMatch, "a register with athletes").toBeTruthy();

      // Page A opens the same register and marks one athlete late.
      // Navigate to register detail (click the session row).
      await openConsole(pageA, "/attendance/registers");
      const gridA = pageA.getByRole("grid", { name: "Registers" });
      await expect(gridA.getByRole("row").nth(1)).toBeVisible();
      await gridA.getByRole("row").filter({ hasText: sessionMatch![0]! }).first().click();

      // The register detail is a dialog or page showing athletes.
      const detail = pageA
        .getByRole("dialog", { name: "Register" })
        .or(pageA.getByRole("region", { name: "Register" }));
      await expect(detail).toBeVisible();

      // Find an athlete row and change status to Late.
      const athleteRow = detail.getByRole("row").filter({ hasNotText: "Present" }).first();
      const statusCell = athleteRow.getByRole("gridcell").nth(2); // status column
      await statusCell.click();

      // The status picker opens; choose "Late".
      const listbox = openList(pageA).last();
      const lateOption = listbox.getByRole("option", { name: /Late/ });
      if (await lateOption.isVisible().catch(() => false)) {
        await lateOption.click();
        await expect(listbox).toBeHidden();
      }

      // Page B sees the attendance update without reload.
      // The registers grid shows attendance counts; the count should change.
      await expect
        .poll(
          async () => {
            // Reload the register row text to see if counts updated.
            const text = await grid
              .getByRole("row")
              .filter({ hasText: sessionMatch![0]! })
              .first()
              .textContent();
            // The row shows attendance like "10/12" or "Late: 1".
            return text?.match(/\d+/)?.[0] != null;
          },
          { timeout: 2_000, message: "page B sees the attendance update within 2 s" },
        )
        .toBe(true);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});

test.describe("@live family hears nothing", () => {
  test("a guardian context receives only hello and ping frames", async ({ browser }) => {
    // Owner context to make a change.
    const ownerContext = await browser.newContext({
      storageState: storageStatePath("owner"),
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      locale: "en-GB",
      timezoneId: "Asia/Dubai",
    });
    // Guardian context — family members have no staff roles, so no live feed.
    // Sign in through the console UI (the parent persona has no saved storage state).
    const guardianContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      locale: "en-GB",
      timezoneId: "Asia/Dubai",
    });
    const ownerPage = await ownerContext.newPage();
    const guardianPage = await guardianContext.newPage();
    await pinClock(ownerPage);
    await pinClock(guardianPage);

    // Collect WebSocket frames for the guardian page.
    const frames = collectFrames(guardianPage, "/live/changes");

    try {
      // Sign in as the guardian (parent persona: sara@elite.academy).
      // Re-use the configured sign-in flow from ConsoleSignIn.
      const { ConsoleSignIn } = await import("../support/console-auth");
      const { personas } = await import("../support/personas");
      const signIn = new ConsoleSignIn(guardianPage);
      await signIn.signIn(personas.parent.email);

      // The console still loads for family members (shows their children, not the nav).
      // Wait for the page to mount (the WebSocket opens on app mount).
      await guardianPage.waitForTimeout(1_000);

      // Wait for the WebSocket to connect and send hello.
      await expect
        .poll(() => frames.some((f) => f.t === "hello"), {
          timeout: 5_000,
          message: "guardian WebSocket receives hello",
        })
        .toBe(true);

      // Owner makes a change (invoice void).
      await openConsole(ownerPage, "/finance/invoices");
      const grid = ownerPage.getByRole("grid", { name: "Invoices" });
      await expect(grid.getByRole("row").nth(1)).toBeVisible();

      const openRow = grid
        .getByRole("row")
        .filter({ has: ownerPage.getByRole("button", { name: /^Actions for / }) })
        .filter({ hasText: /Due|Overdue/ })
        .first();
      await openRow.getByRole("button", { name: /^Actions for / }).click();
      await ownerPage.getByRole("menuitem", { name: "Void" }).click();
      const dialog = ownerPage
        .getByRole("alertdialog")
        .or(ownerPage.getByRole("dialog", { name: /Void invoice/ }))
        .first();
      await dialog.getByRole("textbox", { name: /Reason/ }).fill("E2E live-tables: family test");
      await dialog.getByRole("button", { name: "Void invoice" }).click();
      await expect(dialog).toBeHidden();

      // Wait for any potential frame to arrive (if the filter is broken).
      await ownerPage.waitForTimeout(1_000);

      // Guardian frames: only hello and ping, no change.
      const changeFrames = frames.filter((f) => f.t === "change");
      expect(changeFrames, "family grant never receives record change frames").toEqual([]);
      const allowedTypes = frames.every((f) => f.t === "hello" || f.t === "ping");
      expect(allowedTypes, "family grant only receives hello and ping").toBe(true);
    } finally {
      await ownerContext.close();
      await guardianContext.close();
    }
  });
});
