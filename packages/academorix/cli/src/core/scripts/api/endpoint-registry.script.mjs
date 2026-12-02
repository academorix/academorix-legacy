// Endpoint registry check (REMAINING-TASKS 14.8, cbc6fc6270:docs/plans/api-hooks-generator.md "Risks").
// Every write endpoint in services/endpoints.json (the moved domains until encore-compose emits it, row 14.22) belongs to exactly one
// resource and declares at least one invalidation of a known resource. Run: node packages/academorix/cli/bin/academorix.mjs api registry
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** True when the registry entry is a write (anything but GET/HEAD/OPTIONS). */
export function isWrite(entry) {
  return !READ_METHODS.has(String(entry?.method ?? "").toUpperCase());
}

/** Problems in a registry `{ "<service>.<endpoint>": { method, resource, invalidates, … } }`; [] means clean. */
export function checkEndpointRegistry(registry) {
  const entries = Object.entries(registry ?? {});
  const resources = new Set(
    entries.map(([, e]) => e?.resource).filter((r) => typeof r === "string" && r !== ""),
  );
  const problems = [];
  for (const [name, entry] of entries) {
    if (!isWrite(entry)) continue;
    const { resource, invalidates } = entry ?? {};
    if (typeof resource !== "string" || resource === "") {
      problems.push(
        `${name}: write endpoint must belong to exactly one resource (got ${JSON.stringify(resource)})`,
      );
    }
    if (!Array.isArray(invalidates) || invalidates.length === 0) {
      problems.push(`${name}: write endpoint must declare at least one invalidation`);
      continue;
    }
    for (const target of invalidates) {
      if (!resources.has(target)) {
        problems.push(`${name}: invalidates unknown resource ${JSON.stringify(target)}`);
      }
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = fileURLToPath(
    new URL("../../../../../../../services/endpoints.json", import.meta.url),
  );
  // shortcut: passes while the registry is not emitted yet; make a missing file fail once compose (14.17) ships it.
  if (!existsSync(path)) {
    console.log(
      "endpoint-registry: services/endpoints.json not emitted yet (row 14.17), nothing to check",
    );
    process.exit(0);
  }
  const problems = checkEndpointRegistry(JSON.parse(readFileSync(path, "utf8")));
  for (const p of problems) console.error(`endpoint-registry: ${p}`);
  if (problems.length > 0) process.exit(1);
  console.log("endpoint-registry: ok");
}
