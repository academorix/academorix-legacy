// Academorix file contract:
// Purpose: `academorix gen contributions` (ADR 0084 section 3, ACA-2961 wave 0): writes the per-unit contributions, the registries per kind, the data-class owner map, the locale catalogue index and loaders, the flag manifest, the key map and the server registry of GET /me/config; `--check` fails on a stale or missing output; `--parity-snapshot` / `--parity` write and compare the parity snapshot; `--key-ownership` writes the read-only map of flat catalogue keys to the units and modules that read them.
// Boundary: writes only the generated files the step names; refuses (exit 1) when a declaration is not a literal or section 6 refuses it, and writes nothing then.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md (sections 3, 10.2 and 11)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { extractInventory } from "../../gen/functions/contribution-inventory.function.mjs";
import {
  buildContributions,
  checkOutputs,
  json,
  KEY_MAP_PATH,
  KEY_OWNERSHIP_PATH,
  PARITY_PATH,
  paritySnapshot,
  parityDiff,
  staleUnitOutputs,
} from "../../gen/functions/contributions.function.mjs";
import { keyOwnership } from "../../gen/functions/locale-key-ownership.function.mjs";
import { defineCommand } from "../../functions/define-command.function.mjs";

const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

export default defineCommand({
  group: "gen",
  name: "contributions",
  summary: "generate the module contribution registries (ADR 0084); --check fails on drift",
  options: {
    check: { type: "boolean", summary: "fail when a committed output is stale or missing" },
    "parity-snapshot": {
      type: "boolean",
      summary: "write .generated/contribution-parity.json (before the first wave)",
    },
    parity: {
      type: "boolean",
      summary: "compare the tree with the parity snapshot through the key map",
    },
    "key-ownership": {
      type: "boolean",
      summary: "write the read-only map of flat catalogue keys to their readers",
    },
  },
  run: async (ctx) => {
    const { repoRoot: root, io, options } = ctx;
    const built = buildContributions(root);
    if (built.refusals.length) {
      for (const r of built.refusals) io.err(`${r.path}:${r.line ?? 0}: ${r.rule}: ${r.message}`);
      io.err(`gen contributions: ${built.refusals.length} refusal(s); nothing written`);
      return 1;
    }
    const summary = `${built.counts.declarations} declaration(s), ${built.counts.aiTools} ai block(s), ${built.counts.units} contributing unit(s), ${built.counts.dataClasses} data class(es), ${built.counts.namespaces} namespace(s)`;
    if (options["parity-snapshot"] || options.parity) {
      const current = paritySnapshot(extractInventory(root, built.files), built.entries);
      if (options["parity-snapshot"]) {
        write(root, PARITY_PATH, json(current));
        io.out(`wrote ${PARITY_PATH}: ${current.rows.length} row(s)`);
        return 0;
      }
      const abs = join(root, PARITY_PATH);
      if (!existsSync(abs)) {
        io.err(
          `${PARITY_PATH} is missing: run gen contributions --parity-snapshot before the first wave`,
        );
        return 1;
      }
      const keyMap = JSON.parse(built.outputs.get(KEY_MAP_PATH));
      const lost = parityDiff(JSON.parse(readFileSync(abs, "utf8")), current, keyMap);
      for (const l of lost)
        io.err(
          `parity: ${l.kind} ${l.id}${l.row ? ` (row ${l.row})` : ""} is gone and the key map does not explain it`,
        );
      if (lost.length) return 1;
      io.out("parity: every id of the snapshot is still served (directly or through the key map)");
      return 0;
    }
    if (options["key-ownership"]) {
      const map = keyOwnership(root, built.files);
      write(root, KEY_OWNERSHIP_PATH, json(map));
      io.out(`wrote ${KEY_OWNERSHIP_PATH}: ${Object.keys(map.prefixes).length} prefix(es)`);
      return 0;
    }
    if (options.check) {
      const drift = checkOutputs(root, built.outputs, built.files);
      for (const d of drift)
        io.err(`${d.path}: ${d.state} (run pnpm academorix gen contributions)`);
      if (drift.length) return 1;
      io.out(`gen contributions --check: up to date (${summary})`);
      return 0;
    }
    for (const [path, text] of built.outputs) write(root, path, text);
    for (const f of staleUnitOutputs(built.files, built.outputs))
      io.err(
        `${f}: the unit no longer contributes; delete the file in this commit (gen never deletes)`,
      );
    io.out(`gen contributions: wrote ${built.outputs.size} file(s) (${summary})`);
    return 0;
  },
});
