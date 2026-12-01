import type { FullResult, Reporter } from "@playwright/test/reporter";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sweepServices, sweepWrites, writeBaseline } from "./env";
import { inScope, mergeBaseline, parseBaseline } from "./error-code";
import { BASELINE_PATH, FINDINGS_DIR, REPORT_DIR, type Finding, type Severity } from "./findings";

/*
 * Merges the per-worker findings into report/findings.json and report/FINDINGS.md (grouped by
 * service, then severity) and prints a summary. Findings are de-duplicated on
 * check + endpoint + persona + summary so a retry does not double-count. With
 * API_SWEEP_BASELINE=write it also rewrites stable-code-baseline.json from the gaps seen.
 */
const ORDER: Severity[] = ["5xx", "isolation", "wrong-status", "schema-gap"];
const TITLE: Record<Severity, string> = {
  "5xx": "Server errors (5xx)",
  isolation: "Tenant isolation",
  "wrong-status": "Wrong status",
  "schema-gap": "Schema gaps",
};

function load(): Finding[] {
  let files: string[] = [];
  try {
    files = readdirSync(FINDINGS_DIR).filter((f) => f.endsWith(".jsonl"));
  } catch {
    return [];
  }
  const seen = new Map<string, Finding>();
  for (const f of files)
    for (const line of readFileSync(join(FINDINGS_DIR, f), "utf8").split("\n")) {
      if (!line.trim()) continue;
      const x = JSON.parse(line) as Finding;
      seen.set(`${x.check}|${x.method} ${x.path}|${x.persona}|${x.summary}`, x);
    }
  return [...seen.values()];
}

export function renderMarkdown(findings: Finding[]): string {
  const lines = ["# API e2e findings", ""];
  const count = (s: Severity) => findings.filter((f) => f.severity === s).length;
  lines.push(
    `Total ${findings.length}: ` +
      ORDER.map((s) => `${count(s)} ${TITLE[s].toLowerCase()}`).join(", "),
    "",
  );
  const services = [...new Set(findings.map((f) => f.service))].sort();
  for (const svc of services) {
    lines.push(`## ${svc}`, "");
    for (const sev of ORDER) {
      const here = findings.filter((f) => f.service === svc && f.severity === sev);
      if (!here.length) continue;
      lines.push(`### ${TITLE[sev]} (${here.length})`, "");
      for (const f of here) {
        lines.push(
          `- **${f.method} ${f.path}** [${f.check}, ${f.persona}] ${f.summary}`,
          `  - status ${f.response.status}${f.response.code ? ` \`${f.response.code}\`` : ""}${f.traceId ? `, trace \`${f.traceId}\`` : ""}, source \`${f.source ?? "?"}\``,
          `  - request: \`${JSON.stringify(f.request).slice(0, 300)}\``,
          `  - response: \`${f.response.body.replace(/`/g, "'").slice(0, 300)}\``,
        );
      }
      lines.push("");
    }
  }
  if (!findings.length) lines.push("No findings.", "");
  return lines.join("\n");
}

export default class FindingsReporter implements Reporter {
  onBegin(): void {
    rmSync(FINDINGS_DIR, { recursive: true, force: true });
    mkdirSync(FINDINGS_DIR, { recursive: true });
  }

  onEnd(result: FullResult): void {
    const findings = load().sort((a, b) =>
      `${a.service}${ORDER.indexOf(a.severity)}${a.path}`.localeCompare(
        `${b.service}${ORDER.indexOf(b.severity)}${b.path}`,
      ),
    );
    mkdirSync(REPORT_DIR, { recursive: true });
    writeFileSync(join(REPORT_DIR, "findings.json"), `${JSON.stringify(findings, null, 1)}\n`);
    writeFileSync(join(REPORT_DIR, "FINDINGS.md"), renderMarkdown(findings));
    const bySev = ORDER.map((s) => `${s}=${findings.filter((f) => f.severity === s).length}`).join(
      " ",
    );
    console.log(`\nAPI e2e (${result.status}): ${findings.length} findings  ${bySev}`);
    const gaps = findings.filter((f) => f.gap);
    const known = gaps.filter((f) => f.known).length;
    console.log(`  4xx without a stable code: ${gaps.length - known} new, ${known} known`);
    let old: string | null = null;
    try {
      old = readFileSync(BASELINE_PATH, "utf8");
    } catch {
      old = null;
    }
    const scope = { services: sweepServices, writes: sweepWrites };
    const seen = new Set(gaps.map((f) => f.gap!));
    const unseen = [...parseBaseline(old)].filter((k) => inScope(k, scope) && !seen.has(k));
    if (unseen.length)
      console.log(
        `  ${unseen.length} baseline entries were not seen (fixed, or not swept this run); API_SWEEP_BASELINE=write prunes them`,
      );
    if (writeBaseline) {
      const next = mergeBaseline(
        parseBaseline(old),
        gaps.map((f) => f.gap!),
        (k) => inScope(k, scope),
      );
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          {
            about:
              "Known 4xx answers without a stable error code (backlog K1), one per endpoint, check and variant. The API sweep fails on any gap not listed here. Rewrite with API_SWEEP_BASELINE=write; remove entries as services gain codes.",
            gaps: next,
          },
          null,
          2,
        )}\n`,
      );
      console.log(
        `  baseline rewritten: ${next.length} entries (apps/academorix/journeys/src/__tests__/api/stable-code-baseline.json)`,
      );
    }
    console.log("  report: apps/academorix/journeys/src/__tests__/api/report/FINDINGS.md");
  }
}
