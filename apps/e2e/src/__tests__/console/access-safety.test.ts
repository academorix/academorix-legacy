import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { pinClock } from "../support/clock";
import { athleteId, expect, openConsole, test } from "../support/console-test";
import { choose, commitFlow, toast } from "../support/ui";

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

/**
 * Raise a safeguarding concern as the signed-in persona (`POST /safety/concerns`). The bare
 * `/dev/seed` the gate loads creates no case (the full demo run's coverage step does), so a test
 * that needs one in the DSL queue raises it itself.
 */
async function raiseConcern(page: Page, athlete: string) {
  const r = await page.request.post(`${API_URL}/safety/concerns`, {
    headers: { "Idempotency-Key": `e2e-concern-${randomUUID()}` },
    data: {
      athleteId: await athleteId(page, athlete),
      category: "welfare",
      severity: "medium",
      summary: "Arrived without kit or lunch three sessions running (e2e)",
    },
  });
  if (!r.ok()) throw new Error(`raise concern: ${r.status()} ${await r.text()}`);
}

/**
 * A member's row in Users & access → Members (a table since rows 20.25 / 20.33): search for the
 * name so the row is on the first page, whatever the page size.
 */
async function memberRow(page: Page, name: string) {
  await page
    .getByRole("tabpanel", { name: "Members" })
    .getByRole("searchbox", { name: "Search" })
    .fill(name);
  const row = page
    .getByRole("grid", { name: /^Members/ })
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${name}`) }) });
  await expect(row).toHaveCount(1);
  return row;
}

/** A row action of Users & access → Members ("Actions for <name>" → menu item). */
async function memberAction(page: Page, name: string, action: "Add grant" | "Explain access") {
  const row = await memberRow(page, name);
  await row.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
  return row;
}

/**
 * Add a grant through the Grant access drawer and return its id from the API's answer, so the
 * test can revoke it again: the personas are shared accounts, and a role left on a member would
 * change what every later front-desk test may open.
 */
async function addGrant(page: Page, role: RegExp, note?: string): Promise<string> {
  const dialog = page.getByRole("dialog", { name: "Grant access" });
  await choose(page, dialog.getByRole("button", { name: /Role\*/ }), role);
  if (note) await dialog.getByRole("textbox", { name: "Note" }).fill(note);
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/iam/grants",
  );
  await dialog.getByRole("button", { name: "Add grant" }).click();
  const res = await created;
  expect(res.ok(), `POST /iam/grants answered ${res.status()}`).toBe(true);
  await expect(dialog).toBeHidden();
  return ((await res.json()) as { id: string }).id;
}

async function revokeGrant(page: Page, id: string) {
  const r = await page.request.put(`${API_URL}/iam/grants/${id}/revoke`, {
    headers: { "Idempotency-Key": `e2e-revoke-${randomUUID()}` },
  });
  if (!r.ok()) throw new Error(`revoke grant ${id}: ${r.status()} ${await r.text()}`);
}

test.describe("safeguarding — the DSL rota only", () => {
  test("owner (DSL) sees the case queue and opens a case", async ({ page }) => {
    await raiseConcern(page, "Adam Al Mansoori");
    await openConsole(page, "/health/safeguarding");
    await expect(page.getByRole("heading", { name: "Safeguarding", level: 1 })).toBeVisible();
    await expect(page.getByText(/Designated Safeguarding Lead rota:/)).toBeVisible();
    // On the rota line itself; the account button in the shell also names Reem.
    await expect(page.getByText(/Designated Safeguarding Lead rota:/)).toContainText("Reem Aziz");
    await expect(page.getByRole("radio", { name: /^Queue/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const grid = page.getByRole("grid", { name: /Open cases/ });
    const firstCase = grid.getByRole("rowheader").first();
    await expect(firstCase).toContainText(/SG-\d{4}-\d{3}/);
    await firstCase.click();
    await expect(page).toHaveURL(/\/health\/safeguarding\/[^/]+$/);
    await expect(page.getByRole("dialog").last()).toContainText(/SG-\d{4}-\d{3}/);
  });

  test.describe("as front desk", () => {
    test.use({ persona: "frontDesk" });

    test("front desk gets the restricted state and no case data", async ({ page }) => {
      await openConsole(page, "/health/safeguarding");
      // ACA-3192: the page opens to everyone who may raise a concern, as the one restricted
      // state (safety/restricted-state.tsx): who can open the case log, and Raise a concern.
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Safeguarding");
      const restricted = page.getByTestId("safeguarding-restricted");
      await expect(restricted).toContainText("Restricted");
      await expect(restricted).toContainText(
        "Only the Designated Safeguarding Lead and the people they add can open the case log.",
      );
      await expect(restricted.getByRole("button", { name: "Raise a concern" })).toBeVisible();
      await expect(page.getByRole("grid", { name: /Open cases/ })).toHaveCount(0);
      await expect(page.getByText(/SG-\d{4}-\d{3}/)).toHaveCount(0);
      // The page is a mirror: the server refuses the case list to a front-desk grant too.
      const cases = await page.request.get(`${API_URL}/safety/safeguarding/cases`);
      expect(cases.ok(), `front desk read the case list (${cases.status()})`).toBe(false);
      expect(await cases.text()).not.toMatch(/SG-\d{4}-\d{3}/);
    });

    test("front desk checks an athlete in at reception", async ({ page }) => {
      await openConsole(page, "/front-desk");
      await expect(page.getByRole("heading", { name: "Reception", level: 1 })).toBeVisible();
      // The seeded session's title is "U10 Boys — passing and movement", so match the prefix.
      // Two U10 sessions can share the title on today's board ("In session" and "Later today"),
      // each listing the same squad; take one card's list, or every name reads twice and none is
      // unique (ACA-2111, same cause as ACA-2116).
      const arrivals = page.getByRole("list", { name: /^Arrivals for U10 Boys/ }).first();
      // A check-in can't be undone and lasts the day, so take the first child still expected
      // (Adam on a fresh database) rather than one an earlier run checked in. The row is then held
      // by the child's name, so it stays this row once checked in (a locator that filtered on the
      // "Check in" button would move on to the next waiting child). The generated squad repeats
      // a few names, so only a name the list shows once will do.
      // Today's sessions load after the page (a status "Loading today's sessions" until then).
      await expect(page.getByRole("status", { name: "Loading today's sessions" })).toHaveCount(0, {
        timeout: 30_000,
      });
      await expect(
        arrivals.getByRole("listitem").filter({ hasText: "Expected" }).first(),
      ).toBeVisible();
      const rows = (await arrivals.getByRole("listitem").allInnerTexts()).map((t) => ({
        // The row reads "<name>[Medical alert] Expected …" (the badges follow the name inline).
        name: t.replace(/\s*(Medical alert)?\s*(Expected|Arrived|Checked in)[\s\S]*$/, "").trim(),
        expected: /\bExpected\b/.test(t),
      }));
      const name = rows.find(
        (r) => r.expected && rows.filter((o) => o.name === r.name).length === 1,
      )?.name;
      expect(name, "a child still expected at reception").toBeTruthy();
      const child = arrivals.getByRole("listitem").filter({ hasText: name! });
      await expect(child).toContainText("Expected");
      // The strip is a KpiStrip (role group); its second figure is "On site".
      const onSite = page
        .getByRole("group", { name: "Today at a glance" })
        .getByRole("definition")
        .nth(1);
      const before = Number(await onSite.textContent());
      await child.getByRole("button", { name: "Check in" }).click();
      await expect(child).toContainText("Checked in");
      await expect(child.getByRole("button", { name: "Pickup" })).toBeVisible();
      // Other workers may check children in at the same time: at least this one more.
      await expect.poll(async () => Number(await onSite.textContent())).toBeGreaterThan(before);
    });
  });
});

/*
 * Users & access names a member from the academy's staff records (a staff invite's acceptance
 * makes one, `tenancy.joinStaff`); the bare seed gives one to the coaches only, so the front desk,
 * admin and finance accounts read "Staff member" there and can't be searched by name (seed gap,
 * see the gate report). These tests use Lina Park: a head coach who is no console persona, so a
 * grant given to her for a moment changes no other test's session.
 */
test.describe("users & access (owner)", () => {
  test("explain access answers yes/no with the grant that decides it", async ({ page }) => {
    await openConsole(page, "/settings/users");
    await memberAction(page, "Lina Park", "Explain access");
    const explain = page.getByRole("dialog", { name: "Explain access" });
    await expect(
      explain.getByRole("heading", { name: "Explain Lina Park's access" }),
    ).toBeVisible();
    // A permission her role has without a condition (no record to name).
    await choose(page, explain.getByRole("button", { name: /Can they…$/ }), /Use Coach Studio$/);
    // At the academy: no — her one grant sits on her squad and doesn't reach the academy.
    await expect(explain.getByText("No", { exact: true })).toBeVisible();
    await expect(
      explain.getByText(
        "Denied: Head coach on Advanced Swim Squad doesn't reach Elite Sports Academy.",
      ),
    ).toBeVisible();
    // On her squad: yes, and the grant that decides it.
    await choose(page, explain.getByRole("button", { name: /At$/ }), /Advanced Swim Squad/);
    await expect(explain.getByText("Yes", { exact: true })).toBeVisible();
    await expect(explain.getByText(/^Allowed: Head coach on Advanced Swim Squad/)).toBeVisible();
    await expect(
      explain.getByRole("listitem").filter({ hasText: /^Use Coach Studio/ }),
    ).toBeVisible();
    // A coach's grant does not reach safeguarding cases.
    await expect(
      explain.getByRole("listitem").filter({ hasText: /^Read safeguarding cases/ }),
    ).toHaveCount(0);
  });

  test("grant a role and see it on the person", async ({ page }) => {
    await openConsole(page, "/settings/users");
    const lina = await memberAction(page, "Lina Park", "Add grant");
    const dialog = page.getByRole("dialog", { name: "Grant access" });
    await expect(dialog.getByRole("heading", { name: "Give Lina Park access" })).toBeVisible();
    const grant = await addGrant(page, /^Finance/, "Covers invoicing while Farah is on leave");
    try {
      // The member drawer (a press on the row) lists the person's grants…
      await lina.getByRole("rowheader").click();
      const member = page.getByRole("dialog").filter({ hasText: "Role assignments" });
      await expect(
        member
          .getByRole("region", { name: "Role assignments" })
          .getByRole("button", { name: "Edit grant: Finance @ Elite Sports Academy" }),
      ).toBeVisible();

      // …and the explanation now lists it, with its verdict for the chosen permission.
      await member.getByRole("button", { name: "Explain access" }).click();
      await expect(
        page
          .getByRole("dialog", { name: "Explain access" })
          .getByRole("listitem")
          .filter({ hasText: /^Doesn't include it: Finance/ }),
      ).toBeVisible();
    } finally {
      await revokeGrant(page, grant);
    }
  });
});

test.describe("audit log (owner)", () => {
  test("shows the events this session produced", async ({ page, go }) => {
    // A phone number of this run only, so the row found below is the one this test wrote.
    const phone = `+971 4 555 ${String(Date.now() % 10_000).padStart(4, "0")}`;
    await openConsole(page, "/settings/general");
    // The organisation's contact is required since #52 (0dd925afd); the bare seed leaves the
    // email empty, so a save needs one.
    const email = page.getByRole("textbox", { name: /^Email/ });
    if (!(await email.inputValue())) await email.fill("office@elite.academy");
    await page.getByRole("textbox", { name: /^Phone/ }).fill(phone);
    await page
      .getByRole("region", { name: "Unsaved changes" })
      .getByRole("button", { name: "Save" })
      .click();
    await expect(toast(page, /saved/i)).toBeVisible();

    await go("/commerce/wallets/adjust");
    const flow = page.getByRole("dialog", { name: "Adjust wallet" });
    await choose(page, flow.getByRole("button", { name: /Payer\*/ }), /^Khalid Al Mansoori/);
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByRole("textbox", { name: /Amount/ }).fill("15");
    await flow.getByRole("textbox", { name: /Reason/ }).fill("Audit trail check credit");
    await flow.getByRole("button", { name: "Continue" }).click();
    await commitFlow(flow);
    await expect(flow).toBeHidden();

    await go("/settings/audit");
    const log = page.getByRole("grid", { name: /Audit log/ });
    const mine = log.getByRole("row").filter({ hasText: "Reem Aziz" });
    await expect(mine.filter({ hasText: "Wallet adjusted" }).first()).toBeVisible();
    // A settings save is one "Setting changed" event on the page's key; its details list the
    // values. Another test may save the same page in parallel, so look through the newest few.
    const saves = mine
      .filter({ hasText: "Setting changed" })
      .filter({ hasText: "Setting · pages.general" });
    await expect(saves.first()).toBeVisible();
    const event = page.getByRole("dialog", { name: "Audit event" });
    const added = event
      .getByRole("region", { name: /^Changes/ })
      .getByRole("listitem")
      .filter({ hasText: /Added\s*phone = / })
      .filter({ hasText: phone });
    let found = false;
    const n = Math.min(await saves.count(), 4);
    for (let i = 0; i < n && !found; i++) {
      await saves.nth(i).getByRole("rowheader").click();
      await expect(event.getByText("Reem Aziz · Owner")).toBeVisible();
      // The before / after view loads lazily inside the Changes region.
      await expect(event.getByRole("tablist", { name: "Change view" })).toBeVisible();
      found = (await added.count()) > 0;
      await event.getByRole("button", { name: "Close" }).click();
      await expect(event).toBeHidden();
    }
    expect(found, `an audit event records the phone ${phone}`).toBe(true);
  });

  test("a new access grant is audited", async ({ page, go }) => {
    await openConsole(page, "/settings/users");
    await memberAction(page, "Lina Park", "Add grant");
    const grant = await addGrant(page, /^Viewer/);
    try {
      await go("/settings/audit");
      const log = page.getByRole("grid", { name: /Audit log/ });
      await expect(
        log
          .getByRole("row")
          .filter({ hasText: "Reem Aziz" })
          .filter({ hasText: "Access given" })
          .first(),
      ).toBeVisible();
    } finally {
      await revokeGrant(page, grant);
    }
  });
});
