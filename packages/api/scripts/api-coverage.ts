// `pnpm api:coverage` — which AcademorixClient methods the HTTP adapter serves from Encore.
//
//   http     served by Encore (its service is switched on: DEFAULT_HTTP_SERVICES)
//   ready    mapped to an endpoint; its service stays on the fixture until its reads land too
//   fixture  no endpoint yet
//
// Flags: `--markdown` (the TASKS.md table), `--json`, `--services=all|people,commerce` (what
// an app would get with that `…_API_SERVICES` value).
import { createFixtureClient } from "../src/fixtures/index.ts";
import { apiCoverage } from "../src/http/coverage.ts";
import { DEFAULT_HTTP_SERVICES } from "../src/http/routes.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const servicesArg = argv.find((a) => a.startsWith("--services="))?.slice("--services=".length);
const services =
  servicesArg === "all"
    ? ("all" as const)
    : servicesArg
      ? servicesArg.split(",")
      : DEFAULT_HTTP_SERVICES;

const report = apiCoverage(createFixtureClient({ latencyMs: 0 }), { services });
const pct = (n: number) => `${((100 * n) / report.total).toFixed(1)}%`;
const summary =
  `${report.http} http (${pct(report.http)}) · ${report.ready} ready (${pct(report.ready)}) · ` +
  `${report.fixture} fixture · ${report.total} contract methods`;

if (flag("json")) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else if (flag("markdown")) {
  const bySvc = new Map<string, { http: string[]; ready: string[] }>();
  for (const r of report.rows) {
    if (!r.service) continue;
    const e = bySvc.get(r.service) ?? { http: [], ready: [] };
    (r.backing === "http" ? e.http : e.ready).push(r.method);
    bySvc.set(r.service, e);
  }
  const list = (ms: string[]) => (ms.length ? ms.map((m) => `\`${m}\``).join(", ") : "—");
  const lines = [
    `**${summary}.** Switched on: ${services === "all" ? "all" : services.join(", ")}.`,
    "",
    "| Service | http | ready (mapped, service still on fixture) |",
    "| --- | --- | --- |",
    ...[...bySvc]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([s, e]) =>
          `| ${s} | ${e.http.length}: ${list(e.http)} | ${e.ready.length}: ${list(e.ready)} |`,
      ),
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
} else {
  const w = Math.max(...report.rows.map((r) => r.method.length));
  for (const r of report.rows)
    process.stdout.write(`${r.backing.padEnd(7)}  ${r.method.padEnd(w)}  ${r.endpoint ?? ""}\n`);
  process.stdout.write(`\n${summary}\n`);
}
