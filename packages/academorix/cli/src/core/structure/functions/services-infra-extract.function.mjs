// Academorix file contract:
// Purpose: keeps a service's cron jobs, buckets and secrets in src/infra (cron.ts, buckets.ts, secrets.ts) instead of in the files that use them, the way the database, topics and keyspaces already are.
// Boundary: moves the top-level `const x = new CronJob(...)`, `new Bucket(...)` and `secret("Name")` statements of a service's src and of its root encore.service.ts (not its tests, not src/infra); resource names and arguments are never touched; the old place imports or re-exports what other files still name; a second run changes nothing.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (section 3), .generated/structure/services-resources.before.json (names stay identical)
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { codeFiles } from "./move-engine.function.mjs";
import { listServices } from "./services-plan.function.mjs";
import { loadTypescript } from "./services-resources.function.mjs";

/** The three resource kinds this phase gathers, with the file each goes to and the call that declares it. */
export const INFRA_KINDS = Object.freeze({
  cron: {
    file: "cron.ts",
    note: "// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.",
  },
  bucket: {
    file: "buckets.ts",
    note: "// Object-storage buckets of this service, declared in one place. The names are the resource names.",
  },
  secret: {
    file: "secrets.ts",
    note: "// Secrets of this service, declared in one place. Read one only through readAppSecret (services/lib/secrets.ts).",
  },
});

const posixPath = (p) => p.split("\\").join("/");
const isTestPath = (p) => /(^|\/)__tests__\//.test(p) || /\.(?:test|spec)\.[cm]?tsx?$/.test(p);
const isInfraPath = (p) => /\/src\/infra\//.test(p);

/**
 * Where the comments directly above a statement start: the comment run whose members touch the next
 * token with at most one line break between them (a block above a blank line stays where it is).
 */
function attachedStart(ts, text, st, sf) {
  const ranges = ts.getLeadingCommentRanges(text, st.getFullStart()) ?? [];
  let start = st.getStart(sf);
  for (let i = ranges.length - 1; i >= 0; i--) {
    const between = text.slice(ranges[i].end, start);
    if ((between.match(/\n/g) ?? []).length > 1) break;
    start = ranges[i].pos;
  }
  return start;
}

/** The kind of a top-level `const x = <call>` statement and its variable, or null. */
function resourceStatement(ts, st) {
  if (!ts.isVariableStatement(st) || st.declarationList.declarations.length !== 1) return null;
  const d = st.declarationList.declarations[0];
  const init = d.initializer;
  if (!init || !ts.isIdentifier(d.name)) return null;
  if (ts.isNewExpression(init) && ts.isIdentifier(init.expression)) {
    if (init.expression.text === "CronJob") return { kind: "cron", name: d.name.text };
    if (init.expression.text === "Bucket") return { kind: "bucket", name: d.name.text };
  }
  if (
    ts.isCallExpression(init) &&
    ts.isIdentifier(init.expression) &&
    init.expression.text === "secret" &&
    init.arguments.length === 1 &&
    ts.isStringLiteralLike(init.arguments[0])
  )
    return { kind: "secret", name: d.name.text, literal: init.arguments[0].text };
  return null;
}

/** Names a node reads as values or types: not a property key or a member name. */
function referencedNames(ts, node) {
  const out = new Set();
  const visit = (n) => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const key =
        p &&
        ((ts.isPropertyAccessExpression(p) && p.name === n) ||
          (ts.isPropertyAssignment(p) && p.name === n) ||
          (ts.isQualifiedName(p) && p.right === n) ||
          ((ts.isPropertySignature(p) ||
            ts.isMethodDeclaration(p) ||
            ts.isMethodSignature(p) ||
            ts.isPropertyDeclaration(p)) &&
            p.name === n) ||
          (ts.isBindingElement(p) && p.propertyName === n));
      if (!key) out.add(n.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return out;
}

/** What a file's top level binds: its imports by local name and its own declarations by name. */
function bindingsOf(ts, sf) {
  const imports = new Map(); // local -> { spec, orig, type }
  const tops = new Map(); // name -> { exported, start }
  const exported = (st) => !!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.importClause) {
      const spec = st.moduleSpecifier.text;
      const clause = st.importClause;
      if (clause.name)
        imports.set(clause.name.text, { spec, orig: "default", type: clause.isTypeOnly });
      const nb = clause.namedBindings;
      if (nb && ts.isNamespaceImport(nb))
        imports.set(nb.name.text, { spec, orig: "*", type: clause.isTypeOnly });
      if (nb && ts.isNamedImports(nb))
        for (const el of nb.elements)
          imports.set(el.name.text, {
            spec,
            orig: (el.propertyName ?? el.name).text,
            type: clause.isTypeOnly || el.isTypeOnly,
          });
    } else if (
      (ts.isFunctionDeclaration(st) ||
        ts.isClassDeclaration(st) ||
        ts.isEnumDeclaration(st) ||
        ts.isInterfaceDeclaration(st) ||
        ts.isTypeAliasDeclaration(st)) &&
      st.name
    )
      tops.set(st.name.text, { exported: exported(st), start: st.getStart(sf), st });
    else if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name))
          tops.set(d.name.text, { exported: exported(st), start: st.getStart(sf), st });
  }
  return { imports, tops };
}

/** Records of an import list: spec -> { def, ns, named: Map(local -> { orig, type }) }. */
function addImport(records, spec, binding, local) {
  if (!records.has(spec)) records.set(spec, { def: null, ns: null, named: new Map() });
  const r = records.get(spec);
  if (binding.orig === "default") r.def = { local, type: binding.type };
  else if (binding.orig === "*") r.ns = { local, type: binding.type };
  else r.named.set(local, { orig: binding.orig, type: binding.type });
}

const importLines = (records) =>
  [...records.entries()]
    .sort(([a], [b]) => Number(a.startsWith(".")) - Number(b.startsWith(".")) || a.localeCompare(b))
    .flatMap(([spec, r]) => {
      const lines = [];
      const names = [...r.named.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(
          ([local, n]) =>
            `${n.type ? "type " : ""}${n.orig === local ? local : `${n.orig} as ${local}`}`,
        );
      const head = [r.def?.local, names.length ? `{ ${names.join(", ")} }` : null].filter(Boolean);
      if (head.length) lines.push(`import ${head.join(", ")} from "${spec}";`);
      if (r.ns) lines.push(`import * as ${r.ns.local} from "${spec}";`);
      return lines;
    });

/** `./x/y` from a file to another, without the extension. */
function specifier(from, to) {
  const rel = posixPath(relative(dirname(from), to)).replace(/\.[cm]?tsx?$/, "");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

/** The absolute file a relative import of `from` names, among `files`. */
function resolveIn(files, from, spec) {
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(dirname(from), spec));
  for (const c of [`${base}.ts`, `${base}.tsx`, posix.join(base, "index.ts"), base])
    if (files.has(c)) return c;
  return null;
}

const camel = (s) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Plan the extraction for one service. `files` maps an absolute posix path to its text for every code file of
 * services/ (the importers of a moved name may be anywhere). Returns `{ edits, moved }`: `edits` maps a path to its
 * new text (an infra file is created or extended), `moved` lists { kind, name, from }.
 */
export function planInfraExtraction(ts, serviceDir, files) {
  const src = `${serviceDir}/src/`;
  // the service file at the root reads its own secret (the edge proof), so it is a source too
  const serviceFile = `${serviceDir}/encore.service.ts`;
  const sources = [...files.keys()]
    .filter(
      (p) =>
        (p.startsWith(src) || p === serviceFile) &&
        !isTestPath(p) &&
        !isInfraPath(p) &&
        /\.tsx?$/.test(p),
    )
    .sort();
  const edits = new Map();
  const moved = [];
  /** per kind: { records, blocks: [text], names: Set } for the new infra file */
  const infra = new Map();
  const infraOf = (kind) => {
    if (!infra.has(kind))
      infra.set(kind, { records: new Map(), blocks: [], names: new Set(), secrets: new Map() });
    return infra.get(kind);
  };
  const infraPath = (kind) => `${src}infra/${INFRA_KINDS[kind].file}`;

  for (const file of sources) {
    const text = files.get(file);
    if (!/\b(?:CronJob|Bucket|secret)\b/.test(text)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const found = [];
    for (const st of sf.statements) {
      const r = resourceStatement(ts, st);
      if (r) found.push({ ...r, st });
    }
    if (!found.length) continue;
    const { imports, tops } = bindingsOf(ts, sf);
    const movedNames = new Set(found.map((f) => f.name));
    const removals = []; // [start, end]
    const exportsAdded = new Set(); // top-level names that need `export `
    const importUse = new Set(); // import locals the moved statements use

    for (const f of found) {
      const target = infraOf(f.kind);
      const targetFile = infraPath(f.kind);
      const exportedHere = !!f.st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      // a secret is declared once per service, whichever file reads it
      let outName = f.name;
      let declare = true;
      if (f.kind === "secret") {
        outName = camel(f.literal);
        if (target.secrets.has(f.literal)) declare = false;
        else target.secrets.set(f.literal, outName);
        outName = target.secrets.get(f.literal);
      } else {
        let n = outName;
        let i = 2;
        while (target.names.has(n)) n = `${outName}${i++}`;
        outName = n;
      }
      if (declare) {
        target.names.add(outName);
        // the statement, with the comments directly above it, its name as declared in infra
        const start = attachedStart(ts, text, f.st, sf);
        const stmt = text.slice(start, f.st.getEnd());
        const declStart = f.st.getStart(sf) - start;
        const head = stmt.slice(0, declStart);
        let decl = stmt.slice(declStart);
        decl = decl.replace(/^export\s+/, "");
        decl = `export ${decl}`;
        if (outName !== f.name)
          decl = decl.replace(
            new RegExp(`^export (const|let|var) ${f.name}\\b`),
            `export $1 ${outName}`,
          );
        target.blocks.push(head + decl);
        // what the statement reads: imports are copied, own declarations are exported and imported
        for (const name of referencedNames(ts, f.st)) {
          if (name === f.name || movedNames.has(name)) continue;
          const imp = imports.get(name);
          if (imp) {
            importUse.add(name);
            const spec = imp.spec.startsWith(".")
              ? specifier(targetFile, posix.join(dirname(file), imp.spec))
              : imp.spec;
            addImport(target.records, spec, imp, name);
          } else if (tops.has(name)) {
            if (!tops.get(name).exported) exportsAdded.add(name);
            addImport(
              target.records,
              specifier(targetFile, file),
              {
                orig: name,
                type:
                  tops.get(name).st &&
                  (ts.isInterfaceDeclaration(tops.get(name).st) ||
                    ts.isTypeAliasDeclaration(tops.get(name).st)),
              },
              name,
            );
          }
        }
        moved.push({ kind: f.kind, name: f.name, from: file });
      }
      removals.push({
        start: attachedStart(ts, text, f.st, sf),
        end: f.st.getEnd(),
        found: f,
        outName,
        targetFile,
        exportedHere,
      });
    }

    // the source file without the moved statements
    let next = text;
    for (const r of [...removals].sort((a, b) => b.start - a.start))
      next = next.slice(0, r.start) + next.slice(r.end);
    next = next.replace(/\n{3,}/g, "\n\n");
    // what the rest of the file still names, and which importers name a moved name
    const sf2 = ts.createSourceFile(file, next, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const rest = new Set();
    for (const st of sf2.statements)
      if (!ts.isImportDeclaration(st)) for (const n of referencedNames(ts, st)) rest.add(n);
    const readBack = new Map(); // spec -> { named: Map(local -> { orig, type }) } to import in the source
    const reExport = new Map(); // spec -> ["a", "b as c"] to re-export from the source
    const exportLocal = []; // names imported and exported as they are
    for (const r of removals) {
      const f = r.found;
      const outside = [...files.entries()].some(([p, t]) => {
        if (p === file || !t.includes(f.name)) return false;
        const sfo = ts.createSourceFile(p, t, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        return sfo.statements.some(
          (s) =>
            ts.isImportDeclaration(s) &&
            ts.isStringLiteral(s.moduleSpecifier) &&
            resolveIn(files, p, s.moduleSpecifier.text) === file &&
            s.importClause?.namedBindings &&
            ts.isNamedImports(s.importClause.namedBindings) &&
            s.importClause.namedBindings.elements.some(
              (e) => (e.propertyName ?? e.name).text === f.name,
            ),
        );
      });
      const spec = specifier(file, r.targetFile);
      const usedHere = rest.has(f.name);
      if (usedHere) addImport(readBack, spec, { orig: r.outName, type: false }, f.name);
      if (r.exportedHere && outside) {
        if (usedHere && r.outName === f.name) exportLocal.push(f.name);
        else {
          if (!reExport.has(spec)) reExport.set(spec, []);
          reExport.get(spec).push(r.outName === f.name ? f.name : `${r.outName} as ${f.name}`);
        }
      }
    }
    const lines = [
      ...importLines(readBack),
      ...(exportLocal.length ? [`export { ${exportLocal.join(", ")} };`] : []),
      ...[...reExport.entries()].map(
        ([spec, names]) => `export { ${names.join(", ")} } from "${spec}";`,
      ),
    ];
    // export what the moved statements read from this file (one reparse per name: the text moves as `export ` goes in)
    for (const name of exportsAdded) {
      const sf3 = ts.createSourceFile(file, next, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const b = bindingsOf(ts, sf3).tops.get(name);
      if (b) next = next.slice(0, b.start) + "export " + next.slice(b.start);
    }
    // drop the imports only the moved statements used
    const sf4 = ts.createSourceFile(file, next, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const used = new Set();
    for (const st of sf4.statements)
      if (!ts.isImportDeclaration(st)) for (const n of referencedNames(ts, st)) used.add(n);
    const edit = [];
    for (const st of sf4.statements) {
      if (
        !ts.isImportDeclaration(st) ||
        !st.importClause ||
        !ts.isStringLiteral(st.moduleSpecifier)
      )
        continue;
      const clause = st.importClause;
      const keepDefault =
        clause.name && !(importUse.has(clause.name.text) && !used.has(clause.name.text));
      const nb = clause.namedBindings;
      let named = null;
      let ns = null;
      if (nb && ts.isNamedImports(nb))
        named = nb.elements.filter(
          (el) => !(importUse.has(el.name.text) && !used.has(el.name.text)),
        );
      if (
        nb &&
        ts.isNamespaceImport(nb) &&
        !(importUse.has(nb.name.text) && !used.has(nb.name.text))
      )
        ns = nb;
      const changed =
        (clause.name && !keepDefault) ||
        (nb && ts.isNamedImports(nb) && named.length !== nb.elements.length) ||
        (nb && ts.isNamespaceImport(nb) && !ns);
      if (!changed) continue;
      const parts = [];
      if (keepDefault && clause.name) parts.push(clause.name.text);
      if (named?.length) parts.push(`{ ${named.map((e) => e.getText(sf4)).join(", ")} }`);
      if (ns) parts.push(`* as ${ns.name.text}`);
      edit.push({
        start: st.getStart(sf4),
        end: st.getEnd(),
        text: parts.length
          ? `import ${clause.isTypeOnly ? "type " : ""}${parts.join(", ")} from "${st.moduleSpecifier.text}";`
          : "",
      });
    }
    for (const e of edit.sort((a, b) => b.start - a.start))
      next =
        next.slice(0, e.start) +
        e.text +
        next.slice(e.text || next[e.end] !== "\n" ? e.end : e.end + 1);
    // add the imports/re-exports after the last import (or at the top)
    if (lines.length) {
      const sf5 = ts.createSourceFile(file, next, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const imps = sf5.statements.filter((s) => ts.isImportDeclaration(s));
      const at = imps.length ? imps[imps.length - 1].getEnd() : 0;
      next = `${next.slice(0, at)}${at ? "\n" : ""}${lines.join("\n")}${at ? "" : "\n"}${next.slice(at)}`;
    }
    next = next.replace(/\n{3,}/g, "\n\n");
    edits.set(file, next);
  }

  // the infra files
  for (const [kind, target] of infra) {
    if (!target.blocks.length) continue;
    const file = infraPath(kind);
    const old = files.get(file) ?? null;
    let lead = INFRA_KINDS[kind].note;
    let rest = "";
    if (old) {
      const sfo = ts.createSourceFile(file, old, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const comments = ts.getLeadingCommentRanges(old, 0) ?? [];
      if (comments.length) lead = old.slice(comments[0].pos, comments[comments.length - 1].end);
      const { imports: oi } = bindingsOf(ts, sfo);
      for (const [local, imp] of oi) addImport(target.records, imp.spec, imp, local);
      const body = sfo.statements.filter((s) => !ts.isImportDeclaration(s));
      rest = body.length
        ? `${old.slice(body[0].getFullStart(), body[body.length - 1].getEnd()).trim()}\n\n`
        : "";
    }
    const text = `${lead}\n${importLines(target.records).join("\n")}\n\n${rest}${target.blocks.join("\n\n")}\n`;
    edits.set(file, text);
  }
  return { edits, moved };
}

/** Everything under services/ the planner reads: absolute posix path -> text. */
function readFiles(repo) {
  const files = new Map();
  for (const f of codeFiles(join(repo, "services")))
    files.set(posixPath(f), readFileSync(f, "utf8"));
  return files;
}

/** A text with no statement left: only comments and white space (a file whose one declaration moved to src/infra). */
const holdsNoCode = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "")
    .trim() === "";

/** True when no other file names `path` (without extension) in an import or re-export. */
function unreferenced(files, path) {
  const stem = path
    .replace(/\.[cm]?tsx?$/, "")
    .split("/")
    .pop();
  const re = new RegExp(`from\\s+["'][^"']*/${stem}(?:\\.[cm]?[jt]s)?["']`);
  for (const [other, text] of files) if (other !== path && re.test(text)) return false;
  return true;
}

/** Apply the extraction to every service with a src folder; returns the services changed. */
export function applyInfraExtraction(repo, { dryRun = false } = {}) {
  const ts = loadTypescript();
  const files = readFiles(repo);
  const changed = [];
  for (const svc of listServices(repo)) {
    const dir = posixPath(join(repo, svc.dir));
    if (!existsSync(join(repo, svc.dir, "src"))) continue;
    const { edits, moved } = planInfraExtraction(ts, dir, files);
    if (!moved.length) continue;
    changed.push(svc.key);
    if (dryRun) continue;
    for (const [path, text] of edits) {
      // a file whose only declaration moved holds no code: it goes, unless something still imports it
      if (!path.includes("/src/infra/") && holdsNoCode(text) && unreferenced(files, path)) {
        if (existsSync(path)) unlinkSync(path);
        files.delete(path);
        continue;
      }
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
      files.set(path, text);
    }
  }
  return changed;
}

/** Services that still declare a cron job, bucket or secret outside src/infra (for --check). */
export function pendingInfraExtraction(repo) {
  return applyInfraExtraction(repo, { dryRun: true }).length;
}
