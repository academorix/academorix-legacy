import { mkdirSync, writeFileSync } from "node:fs";

import { pinClock } from "../support/clock";
import { expect, test as consoleTest } from "../support/console-test";
import {
  DEFAULT_FRAME_OPTIONS,
  DEFAULT_ROW_OPTIONS,
  findingLine,
  measureControlRows,
  measureFrame,
  scrollEverything,
  type ControlRowsReport,
  type FrameFinding,
  type FrameSnapshot,
  type RowFinding,
} from "../support/measure";

/*
 * UI measurements for apps/academorix/help/src/internal/standards/ui.md L16 (controls in one row share one height) and L17 (one frame
 * for a page: top bar, sticky sub-navigation, content and footer share the same left and right edges).
 *
 * Opt-in: skipped unless UI_MEASURE=1, so the console shards never pay for it. It REPORTS FIRST: every
 * finding is printed as one table line (and attached / written as JSON) and the test passes. It fails
 * only when UI_MEASURE_ENFORCE=1.
 *
 *   UI_MEASURE=1 E2E_ONLY=console pnpm --filter @academorix/journeys exec playwright test \
 *     --project=console ui-measure
 *
 * Like every console spec it needs the backend with the demo world (the personas sign in through
 * auth.setup.ts). CI runs it by hand through .github/workflows/ui-measure.yml.
 * What a row and a frame are, and what is filtered out, is documented in src/__tests__/support/measure.ts.
 *
 * Output per route (the owner persona):
 *   attachment "ui-measure" (application/json) on the test, and
 *   apps/academorix/journeys/.cache/ui-measure/<route>.json and .txt (the workflow uploads that folder), with
 *   { route, heading, viewports: [{ viewport, rows, frame: { top, scrolled }, lines }] }.
 */

/**
 * The console fixtures, except the page-error guard: a measurement reports what it finds and must not
 * fail on an unrelated uncaught error (the other specs assert those). Playwright lets a plain-function
 * override inherit `auto: true`, so this one still runs; it records nothing and asserts nothing.
 */
const test = consoleTest.extend<{ pageErrors: string[] }>({
  pageErrors: async ({ page }, provide) => {
    void page;
    await provide([]);
  },
});

const MEASURE = process.env.UI_MEASURE === "1";
const ENFORCE = process.env.UI_MEASURE_ENFORCE === "1";
const OUT_DIR = ".cache/ui-measure";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
] as const;

/** Main console routes, all taken from the routes the existing specs already open (page-audit, a11y). */
const ROUTES: readonly string[] = [
  "/",
  "/people/athletes",
  "/people/guardians",
  "/people/staff",
  "/teams",
  "/enrollment/registrations",
  "/schedule/calendar",
  "/schedule/training",
  "/attendance/registers",
  "/development/performance",
  "/health/incidents",
  "/competition/fixtures",
  "/finance/invoices",
  "/commerce/orders",
  "/communication/announcements",
  "/reports",
  "/settings/general",
  "/settings/users",
];

const slug = (route: string) =>
  route === "/" ? "overview" : route.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-");

interface ViewportReport {
  viewport: string;
  rows: ControlRowsReport;
  frame: { top: FrameSnapshot; scrolled: FrameSnapshot; scrollersMoved: number };
  lines: string[];
}

test.describe("ui measurements (L16 control rows, L17 page frame)", () => {
  test.skip(
    !MEASURE,
    "set UI_MEASURE=1 to measure (reports first; UI_MEASURE_ENFORCE=1 fails on findings)",
  );

  test.beforeEach(async ({ page }) => {
    // Two page loads per route, each with up to 10 s of polling: more than the default 60 s can hold.
    test.setTimeout(120_000);
    await pinClock(page);
    // Enter animations and transforms move getBoundingClientRect: measure the settled layout.
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const route of ROUTES) {
    test(`measure ${route}`, async ({ page }, testInfo) => {
      const viewports: ViewportReport[] = [];
      let heading: string | null = null;

      for (const size of VIEWPORTS) {
        const label = `${size.width}x${size.height}`;
        await page.setViewportSize(size);
        await page.goto(route);
        // The shell, then the page: a heading or the main landmark, and nothing still loading.
        await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
        await expect(page.locator("main, [role=main], h1").first()).toBeVisible();
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
        await expect
          .poll(() => page.locator('[aria-busy="true"]').count(), { timeout: 10_000 })
          .toBe(0)
          .catch(() => undefined);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        heading =
          (
            await page
              .getByRole("heading", { level: 1 })
              .first()
              .textContent()
              .catch(() => null)
          )?.trim() ?? heading;

        const rows = await page.evaluate(measureControlRows, DEFAULT_ROW_OPTIONS);
        const top = await page.evaluate(measureFrame, { ...DEFAULT_FRAME_OPTIONS, scrollBy: 0 });
        const scrollersMoved = await page.evaluate(scrollEverything, 400);
        // A scroll that finds nothing to move (a short page) leaves the frame as it was: the second
        // snapshot is still taken, so the report always has both states.
        const scrolled = await page.evaluate(measureFrame, {
          ...DEFAULT_FRAME_OPTIONS,
          scrollBy: 400,
        });
        await page.evaluate(scrollEverything, 0);

        const findings: (RowFinding | FrameFinding)[] = [
          ...rows.findings,
          ...top.findings,
          // The scrolled pass only adds what the top pass did not show.
          ...scrolled.findings.filter(
            (f) => !top.findings.some((t) => t.a === f.a && t.b === f.b && t.edge === f.edge),
          ),
        ];
        viewports.push({
          viewport: label,
          rows,
          frame: { top, scrolled, scrollersMoved },
          lines: findings.map((f) => findingLine(route, label, f)),
        });
      }

      const report = {
        route,
        heading,
        enforced: ENFORCE,
        standard: { L16: "controls in one row share one height", L17: "one frame for a page" },
        tolerancePx: {
          rows: DEFAULT_ROW_OPTIONS.tolerancePx,
          frame: DEFAULT_FRAME_OPTIONS.tolerancePx,
        },
        viewports,
      };
      const lines = viewports.flatMap((v) => v.lines);
      const json = JSON.stringify(report, null, 2);

      await testInfo.attach("ui-measure", { body: json, contentType: "application/json" });
      mkdirSync(OUT_DIR, { recursive: true });
      writeFileSync(`${OUT_DIR}/${slug(route)}.json`, json);
      writeFileSync(`${OUT_DIR}/${slug(route)}.txt`, lines.length ? `${lines.join("\n")}\n` : "");

      // One table line per finding; a route with none says so, so a quiet log is not mistaken for a skipped one.
      if (lines.length) for (const line of lines) console.log(line);
      else
        console.log(
          `ui-measure | ${route} | ${VIEWPORTS.map((s) => `${s.width}x${s.height}`).join(", ")} | no findings (${viewports
            .map((v) => `${v.rows.rowsExamined} rows`)
            .join(", ")})`,
        );
      if (lines.length)
        testInfo.annotations.push({ type: "ui-measure", description: `${lines.length} findings` });

      // Reports first: only an explicit UI_MEASURE_ENFORCE=1 turns findings into a failure.
      if (ENFORCE) expect(lines, `${route}: L16 / L17 findings`).toEqual([]);
    });
  }
});
