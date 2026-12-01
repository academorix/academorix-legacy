// `pnpm academorix api coverage` — which AcademorixClient methods the HTTP adapter serves from Encore.
//
//   http     served by Encore (its service is switched on: DEFAULT_HTTP_SERVICES)
//   off      mapped to an endpoint; its service is switched off (NotAvailableError)
//   none     no endpoint of its own: session plumbing
//
// Flags: `--markdown` (the coverage table), `--json`, `--services=all|people,commerce` (what
// an app would get with that `…_API_SERVICES` value).
import { apiCoverage } from "../src/core/http/coverage.ts";
import { DEFAULT_HTTP_SERVICES } from "../src/core/http/routes.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const servicesArg = argv.find((a) => a.startsWith("--services="))?.slice("--services=".length);
const services =
  servicesArg === "all"
    ? ("all" as const)
    : servicesArg
      ? servicesArg.split(",")
      : DEFAULT_HTTP_SERVICES;

const report = apiCoverage({ services });
const pct = (n: number) => `${((100 * n) / report.total).toFixed(1)}%`;
const summary =
  `${report.http} http (${pct(report.http)}) · ${report.off} off (${pct(report.off)}) · ` +
  `${report.none} session · ${report.total} methods mapped`;

if (flag("json")) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else if (flag("markdown")) {
  const bySvc = new Map<string, { http: string[]; off: string[] }>();
  for (const r of report.rows) {
    if (!r.service) continue;
    const e = bySvc.get(r.service) ?? { http: [], off: [] };
    (r.backing === "http" ? e.http : e.off).push(r.method);
    bySvc.set(r.service, e);
  }
  const list = (ms: string[]) => (ms.length ? ms.map((m) => `\`${m}\``).join(", ") : "—");
  const lines = [
    `**${summary}.** Switched on: ${services === "all" ? "all" : services.join(", ")}.`,
    "",
    "| Service | http | off (mapped, service switched off) |",
    "| --- | --- | --- |",
    ...[...bySvc]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([s, e]) =>
          `| ${s} | ${e.http.length}: ${list(e.http)} | ${e.off.length}: ${list(e.off)} |`,
      ),
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
} else {
  const w = Math.max(...report.rows.map((r) => r.method.length));
  for (const r of report.rows)
    process.stdout.write(`${r.backing.padEnd(7)}  ${r.method.padEnd(w)}  ${r.endpoint ?? ""}\n`);
  process.stdout.write(`\n${summary}\n`);
}
