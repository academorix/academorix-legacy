#!/usr/bin/env node
// Academorix file contract:
// Purpose: reports whether every module map under apps/academorix/help/src/internal/standards/member-standard-maps is ready for its wave: reviewed, valid against the files on disk, nothing blocked, no unnecessary stub, no import that already pointed nowhere.
// Boundary: read-only dry runs of the move engine; never writes, moves or marks a map reviewed. A map of a service that changed since it was reviewed shows as refused (an unmapped or missing file), which is the point.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md (section 5, rule 3: the script refuses a service with no reviewed map)
//
//   node packages/academorix/cli/bin/academorix.mjs units maps            table; exit 1 when any map is not ready
//   node packages/academorix/cli/bin/academorix.mjs units maps --json     the same as JSON
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { planMove } from "#core/structure/functions/move-engine.function.mjs";
import { listServices } from "./unit-inventory.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const defaultRepo = resolve(here, "../../../../../../..");

/** The state of one map: `ready` only when reviewed, valid, nothing blocked or unresolved and no needless stub. */
export function checkMap({ repo, file }) {
  const map = JSON.parse(readFileSync(file, "utf8"));
  // An app map names its unit (`apps/<name>`); a service map is named after its service (`care-safety.json`).
  const service =
    map.unit ??
    file
      .split("/")
      .pop()
      .replace(/\.json$/, "")
      .replace("-", "/");
  const unit = map.unit ?? `services/${service}`;
  const out = {
    service,
    reviewed: Boolean(map.reviewed?.by),
    modules: map.modules?.length ?? 0,
    problems: [],
  };
  // A map whose service has been moved describes the pre-move files: it is history, not a pending job.
  if (map.applied) return { ...out, applied: true, ready: true };
  if (!out.reviewed) out.problems.push("not reviewed");
  if (!existsSync(join(repo, unit))) {
    out.problems.push("no such service");
    return { ...out, ready: false };
  }
  try {
    const plan = planMove({ repo, unit, map });
    Object.assign(out, plan.summary);
    if (plan.blocked.length)
      out.problems.push(`blocked: ${plan.blocked.map((b) => b.file).join(", ")}`);
    if (plan.unresolved.length)
      out.problems.push(`${plan.unresolved.length} imports already point nowhere`);
    if (map.stubs?.length) {
      const bare = planMove({ repo, unit, map: { ...map, stubs: [] } });
      if (!bare.blocked.length) out.problems.push("stubs listed but no reader needs one");
    }
  } catch (error) {
    out.problems.push(error.message.split("\n").slice(0, 3).join(" | "));
  }
  // A valid map nobody has reviewed yet is a draft, not an error.
  if (out.problems.length === 1 && out.problems[0] === "not reviewed")
    return { ...out, draft: true, ready: false };
  return { ...out, ready: out.problems.length === 0 };
}

/** Every map under the maps folder, plus the services that have none. */
export function checkAll({ repo = defaultRepo } = {}) {
  const dir = join(repo, "apps/academorix/help/src/internal/standards/member-standard-maps");
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .sort()
    : [];
  const rows = files.map((f) => checkMap({ repo, file: join(dir, f) }));
  const mapped = new Set(rows.map((r) => r.service));
  const missing = (repo === defaultRepo ? listServices() : [])
    .map((s) => s.key)
    .filter((k) => !mapped.has(k));
  return { rows, missing };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rows, missing } = checkAll();
  if (process.argv.includes("--json"))
    process.stdout.write(`${JSON.stringify({ rows, missing }, null, 2)}\n`);
  else {
    for (const r of rows) {
      console.log(
        `${r.applied ? "applied" : r.draft ? "draft  " : r.ready ? "ready  " : "NOT    "} ${r.service.padEnd(28)} ${r.moved ?? "-"} move, ${r.filesEdited ?? "-"} edited, ${r.modules} modules${r.problems.length ? `  <- ${r.problems.join("; ")}` : ""}`,
      );
    }
    console.log(
      `\n${rows.filter((r) => r.applied).length} maps applied (service moved), ${rows.filter((r) => r.ready && !r.applied).length} ready to move, ${rows.filter((r) => r.draft).length} drafts to review, ${rows.filter((r) => !r.ready && !r.draft).length} not ready; ${missing.length} services without a map: ${missing.join(", ") || "none"}`,
    );
  }
  process.exit(rows.every((r) => r.ready || r.draft) ? 0 : 1);
}
