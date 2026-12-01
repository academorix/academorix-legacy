#!/usr/bin/env node
// Academorix file contract:
// Purpose: writes one README.md per module of a moved service (what it is for, what it holds, its endpoints and their permission keys, the personal-data rows it holds), from the reviewed module map and the files themselves.
// Boundary: writes only src/modules/<module>/README.md of the service it is given; every fact comes from the map, the service's AGENTS.md PII table or the per-action files, never from guessing; a service on the carve-out list is refused.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md (section 3: a module README says what the module is for, its PII and its permissions)
//
//   node packages/academorix/cli/bin/academorix.mjs units readmes platform/wallet [--dry]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CARVE_OUT } from "./move-wave.script.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const KINDS = [
  "actions",
  "queries",
  "models",
  "events",
  "listeners",
  "services",
  "functions",
  "drivers",
  "access",
  "schemas",
  "enums",
  "errors",
];

/** The endpoints a module declares in per-action files: name, method and path, permission key. */
export function endpointsOf(moduleDir) {
  const rows = [];
  for (const folder of ["actions", "queries"]) {
    const dir = join(moduleDir, folder);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)
      .filter((n) => /\.(action|query)\.ts$/.test(n))
      .sort()) {
      const text = readFileSync(join(dir, f), "utf8");
      const name =
        text.match(/export const (\w+) = define(?:Action|Query)\(/)?.[1] ??
        f.replace(/\.(action|query)\.ts$/, "");
      const http = text.match(/endpoint:\s*\{\s*method:\s*"([A-Z]+)",\s*path:\s*"([^"]+)"/);
      const perm = text.match(/permission:\s*(?:"([^"]+)"|\{\s*key:\s*"([^"]+)")/);
      rows.push({
        name,
        kind: folder === "actions" ? "action" : "query",
        http: http ? `${http[1]} ${http[2]}` : "",
        permission: perm?.[1] ?? perm?.[2] ?? "",
      });
    }
  }
  return rows;
}

/** The rows of the service's AGENTS.md ## PII table whose first cell starts with one of `phrases`. */
export function piiRows(agentsText, phrases) {
  const rows = agentsText
    .split("\n")
    .filter((l) => l.startsWith("| ") && !/^\|\s*(Data|-+)/.test(l));
  return rows.filter((r) =>
    phrases.some((p) => r.replace(/^\|\s*\**/, "").startsWith(p.replace(/^\**/, ""))),
  );
}

function readme(service, module, info, endpoints, counts, pii) {
  const lines = [
    "<!--",
    "Academorix file contract:",
    `Purpose: what the ${module} module of ${service} is for, what it holds, its endpoints and permissions, and the personal data it touches.`,
    "Boundary: generated from the reviewed module map and the module's files by packages/academorix/cli/src/core/scripts/structure/module-readmes.script.mjs; change the map or the code, then run it again.",
    "Runtime: none (documentation read by agents and reviewers).",
    "Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md (section 3).",
    "-->",
    "",
    `# ${module}`,
    "",
    info?.summary ?? `A module of the ${service} service.`,
    "",
    "## What it holds",
    "",
    ...KINDS.filter((k) => counts[k]).map(
      (k) => `- ${k}: ${counts[k]} file${counts[k] === 1 ? "" : "s"}`,
    ),
    "",
    "## Endpoints and permissions",
    "",
  ];
  if (endpoints.length) {
    lines.push(
      "| Endpoint | Kind | Request | Permission |",
      "|---|---|---|---|",
      ...endpoints.map(
        (e) =>
          `| \`${e.name}\` | ${e.kind} | ${e.http ? `\`${e.http}\`` : ""} | ${e.permission ? `\`${e.permission}\`` : ""} |`,
      ),
    );
    lines.push(
      "",
      "The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.",
    );
  } else {
    lines.push(
      "The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.",
    );
  }
  lines.push("", "## Personal data (PII)", "");
  lines.push(
    pii.length
      ? "Rows of the service's `AGENTS.md` PII table that this module holds:"
      : "No row of the service's `AGENTS.md` PII table is assigned to this module by its map; see that table for the service as a whole.",
  );
  for (const r of pii) lines.push("", r);
  lines.push("");
  return lines.join("\n");
}

function main(service, dry) {
  if (CARVE_OUT.includes(service))
    throw new Error(`${service} is one of the fourteen services this lane may not edit`);
  const unitDir = join(repo, "services", service);
  const modulesDir = join(unitDir, "src/modules");
  if (!existsSync(modulesDir)) throw new Error(`${service} has no src/modules yet`);
  const mapFile = join(
    repo,
    "apps/academorix/docs/src/internal/standards/member-standard-maps",
    `${service.replace("/", "-")}.json`,
  );
  const map = existsSync(mapFile) ? JSON.parse(readFileSync(mapFile, "utf8")) : {};
  const agents = existsSync(join(unitDir, "AGENTS.md"))
    ? readFileSync(join(unitDir, "AGENTS.md"), "utf8")
    : "";
  const written = [];
  for (const module of readdirSync(modulesDir).sort()) {
    const dir = join(modulesDir, module);
    const counts = {};
    for (const k of KINDS) {
      const kd = join(dir, k);
      if (existsSync(kd))
        counts[k] = readdirSync(kd).filter(
          (n) => n.endsWith(".ts") && !n.endsWith(".test.ts"),
        ).length;
    }
    const info = (map.modules ?? []).find((m) => m.name === module);
    const text = readme(
      service,
      module,
      info,
      endpointsOf(dir),
      counts,
      piiRows(agents, info?.pii ?? []),
    );
    if (!dry) writeFileSync(join(dir, "README.md"), text);
    written.push(`services/${service}/src/modules/${module}/README.md`);
  }
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const written = main(process.argv[2], process.argv.includes("--dry"));
    console.log(written.join("\n"));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
