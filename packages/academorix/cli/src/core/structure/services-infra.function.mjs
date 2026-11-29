// Academorix file contract:
// Purpose: keeps the Encore resource files of a service pointing at the layout: the database declaration reaches `src/database/migrations` from wherever it sits.
// Boundary: rewrites the `migrations` path literal of `new SQLDatabase("<name>", { migrations })` and nothing else; the database name is never touched; a second run changes nothing.
// Runtime: node
// Governing contract: docs/standards/repo-layout.md (section 3), .generated/structure/services-resources.before.json (names stay identical)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { codeFiles } from "./move-engine.function.mjs";
import { listServices } from "./services-plan.function.mjs";
import { loadTypescript } from "./services-resources.function.mjs";

const posix = (p) => p.split("\\").join("/");

/** Edits `[{ start, length, next }]` for the migrations literals of the SQLDatabase declarations in a file. */
export function migrationPathEdits(file, text, migrationsDir) {
  if (!text.includes("SQLDatabase")) return [];
  const ts = loadTypescript();
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const want = posix(relative(dirname(file), migrationsDir));
  const next = want.startsWith(".") ? want : `./${want}`;
  const edits = [];
  const visit = (node) => {
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "SQLDatabase" &&
      node.arguments?.[1] &&
      ts.isObjectLiteralExpression(node.arguments[1])
    ) {
      for (const p of node.arguments[1].properties) {
        if (
          ts.isPropertyAssignment(p) &&
          p.name.getText(sf) === "migrations" &&
          ts.isStringLiteralLike(p.initializer) &&
          p.initializer.text !== next
        )
          edits.push({
            start: p.initializer.getStart(sf) + 1,
            length: p.initializer.text.length,
            next,
          });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return edits;
}

/** Points every service's SQLDatabase at src/database/migrations; returns the repo-relative files changed. */
export function applyMigrationPaths(repo, { dryRun = false } = {}) {
  const changed = [];
  for (const svc of listServices(repo)) {
    const migrationsDir = join(repo, svc.dir, "src/database/migrations");
    if (!existsSync(migrationsDir)) continue;
    for (const file of codeFiles(join(repo, svc.dir))) {
      let text = readFileSync(file, "utf8");
      const edits = migrationPathEdits(file, text, migrationsDir);
      if (!edits.length) continue;
      for (const e of [...edits].sort((a, b) => b.start - a.start))
        text = text.slice(0, e.start) + e.next + text.slice(e.start + e.length);
      if (!dryRun) writeFileSync(file, text);
      changed.push(posix(relative(repo, file)));
    }
  }
  return changed;
}

/** Number of database declarations whose migrations path is not yet the layout's (for --check). */
export function pendingMigrationPaths(repo) {
  return applyMigrationPaths(repo, { dryRun: true }).length;
}
