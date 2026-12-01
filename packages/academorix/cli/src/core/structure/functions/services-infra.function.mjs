// Academorix file contract:
// Purpose: keeps the Encore resource files of a service true to the layout: the database is declared beside its migrations (src/database/database.ts, `migrations: "./migrations"`, the only form Encore accepts: a migrations path may not leave the folder of the declaring file) and src/infra/database.ts re-exports it.
// Boundary: moves the SQLDatabase declaration file and writes the thin re-export; the database name is never touched; a second run changes nothing.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (section 3), .generated/structure/services-resources.before.json (names stay identical)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { codeFiles } from "./move-engine.function.mjs";
import { databaseFormFindings } from "./services-database-form.function.mjs";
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

/** The declaring statement of `new SQLDatabase(...)` in a file (not `.named`), with its variable name. */
function databaseStatement(file, text) {
  const ts = loadTypescript();
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      const init = d.initializer;
      if (
        init &&
        ts.isNewExpression(init) &&
        ts.isIdentifier(init.expression) &&
        init.expression.text === "SQLDatabase" &&
        ts.isIdentifier(d.name)
      )
        return {
          name: d.name.text,
          start: st.getStart(sf),
          end: st.getEnd(),
          text: st.getText(sf),
          only: sf.statements.every((x) => ts.isImportDeclaration(x) || x === st),
        };
    }
  }
  return null;
}

/**
 * The database of a service is declared where its migrations are. A file that declares `new SQLDatabase` outside
 * src/database/database.ts: when it holds nothing else (src/infra/database.ts) it moves there, else the declaring statement
 * moves there, src/infra/database.ts re-exports it and the old place re-exports that. Either way the migrations literal
 * becomes `./migrations`.
 * Returns the services changed.
 */
export function applyDatabaseSplit(repo, { dryRun = false } = {}) {
  const changed = [];
  for (const svc of listServices(repo)) {
    const decl = join(repo, svc.dir, "src/database/database.ts");
    const migrations = join(repo, svc.dir, "src/database/migrations");
    if (existsSync(decl) || !existsSync(migrations) || !readdirSync(migrations).length) continue;
    // generator-managed services: `gen service` writes src/database/database.ts and the re-export in src/infra
    if (
      existsSync(join(repo, svc.dir, "src/service.declaration.ts")) ||
      existsSync(join(repo, svc.dir, "service.declaration.ts"))
    )
      continue;
    for (const file of codeFiles(join(repo, svc.dir))) {
      const text = readFileSync(file, "utf8");
      if (!text.includes("new SQLDatabase(")) continue;
      const st = databaseStatement(file, text);
      if (!st) continue;
      changed.push(svc.key);
      if (dryRun) break;
      const rel = (f) => posix(relative(repo, f));
      const note = `// Encore reads a migrations path as a folder at or below the declaring file, so the database is declared in\n// ${posix(relative(dirname(file), decl))}, beside its migrations; this file is the resource file the rest of the service imports.\n`;
      if (st.only && file === join(repo, svc.dir, "src/infra/database.ts")) {
        execFileSync("git", ["mv", rel(file), rel(decl)], { cwd: repo });
        let moved = readFileSync(decl, "utf8");
        for (const e of migrationPathEdits(decl, moved, migrations).sort(
          (x, y) => y.start - x.start,
        ))
          moved = moved.slice(0, e.start) + e.next + moved.slice(e.start + e.length);
        writeFileSync(decl, moved);
        writeFileSync(
          file,
          `${note}export { ${exportedNames(decl, moved).join(", ")} } from "../database/database";\n`,
        );
      } else {
        mkdirSync(dirname(decl), { recursive: true });
        const body = `import { SQLDatabase } from "encore.dev/storage/sqldb";\n\n${st.text.replace(/migrations:\s*"[^"]*"/, 'migrations: "./migrations"')}\n`;
        writeFileSync(decl, body);
        // src/infra/database.ts is the resource file the rest of the service imports: it re-exports the declaration,
        // and the file this statement leaves re-exports that one (src/infra still lists every resource)
        const infra = join(repo, svc.dir, "src/infra/database.ts");
        if (file !== infra) {
          mkdirSync(dirname(infra), { recursive: true });
          writeFileSync(
            infra,
            `// Encore reads a migrations path as a folder at or below the declaring file, so the database is declared in\n// ../database/database.ts, beside its migrations; this file is the resource file the rest of the service imports.\nexport { ${st.name} } from "../database/database";\n`,
          );
        }
        const spec = posix(relative(dirname(file), file === infra ? decl : infra)).replace(
          /\.ts$/,
          "",
        );
        writeFileSync(
          file,
          `${text.slice(0, st.start)}export { ${st.name} } from "${spec.startsWith(".") ? spec : `./${spec}`}";${text.slice(st.end)}`,
        );
      }
      break;
    }
  }
  return changed;
}

/** Services whose database declaration is not yet beside its migrations (for --check). */
export function pendingDatabaseSplit(repo) {
  return applyDatabaseSplit(repo, { dryRun: true }).length;
}

const TOOL_FOLDERS = new Set(["node_modules", "encore.gen", ".encore", ".turbo"]);

/** Every file below a folder, as paths relative to `repo`. */
function filesBelow(repo, dir) {
  const out = [];
  for (const e of readdirSync(join(repo, dir), { withFileTypes: true })) {
    if (TOOL_FOLDERS.has(e.name)) continue;
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...filesBelow(repo, rel));
    else out.push(rel);
  }
  return out;
}

/**
 * The databases that are not in the one form of the layout (services-database-form.function.mjs), read from the
 * files on disk: `[{ service, path, message }]`. `applyDatabaseSplit` moves a declaration; this says what is still not
 * right, whatever the reason (a second declaration, a re-export that holds more, a missing resource file).
 */
export function databaseForm(repo) {
  const services = listServices(repo).map((s) => s.dir);
  const files = services.flatMap((dir) => filesBelow(repo, dir));
  return databaseFormFindings({
    services,
    files,
    read: (path) => readFileSync(join(repo, path), "utf8"),
  });
}
