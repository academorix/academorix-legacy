// Academorix file contract:
// Purpose: plans and applies a reviewed module map: moves whole files, rewrites every relative import, re-export, dynamic import() and vi.mock specifier that the move changes, and adds the contract header where it is missing.
// Boundary: whole-file moves only (splitting one file into several is a separate tool); the planner never writes, apply() writes only inside the allowed roots, and a file in a protected path is reported, never edited.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md (section 5: no behaviour change, by script, one service per commit)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const toolRepo = resolve(here, "../../../../../../..");
const ts = createRequire(join(toolRepo, "apps/academorix/journeys/package.json"))("typescript");

const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const RESOLVE_EXT = [".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".js", ".jsx", ".json"];
const SKIP_DIRS = new Set([
  "node_modules",
  "encore.gen",
  ".encore",
  "dist",
  ".turbo",
  ".next",
  ".expo",
  ".open-next",
  ".git",
  ".source",
  ".wrangler",
]);
const MOCK_CALL =
  /\bvi\.(?:mock|doMock|unmock|doUnmock|importActual|importMock|hoisted)\s*\(\s*(["'])(\.[^"']*)\1/g;
export const HEADER_MARK = "file contract:";
/** Root files of a unit that belong to the unit standard, not to a module map. */
const UNIT_ROOT_DOCS =
  /^(README\.md|AGENTS\.md|CHANGELOG\.md|package\.json|tsconfig\.json|turbo\.jsonc|runway\.yaml|figentra\.yaml|\.gitignore)$/;

/** Whether a path is covered by a keep pattern of a map: `dir/**` keeps a whole folder, anything else must match exactly. */
export function matchesKeep(rel, patterns = []) {
  return patterns.some((p) => (p.endsWith("/**") ? rel.startsWith(p.slice(0, -2)) : rel === p));
}

/** Every file of a unit relative to it (all kinds), without vendored or generated folders. */
export function unitFiles(unitDir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (SKIP_DIRS.has(name)) continue;
      const p = join(d, name);
      let info;
      try {
        info = statSync(p);
      } catch {
        continue;
      }
      if (info.isDirectory()) walk(p);
      else if (!p.endsWith(".tsbuildinfo")) out.push(posix(relative(unitDir, p))); // a build artefact is not a unit file
    }
  };
  walk(unitDir);
  return out;
}

/** Paths outside services/: the lanes that own apps, packages, infra, CI, tests and tools are never edited; a reference found there is reported and needs a stub or a kept path. */
export const PROTECTED = ["apps/", "packages/", "infra/", "ci/", "tests/", "tools/", ".github/"];

const posix = (p) => p.split(sep).join("/");

/** Every code file under a directory (absolute paths), without vendored or generated folders. */
export function codeFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (SKIP_DIRS.has(name)) continue;
      const p = join(d, name);
      let info;
      try {
        info = statSync(p);
      } catch {
        continue;
      }
      if (info.isDirectory()) walk(p);
      else if (CODE.test(name)) out.push(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** In encore-gen's declaration files (service.declaration.ts, <name>.action.ts, <name>.query.ts), hand-written files are named by `from: "./x"` and `file: "./x"` strings; they are specifiers too. */
const DECLARATION_PATHS = /\b(?:from|file):\s*(["'])(\.[^"']*)\1/g;

/** The module specifiers of a source file that start with a dot, with the offset and length of the text inside the quotes. */
export function relativeSpecifiers(text) {
  const found = [];
  for (const f of ts.preProcessFile(text, true, true).importedFiles) {
    if (f.fileName.startsWith("."))
      found.push({ spec: f.fileName, start: f.pos + 1, length: f.fileName.length });
  }
  const patterns = /\bdefine(?:Service|Action|Query)\(/.test(text)
    ? [MOCK_CALL, DECLARATION_PATHS]
    : [MOCK_CALL];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const start = m.index + m[0].lastIndexOf(m[2]);
      found.push({ spec: m[2], start, length: m[2].length });
    }
  }
  return found;
}

/** The file that a base path (no extension needed) names: the path itself, with a code extension, or its folder index. */
export function resolveFromBase(base) {
  const tries = [
    base,
    ...RESOLVE_EXT.map((e) => base + e),
    ...RESOLVE_EXT.map((e) => join(base, `index${e}`)),
  ];
  for (const t of tries) {
    try {
      if (statSync(t).isFile()) return t;
    } catch {
      /* not there */
    }
  }
  return undefined;
}

/** The file a relative specifier points at from `fromFile`, or undefined when nothing exists there. */
export function resolveSpecifier(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec);
  const tries = [
    base,
    ...RESOLVE_EXT.map((e) => base + e),
    ...RESOLVE_EXT.map((e) => join(base, `index${e}`)),
  ];
  for (const t of tries) {
    try {
      if (statSync(t).isFile()) return t;
    } catch {
      /* not there */
    }
  }
  return undefined;
}

/**
 * The specifier to write from `fromFile` to `target`, in the style of the old one: an extension only if the old one had a code extension, and no `/index` when the old
 * specifier reached an index file through its folder name.
 */
export function specifierFor(fromFile, target, oldSpec, oldTarget) {
  let rel = posix(relative(dirname(fromFile), target));
  if (!/^\.\.?\//.test(rel)) rel = `./${rel}`;
  const oldHadExt = CODE.test(oldSpec);
  if (!oldHadExt) rel = rel.replace(/\.(?:[cm]?tsx?|[cm]?jsx?)$/, "");
  const viaFolder =
    oldTarget &&
    /^index\.[^.]+$/.test(basename(oldTarget)) &&
    !/(^|\/)index(\.\w+)?$/.test(oldSpec);
  if (viaFolder) rel = rel.replace(/\/index$/, "");
  return rel;
}

/**
 * Validates a module map against the files it names and returns the absolute move table.
 * @param unitDir - absolute folder of the service (or app).
 * @param map - `{ moves: [{ from, to, purpose? }], keep: [relative paths] }`, paths relative to unitDir.
 * @throws with every problem listed when a file is unmapped, mapped twice, collides, leaves the unit or a source is missing.
 */
export function validateMap(unitDir, map) {
  const problems = [];
  const moves = new Map();
  const targets = new Map();
  const mapped = new Set();
  const sources = new Set((map.moves ?? []).map((e) => resolve(unitDir, e.from)));
  for (const entry of map.moves ?? []) {
    const from = resolve(unitDir, entry.from);
    const to = resolve(unitDir, entry.to);
    if (!existsSync(from)) problems.push(`missing source: ${entry.from}`);
    if (mapped.has(entry.from)) problems.push(`mapped twice: ${entry.from}`);
    mapped.add(entry.from);
    if (relative(unitDir, to).startsWith(".."))
      problems.push(`target leaves the unit: ${entry.to}`);
    if (targets.has(to))
      problems.push(`two files move to ${entry.to}: ${targets.get(to)} and ${entry.from}`);
    targets.set(to, entry.from);
    if (to !== from && existsSync(to) && !sources.has(to))
      problems.push(`target already exists: ${entry.to}`);
    if (to !== from) moves.set(from, { to, purpose: entry.purpose });
  }
  for (const k of map.keep ?? []) {
    if (mapped.has(k)) problems.push(`both moved and kept: ${k}`);
    mapped.add(k);
  }
  for (const rel of unitFiles(unitDir)) {
    if (!mapped.has(rel) && !UNIT_ROOT_DOCS.test(rel) && !matchesKeep(rel, map.keepPatterns))
      problems.push(`unmapped file: ${rel}`);
  }
  if (problems.length) throw new Error(`module map refused:\n  ${problems.join("\n  ")}`);
  return moves;
}

/**
 * The header a moved authored file gets when it has none. Facts only: what the file is called and where it sits; a `purpose` from the map replaces the generated sentence.
 * @param rel - path relative to the unit, after the move.
 * @param runtime - one of node, browser, worker, react-native, isomorphic.
 */
export function headerFor(rel, { purpose, runtime = "node" } = {}) {
  const name = rel
    .split("/")
    .pop()
    .replace(/\.[^.]+$/, "");
  const parts = rel.split("/");
  const where = parts.includes("modules")
    ? `the ${parts[parts.indexOf("modules") + 1]} module`
    : "this unit";
  return [
    "// Academorix file contract:",
    `// Purpose: ${purpose ?? `${name.replace(/[-.]/g, " ")}, part of ${where}.`}`,
    `// Boundary: what ${name} declares and nothing the rest of ${where} owns.`,
    `// Runtime: ${runtime}`,
    "// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md",
    "",
  ].join("\n");
}

const needsHeader = (rel) =>
  CODE.test(rel) && !/\.(test|spec)\.[cm]?[tj]sx?$/.test(rel) && !rel.endsWith(".d.ts");

/**
 * Old repo-relative paths of moved files that appear as strings in code under services/ (a test that expects `comms/messaging/api.ts`, a label built from a path).
 * An import cannot tell the script about these; each is an exact token, `services/<domain>/<service>/<path>` or `<domain>/<service>/<path>`, never part of a longer path.
 * @returns `[{ file, old, next, count }]`, one per file and path.
 */
export function findStringPaths({ repo, moves, servicesDir = join(repo, "services") }) {
  const table = [];
  for (const [from, { to }] of moves) {
    const old = posix(relative(servicesDir, from));
    table.push({ old, next: posix(relative(servicesDir, to)) });
  }
  const found = [];
  for (const file of codeFiles(servicesDir)) {
    const text = readFileSync(file, "utf8");
    for (const t of table) {
      if (!text.includes(t.old)) continue;
      const re = new RegExp(
        `(?<![\\w./-])(services/)?${t.old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w/-]|\\.[\\w])`,
        "g",
      );
      const count = [...text.matchAll(re)].length;
      if (count) found.push({ file, old: t.old, next: t.next, count });
    }
  }
  return found;
}

/** Rewrites the string paths found by findStringPaths (in the file's final location if it moved). */
export function applyStringPaths(found, finalPath = new Map()) {
  const byFile = new Map();
  for (const f of found) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
  for (const [file, list] of byFile) {
    const target = finalPath.get(file) ?? file;
    let text = readFileSync(target, "utf8");
    for (const f of list) {
      const re = new RegExp(
        `(?<![\\w./-])(services/)?${f.old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w/-]|\\.[\\w])`,
        "g",
      );
      text = text.replace(re, (_, prefix) => `${prefix ?? ""}${f.next}`);
    }
    writeFileSync(target, text);
  }
}

/**
 * Plans a move: which files move, which specifiers change in which files, and what cannot be done.
 * @param opts.repo - repository root; `opts.scan` - folders (relative to the repo) searched for importers; `opts.unit` - folder of the unit being moved.
 */
export function planMove({
  repo,
  unit,
  map,
  scan = ["services", "apps", "packages", "tools", "ci", "tests", "infra"],
  protectedPaths = PROTECTED,
  headers = true,
}) {
  const unitDir = resolve(repo, unit);
  const moves = validateMap(unitDir, map);
  const stubs = new Set((map.stubs ?? []).map((s) => resolve(unitDir, s)));
  for (const stub of stubs)
    if (!moves.has(stub))
      throw new Error(`stub for a file that does not move: ${posix(relative(unitDir, stub))}`);
  const newPath = (file) => moves.get(file)?.to ?? file;
  const edits = [];
  const blocked = [];
  const unresolved = [];
  const files = new Set(moves.keys());
  for (const root of scan) for (const f of codeFiles(join(repo, root))) files.add(f);
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const target = newPath(file);
    const changes = [];
    // Alias imports (`@/lib/x`) of an app resolve from the alias root, not from the importing file.
    for (const alias of map.aliases ?? []) {
      const aliasRoot = resolve(unitDir, alias.root ?? ".");
      if (relative(aliasRoot, file).startsWith("..")) continue;
      for (const f of ts.preProcessFile(text, true, true).importedFiles) {
        if (!f.fileName.startsWith(alias.prefix)) continue;
        const dest = resolveFromBase(join(aliasRoot, f.fileName.slice(alias.prefix.length)));
        if (!dest || !moves.has(dest)) continue;
        let next = alias.prefix + posix(relative(aliasRoot, newPath(dest)));
        if (!CODE.test(f.fileName)) next = next.replace(/\.(?:[cm]?tsx?|[cm]?jsx?)$/, "");
        if (/^index\.[^.]+$/.test(basename(dest)) && !/(^|\/)index(\.\w+)?$/.test(f.fileName))
          next = next.replace(/\/index$/, "");
        if (next !== f.fileName)
          changes.push({ spec: f.fileName, start: f.pos + 1, length: f.fileName.length, next });
      }
    }
    for (const s of relativeSpecifiers(text)) {
      const dest = resolveSpecifier(file, s.spec);
      if (!dest) {
        if (moves.has(file)) unresolved.push({ file: posix(relative(repo, file)), spec: s.spec });
        continue;
      }
      // Only a specifier whose importer or target moves can change; never normalise one that stays valid as it is.
      if (!moves.has(file) && !moves.has(dest)) continue;
      const next = specifierFor(target, newPath(dest), s.spec, dest);
      if (next !== s.spec) changes.push({ ...s, next });
    }
    if (!changes.length) continue;
    const rel = posix(relative(repo, file));
    // A file inside the unit being moved is always editable: an app's own config imports its own folders.
    if (
      !moves.has(file) &&
      !rel.startsWith(`${unit}/`) &&
      protectedPaths.some((p) => rel.startsWith(p))
    ) {
      // A thin re-export left at the old path keeps an outside reader working: nothing to edit there.
      const open = changes.filter((c) => !stubs.has(resolveSpecifier(file, c.spec)));
      if (open.length)
        blocked.push({ file: rel, specs: open.map((c) => `${c.spec} -> ${c.next}`) });
      continue;
    }
    edits.push({ file, changes });
  }
  const headerAdds = [];
  if (headers) {
    for (const [from, { to, purpose }] of moves) {
      const rel = posix(relative(unitDir, to));
      if (needsHeader(rel) && !readFileSync(from, "utf8").slice(0, 1500).includes(HEADER_MARK))
        headerAdds.push({ file: from, rel, purpose });
    }
  }
  const stringPaths = findStringPaths({ repo, moves });
  // A moved file that lists or resolves its own folder reads a different place afterwards; imports cannot fix that, a person must.
  const folderReaders = [...moves.keys()]
    .filter((f) =>
      /\breaddirSync\b|\b__dirname\b|\bimport\.meta\.(?:url|dirname)\b/.test(
        readFileSync(f, "utf8"),
      ),
    )
    .map((f) => posix(relative(repo, f)));
  return {
    unitDir,
    stringPaths,
    folderReaders,
    moves: [...moves].map(([from, v]) => ({ from, to: v.to })),
    edits,
    blocked,
    unresolved,
    headerAdds,
    stubs: [...stubs].map((from) => ({ from, to: moves.get(from).to })),
    summary: {
      moved: moves.size,
      filesEdited: new Set([...edits.map((e) => e.file), ...headerAdds.map((h) => h.file)]).size,
      specifiersRewritten: edits.reduce((n, e) => n + e.changes.length, 0),
      headersAdded: headerAdds.length,
      stubsLeft: stubs.size,
      blockedReferences: blocked.length,
      unresolvedInMovedFiles: unresolved.length,
      stringPaths: stringPaths.reduce((n, f) => n + f.count, 0),
      folderReaders: folderReaders.length,
    },
  };
}

function rewrite(text, changes) {
  let out = text;
  for (const c of [...changes].sort((a, b) => b.start - a.start))
    out = out.slice(0, c.start) + c.next + out.slice(c.start + c.length);
  return out;
}

/** Applies a plan: moves the files (git mv inside a repository), rewrites the specifiers, adds the headers. */
export function applyPlan(plan, { repo, git = true } = {}) {
  const editOf = new Map(plan.edits.map((e) => [e.file, e.changes]));
  const headerOf = new Map(plan.headerAdds.map((h) => [h.file, h]));
  const dest = new Map(plan.moves.map((m) => [m.from, m.to]));
  const texts = new Map();
  for (const file of new Set([...editOf.keys(), ...headerOf.keys()])) {
    let text = rewrite(readFileSync(file, "utf8"), editOf.get(file) ?? []);
    const h = headerOf.get(file);
    if (h && !text.startsWith("#!")) text = `${headerFor(h.rel, { purpose: h.purpose })}${text}`;
    texts.set(file, text);
  }
  for (const m of plan.moves) {
    mkdirSync(dirname(m.to), { recursive: true });
    if (git)
      execFileSync("git", ["mv", relative(repo, m.from), relative(repo, m.to)], { cwd: repo });
    else renameSync(m.from, m.to);
  }
  for (const [file, text] of texts) writeFileSync(dest.get(file) ?? file, text);
  for (const stub of plan.stubs ?? []) {
    const spec = specifierFor(stub.from, stub.to, "./x", undefined);
    const hasDefault = /^\s*export\s+default\b/m.test(readFileSync(stub.to, "utf8"));
    writeFileSync(
      stub.from,
      `// Academorix file contract:\n// Purpose: keeps the old path of ${basename(stub.to)} working for a reader that another lane owns; delete it when that reader moves.\n// Boundary: re-exports only, no code.\n// Runtime: node\n// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md\nexport * from "${spec}";\n${hasDefault ? `export { default } from "${spec}";\n` : ""}`,
    );
  }
}

/** After apply: every relative specifier in the files that changed resolves to a file that exists. */
export function verifyResolves(repo, files) {
  const broken = [];
  for (const file of files) {
    for (const s of relativeSpecifiers(readFileSync(file, "utf8"))) {
      if (!resolveSpecifier(file, s.spec)) broken.push(`${posix(relative(repo, file))}: ${s.spec}`);
    }
  }
  return broken;
}
