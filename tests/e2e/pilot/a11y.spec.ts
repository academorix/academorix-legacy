import { isLocalApi } from "../api/support/env";
import { scanA11y } from "../support/a11y";
import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import type { ConsolePersona } from "../support/personas";

/*
 * Pilot accessibility journeys: axe-core (WCAG 2.2 A + AA) on the screens the pilot academy uses
 * every day, in light and dark, English and Arabic (RTL).
 *
 *   coach schedule      Daniel (consoleCoach)   /schedule/calendar
 *   attendance          Daniel (consoleCoach)   /attendance/registers
 *   desk check-in       Hessa (frontDesk)       /front-desk
 *   messages            Daniel (consoleCoach)   /communication/messages
 *   family invoices     the owner               /finance/invoices
 *
 * "Family invoices": the console refuses family accounts (the family app is mobile only), so the
 * view of a family's invoices that exists on the web is the staff-side invoices list; that is the
 * screen scanned. The family's own screen is the mobile app's and is outside this harness.
 *
 * RUNS ON THE TESTBED ONLY, against a local seeded `encore run` and the console served (the same
 * setup as tests/e2e/console/*; no Playwright project points at ./pilot yet, see the hand-over).
 * It reads only: no message is sent, no register or check-in is made, so no email, text or push
 * can leave. Local services only: the file skips itself against a deployed API.
 *
 * Violations are REPORT-ONLY, like the other scans: each test attaches the axe JSON
 * (test-results/a11y/*.json) and adds an annotation per rule, and the findings go to the owning
 * lane in the hand-over. A11Y_STRICT=1 turns critical and serious ones into failures.
 */
const STRICT = process.env.A11Y_STRICT === "1";

interface PilotScreen {
  key: string;
  path: string;
  persona: ConsolePersona;
  /** The English page title (level 1); in Arabic the title is translated, so only the main region is awaited. */
  heading: string | RegExp;
}

const screens: PilotScreen[] = [
  {
    key: "coach-schedule",
    path: "/schedule/calendar",
    persona: "consoleCoach",
    heading: "Schedule",
  },
  {
    key: "attendance",
    path: "/attendance/registers",
    persona: "consoleCoach",
    heading: "Registers",
  },
  { key: "desk-check-in", path: "/front-desk", persona: "frontDesk", heading: "Reception" },
  {
    key: "messages",
    path: "/communication/messages",
    persona: "consoleCoach",
    heading: "Messages",
  },
  { key: "family-invoices", path: "/finance/invoices", persona: "owner", heading: "Invoices" },
];

const variants = [
  { mode: "light", locale: "en", dir: "ltr" },
  { mode: "dark", locale: "en", dir: "ltr" },
  { mode: "light", locale: "ar", dir: "rtl" },
  { mode: "dark", locale: "ar", dir: "rtl" },
] as const;

test.beforeAll(() => {
  test.skip(!isLocalApi, "pilot e2e runs against local services only, never a deployed host");
});

test.use({ viewport: { width: 1440, height: 900 } });

for (const s of screens) {
  for (const v of variants) {
    test.describe(`${s.key} — ${v.mode} / ${v.locale}`, () => {
      test.use({ persona: s.persona });

      test.beforeEach(async ({ page }) => {
        await pinClock(page);
        await page.emulateMedia({ colorScheme: v.mode });
        await page.addInitScript(
          ({ mode, locale }) => {
            try {
              window.localStorage.setItem("academorix.console.locale", locale);
              window.localStorage.setItem("academorix.console.theme", mode);
              window.localStorage.setItem(
                "academorix.appearance",
                JSON.stringify({ mode, preset: "academy", textSize: "md" }),
              );
            } catch {
              /* storage blocked: the dir / class assertions below fail loudly */
            }
          },
          { mode: v.mode, locale: v.locale },
        );
      });

      test("axe", async ({ page }, testInfo) => {
        await openConsole(page, s.path);
        await expect(page.locator("html")).toHaveAttribute("dir", v.dir);
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${v.mode}\\b`));
        if (v.locale === "en") {
          await expect(
            page.getByRole("heading", { name: s.heading, level: 1 }).first(),
          ).toBeVisible();
        } else {
          await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        }
        await page.waitForLoadState("networkidle");

        const label = `pilot-${s.key}-${v.mode}-${v.locale}`;
        const { violations } = await scanA11y(page, testInfo, label);
        for (const x of violations) {
          testInfo.annotations.push({
            type: "a11y",
            description: `${x.impact ?? "unrated"} ${x.id} (${x.nodes} nodes): ${x.targets.slice(0, 3).join(" | ")}`,
          });
        }
        if (STRICT) {
          const blocking = violations.filter(
            (x) => x.impact === "critical" || x.impact === "serious",
          );
          expect(blocking, `${label}: ${blocking.map((x) => x.id).join(", ")}`).toEqual([]);
        }
      });
    });
  }
}
