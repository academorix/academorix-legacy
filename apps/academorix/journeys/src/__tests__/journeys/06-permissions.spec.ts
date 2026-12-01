import { apiAs, asArray, asString, dig, expectOk, LiveApi } from "../support/live/api";
import { devConsoleSignIn } from "../support/dev-session";
import { devSessionAllowed } from "../support/dev-session-guard";
import { API_URL, demoPassword } from "../support/live/env";
import { ACE, AL_MANSOORI_CHILDREN, ELITE, app, staff } from "../support/live/personas";
import { LiveSignIn } from "../support/live/sign-in";
import { expect, test } from "../support/live/test";
import { declineConsent, openConsole } from "../support/live/ui";

/*
 * J6 — who may see what, proven twice: on screen (what the UI offers) and at the API (what the
 * server answers when asked directly — the UI is presentation only, AGENTS.md rule 5).
 *   coach (Daniel)  cannot open Finance
 *   parent (Sara)   sees only her own children, only her own invoices; the console refuses her
 *   academy B       (Ace Tennis Club, same owner) sees nothing of academy A (Elite)
 */

// API checks need no browser session (they mint dev sessions); UI blocks opt in to a persona.
test.use({ persona: null });

test.describe("coach cannot open Finance", () => {
  test.use({ persona: "coach" });

  test("the console shows the no-access note and the nav omits Finance", async ({ page }) => {
    await openConsole(page, "/finance/invoices");
    await expect(page.getByTestId("no-access")).toBeVisible();
    await expect(page.getByRole("grid", { name: "Invoices" })).toHaveCount(0);
    const nav = page.getByRole("complementary", { name: "Console navigation" });
    await expect(nav.getByText("Finance", { exact: true })).toHaveCount(0);
  });
});

test.describe("coach cannot use Finance through the API either", () => {
  test("the API refuses the coach's finance reads and writes", async () => {
    const daniel = await apiAs(staff.coach.email, ELITE);
    try {
      const read = await daniel.api.get("/commerce/admin/invoices");
      expect(read.status).toBe(403);
      expect(read.code).toBe("permission_denied");
      const write = await daniel.api.post("/commerce/admin/invoices", {
        athleteId: "ath_none",
        description: "Not allowed",
        amountMinor: 100,
        dueOn: "2099-01-01",
      });
      expect([400, 403]).toContain(write.status);
      expect(write.ok).toBe(false);
    } finally {
      await daniel.dispose();
    }
  });
});

test.describe("parent sees only their own child", () => {
  test("Sara's family view lists exactly her children", async () => {
    const sara = await apiAs(app.parent.email, ELITE);
    try {
      const family = expectOk(await sara.api.get("/people/family"), "GET /people/family");
      const names = asArray(dig(family, "children")).map(
        (c) =>
          `${asString(dig(c, "athlete", "firstName"))} ${asString(dig(c, "athlete", "lastName"))}`,
      );
      expect(names.sort()).toEqual([...AL_MANSOORI_CHILDREN].sort());
      expect(names).not.toContain("Yousef Haddad");
      expect(names).not.toContain(app.athlete.name);
    } finally {
      await sara.dispose();
    }
  });

  test("her invoices are only ones she pays; the staff lists are closed to her", async () => {
    const sara = await apiAs(app.parent.email, ELITE);
    const owner = await apiAs(staff.owner.email, ELITE);
    try {
      const mine = expectOk(await sara.api.get("/commerce/invoices"), "GET /commerce/invoices");
      const payers = new Set(
        asArray(dig(mine, "invoices")).map((i) => asString(dig(i, "payerUserId"))),
      );
      expect(payers.size, "every invoice has the same payer: Sara").toBeLessThanOrEqual(1);

      const everyone = expectOk(
        await owner.api.get("/commerce/admin/invoices"),
        "owner: GET /commerce/admin/invoices",
      );
      expect(asArray(dig(everyone, "invoices")).length).toBeGreaterThan(
        asArray(dig(mine, "invoices")).length,
      );

      expect((await sara.api.get("/commerce/admin/invoices")).status).toBe(403);
      const roster = await sara.api.get("/people/athletes");
      expect(roster.ok ? asArray(dig(roster.body, "items")).length : 0).toBeLessThanOrEqual(
        AL_MANSOORI_CHILDREN.length,
      );
    } finally {
      await sara.dispose();
      await owner.dispose();
    }
  });

  test("the console tells her to use the mobile app", async ({ page }) => {
    await page.goto("/sign-in");
    await declineConsent(page);
    await page.getByLabel("Work email").fill(app.parent.email);
    await page.getByRole("button", { name: "Continue" }).click();
    // The lookup never discloses an account or its academies (no enumeration,
    // services/platform/identity/accounts/src/modules/identity/actions/api.action.ts `lookup`): every address goes on to the password.
    const passwordField = page.getByLabel("Password", { exact: true });
    await expect(passwordField).toBeVisible();
    await expect(page.getByRole("list", { name: "Your academies" })).toHaveCount(0);
    // Only a proven account learns it is app-only: the sign-in answers `no_console`.
    const password = demoPassword();
    test.skip(password === undefined, "ACADEMORIX_DEMO_PASSWORD is not set");
    await passwordField.fill(password ?? "");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText(/uses the mobile app/)).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toHaveCount(0);
  });
});

test.describe("academy B sees nothing of academy A", () => {
  test("API: the same owner, acting in Ace, has none of Elite's records", async () => {
    const inElite = await apiAs(staff.owner.email, ELITE);
    const inAce = await apiAs(staff.owner.email, ACE);
    try {
      expect(inElite.tenantId).not.toBe(inAce.tenantId);

      const elite = expectOk(
        await inElite.api.get("/people/athletes", { limit: 5 }),
        "Elite athletes",
      );
      const eliteTotal = Number(dig(elite, "total") ?? 0);
      expect(eliteTotal, "Elite is seeded").toBeGreaterThan(0);
      // A console row carries the athlete under `athlete` (AdminAthleteRowWire).
      const eliteAthleteId = asString(dig(elite, "items", 0, "athlete", "id"));
      expect(eliteAthleteId).toBeTruthy();

      const ace = expectOk(await inAce.api.get("/people/athletes"), "Ace athletes");
      expect(Number(dig(ace, "total") ?? 0)).toBe(0);
      const aceInvoices = expectOk(await inAce.api.get("/commerce/admin/invoices"), "Ace invoices");
      expect(asArray(dig(aceInvoices, "invoices"))).toHaveLength(0);

      // An Elite id asked for from Ace is a miss, never a permission hint (no existence leak).
      const probe = await inAce.api.get(`/people/athletes/${eliteAthleteId ?? ""}`);
      expect(probe.status).toBe(404);
      expect(probe.code).toBe("not_found");
    } finally {
      await inElite.dispose();
      await inAce.dispose();
    }
  });

  test.describe("UI", () => {
    test.use({ persona: null });

    test("signing in to Ace shows an empty roster, not Elite's", async ({ page }) => {
      const password = demoPassword();
      if (password === undefined) {
        test.skip(!devSessionAllowed(API_URL, password), "ACADEMORIX_DEMO_PASSWORD is not set");
        await devConsoleSignIn(page, { apiUrl: API_URL, email: staff.owner.email, academy: ELITE });
      } else await new LiveSignIn(page).signIn(staff.owner.email, password);
      // The academy comes from the session: switch it to Ace the way the app does.
      const api = LiveApi.over(page.context().request);
      const me = expectOk(await api.get("/identity/me"), "GET /identity/me");
      const ace = asArray(dig(me, "memberships")).find(
        (m) => asString(dig(m, "tenant", "name")) === ACE,
      );
      const aceId = asString(dig(ace, "tenant", "id"));
      expect(aceId, "the owner belongs to Ace").toBeTruthy();
      expectOk(
        await api.post("/identity/switch-tenant", { tenantId: aceId ?? "" }),
        "switch to Ace",
      );
      await openConsole(page, "/people/athletes");
      await expect(
        page.getByText(/Adam Al Mansoori|Layla Al Mansoori|Zain Rahman|Yousef Haddad/),
      ).toHaveCount(0);
    });
  });
});
