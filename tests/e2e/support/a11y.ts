import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, type Page, type TestInfo } from "@playwright/test";

/** Every WCAG 2.0 / 2.1 / 2.2 rule at level A and AA: what "WCAG 2.2 AA" means to axe. */
export const WCAG_22_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Impacts that fail a scan. Moderate / minor findings are attached to the test and listed in the report. */
export const BLOCKING_IMPACTS: ReadonlySet<string> = new Set(["critical", "serious"]);

export interface AxeSummary {
  page: string;
  violations: {
    id: string;
    impact: string | null;
    help: string;
    nodes: number;
    targets: string[];
  }[];
}

/**
 * Run axe (WCAG 2.0/2.1/2.2 A + AA) and attach the result to the test (json + an annotation).
 * Returns the summary; `expectNoBlockingViolations` is the assertion most specs want.
 */
export async function scanA11y(page: Page, testInfo: TestInfo, label: string): Promise<AxeSummary> {
  const result = await new AxeBuilder({ page }).withTags(WCAG_22_AA_TAGS).analyze();
  const summary: AxeSummary = {
    page: label,
    violations: result.violations.map((v) => ({
      id: v.id,
      impact: v.impact ?? null,
      help: v.help,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
    })),
  };
  await testInfo.attach(`axe-${label.replace(/[^a-z0-9]+/gi, "-")}.json`, {
    body: JSON.stringify(summary, null, 2),
    contentType: "application/json",
  });
  testInfo.annotations.push({
    type: "a11y",
    description: `${label}: ${summary.violations.length} rule(s) violated${
      summary.violations.length
        ? ` — ${summary.violations.map((v) => `${v.id} (${v.impact}, ${v.nodes})`).join(", ")}`
        : ""
    }`,
  });
  // One file per scan, so a run can be summarised without opening the HTML report.
  const dir = path.join(testInfo.project.outputDir, "a11y");
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, `${testInfo.project.name}-${label.replace(/[^a-z0-9]+/gi, "-")}.json`),
    JSON.stringify(summary, null, 2),
  );
  return summary;
}

/** The violations that fail a scan (critical + serious), as one readable line each. */
export function blockingViolations(summary: AxeSummary): string[] {
  return summary.violations
    .filter((v) => v.impact !== null && BLOCKING_IMPACTS.has(v.impact))
    .map((v) => `${v.id} (${v.impact}, ${v.nodes} node(s)): ${v.help} — ${v.targets.join(" | ")}`);
}

/**
 * Scan the page and fail on any critical or serious WCAG 2.2 AA violation. This is the gate the
 * console and landing suites run in CI (backlog 3.9): there is no report-only switch.
 */
export async function expectNoBlockingViolations(
  page: Page,
  testInfo: TestInfo,
  label: string,
): Promise<AxeSummary> {
  const summary = await scanA11y(page, testInfo, label);
  expect(blockingViolations(summary), `${label}: axe critical / serious violations`).toEqual([]);
  return summary;
}
