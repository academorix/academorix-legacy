// Event versioning check (ADR 0026, REMAINING-TASKS 14.20): every Pub/Sub topic in services/
// declares its version, a v2 names its v1 predecessor, a deprecated topic has a successor and a
// sunset day, and nothing outlives its sunset. The rules live in @academorix/backend-kit
// (`event-versions`); `figentra encore compose` runs the same rules once it ships (14.22).
//
//   pnpm --filter @academorix/backend events:check
//
// Reads source only: needs no Encore CLI, no database, no secret. Part of `pnpm lint`.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { validateEventVersions } from "@academorix/backend-kit/event-versions";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const SKIP = new Set(["node_modules", "encore.gen", ".encore", "scripts"]);

const files = (readdirSync(root, { recursive: true, encoding: "utf8" }) as string[])
  .filter((p) => p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.endsWith(".d.ts"))
  .filter((p) => !p.split(sep).some((part) => SKIP.has(part)))
  .map((p) => ({ path: relative(root, join(root, p)), text: readFileSync(join(root, p), "utf8") }));

const report = validateEventVersions(files);

for (const w of report.warnings) process.stdout.write(`warning  ${w.file}: ${w.message}\n`);
if (report.problems.length > 0) {
  for (const p of report.problems)
    process.stderr.write(`events    ${p.file}: [${p.code}] ${p.message}\n`);
  process.stderr.write(
    `\n${report.problems.length} event versioning problem(s). Policy: docs/adr/0026-event-versioning.md\n`,
  );
  process.exit(1);
}
process.stdout.write(`events: ${report.topics.length} topics follow the versioning policy.\n`);
