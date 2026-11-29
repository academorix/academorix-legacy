// Academorix file contract:
// Purpose: rewrites the relative imports a service makes into services/lib to the `#lib/*` alias, so a file keeps its imports when it moves deeper.
// Boundary: specifier text only (imports, re-exports, dynamic imports, vi.mock); files of services/lib itself and everything outside services/<domain>/<service> are left alone; a second run changes nothing.
// Runtime: node
// Governing contract: services/tsconfig.json (`#lib/*` paths entry), services/vite.config.ts (alias), services/package.json (`imports`)
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { codeFiles, relativeSpecifiers, resolveSpecifier } from "./move-engine.function.mjs";
import { listServices } from "./services-plan.function.mjs";

const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const posix = (p) => p.split("\\").join("/");

/** The alias specifier for a target inside services/lib, in the style of the old one (no extension unless it had a code extension, no `/index`). */
export function aliasFor(libDir, target, oldSpec) {
  let rel = posix(relative(libDir, target));
  if (!CODE.test(oldSpec)) rel = rel.replace(/\.(?:[cm]?tsx?|[cm]?jsx?)$/, "");
  if (/(^|\/)index\.[^.]+$/.test(target) && !/(^|\/)index(\.\w+)?$/.test(oldSpec))
    rel = rel.replace(/\/index$/, "");
  return `#lib/${rel}`;
}

/** Edits for one file: `[{ start, length, next }]`. */
export function libAliasEdits(file, text, libDir) {
  const edits = [];
  for (const s of relativeSpecifiers(text)) {
    const target = resolveSpecifier(file, s.spec);
    if (!target || !target.startsWith(`${libDir}/`)) continue;
    edits.push({ start: s.start, length: s.length, next: aliasFor(libDir, target, s.spec) });
  }
  return edits;
}

/** Rewrites every service file; returns the repo-relative files changed. */
export function applyLibAlias(repo, { dryRun = false } = {}) {
  const libDir = join(repo, "services/lib");
  const changed = [];
  for (const svc of listServices(repo)) {
    for (const file of codeFiles(join(repo, svc.dir))) {
      let text = readFileSync(file, "utf8");
      const edits = libAliasEdits(file, text, libDir);
      if (!edits.length) continue;
      for (const e of [...edits].sort((a, b) => b.start - a.start))
        text = text.slice(0, e.start) + e.next + text.slice(e.start + e.length);
      if (!dryRun) writeFileSync(file, text);
      changed.push(posix(relative(repo, file)));
    }
  }
  return changed;
}

/** Number of relative lib imports still to rewrite (for --check). */
export function pendingLibAlias(repo) {
  return applyLibAlias(repo, { dryRun: true }).length;
}
