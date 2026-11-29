import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Page, TestInfo } from "@playwright/test";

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
 * Run axe (WCAG 2.0/2.1/2.2 A + AA) and attach the result to the test. Reports only — the
 * suite does not fail on violations yet (2B-10); a console table goes to the report.
 */
export async function scanA11y(page: Page, testInfo: TestInfo, label: string): Promise<AxeSummary> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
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
