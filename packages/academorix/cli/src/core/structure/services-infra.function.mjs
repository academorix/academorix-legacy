// Academorix file contract:
// Purpose: keeps the Encore resource files of a service true to the layout: the database is declared beside its migrations (src/database/database.ts, `migrations: "./migrations"`, the only form Encore accepts: a migrations path may not leave the folder of the declaring file) and src/infra/database.ts re-exports it.
// Boundary: moves the SQLDatabase declaration file and writes the thin re-export; the database name is never touched; a second run changes nothing.
// Runtime: node
// Governing contract: docs/standards/repo-layout.md (section 3), .generated/structure/services-resources.before.json (names stay identical)
import { execFileSync } from "node:child_process";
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

/** The names a file exports (values and types). */
function exportedNames(file, text) {
  const ts = loadTypescript();
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const names = [];
  for (const st of sf.statements) {
    if (!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name)) names.push(d.name.text);
        else if (st.name && ts.isIdentifier(st.name)) names.push(st.name.text);
  }
  return names;
}

const REEXPORT_NOTE =
  "// Encore reads a migrations path as a folder at or below the declaring file, so the database is declared in\n// ../database/database.ts, beside its migrations; this file is the resource file the rest of the service imports.\n";

/**
 * The database of a service is declared where its migrations are. Moves `src/infra/database.ts` (a file that declares
 * `new SQLDatabase`) to `src/database/database.ts`, points its migrations literal at `./migrations`, and leaves
 * `src/infra/database.ts` re-exporting what the declaring file exports. Returns the services changed.
 */
export function applyDatabaseSplit(repo, { dryRun = false } = {}) {
  const changed = [];
  for (const svc of listServices(repo)) {
    const infra = join(repo, svc.dir, "src/infra/database.ts");
    const decl = join(repo, svc.dir, "src/database/database.ts");
    const migrations = join(repo, svc.dir, "src/database/migrations");
    if (!existsSync(infra) || existsSync(decl) || !existsSync(migrations)) continue;
    const text = readFileSync(infra, "utf8");
    if (!/new SQLDatabase\(/.test(text)) continue;
    changed.push(svc.key);
    if (dryRun) continue;
    execFileSync("git", ["mv", posix(relative(repo, infra)), posix(relative(repo, decl))], {
      cwd: repo,
    });
    let moved = readFileSync(decl, "utf8");
    for (const e of migrationPathEdits(decl, moved, migrations).sort((a, b) => b.start - a.start))
      moved = moved.slice(0, e.start) + e.next + moved.slice(e.start + e.length);
    writeFileSync(decl, moved);
    const names = exportedNames(decl, moved);
    writeFileSync(
      infra,
      `${REEXPORT_NOTE}export { ${names.join(", ")} } from "../database/database";\n`,
    );
  }
  return changed;
}

/** Services whose database declaration is not yet beside its migrations (for --check). */
export function pendingDatabaseSplit(repo) {
  return applyDatabaseSplit(repo, { dryRun: true }).length;
}
