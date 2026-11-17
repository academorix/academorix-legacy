#!/usr/bin/env node
// Split @academorix/domain by folder (F25, ADR 0048 section 5, ADR 0051 decision 2).
//
//   node tools/scripts/codemods/move-domain.mjs [--map <file>] [--dry-run | --apply] [--json | --markdown]
//
// Reads a move map (default tools/scripts/data/domain-move-map.json): each top-level file of
// packages/academorix/domain/src and the folder it moves to. Default is --dry-run: it prints the plan and
// writes nothing. --apply runs `git mv` for every file, then writes every rewritten file.
//
// What it rewrites, and nothing else:
//   1. every relative specifier in a quoted string ("../ids", "./x.ts", import(), vi.mock(), require()),
//      in every tracked code file, resolved against the OLD tree and rebuilt from the file's NEW place;
//   2. `@academorix/domain/src/<path>` deep imports and `academorix/domain/src/<path>` repository paths in
//      any tracked text file (scripts, workers, READMEs, config), except the history folders listed in
//      `leaveAlone` (ADRs, plans, hand-overs keep the path they were written with);
//   3. `${DIR}/<file>` templates in a file that declares `const DIR = ".../domain/src"`;
//   4. the domain package's package.json `exports` and tsdown entries (src/ and dist/ forms);
//   5. bare `name.ts` mentions in the package's own AGENTS.md and README.md;
//   6. a managed block in each destination folder's README.md (created for a new folder), and a managed
//      folder table in the package README.md.
//
// The public import `@academorix/domain` must not change for any consumer, so `src/index.ts` is never
// moved and keeps one `export * from` per module: only its specifiers change. The plan proves that with
// a static count of the names each entry point exports before and after (the number lost must be zero),
// that every rewritten specifier resolves to the intended file, and that no specifier that resolved
// before resolves nowhere now. It also lists folder-to-folder imports and the cycles among them.
// Deterministic: sorted output, no clock, no random.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_DOMAIN = "packages/academorix/domain";
export const DEFAULT_LEAVE_ALONE = [
  "docs/adr/",
  "docs/plans/",
  ".claude/",
  "REMAINING-TASKS.md",
  "CHANGELOG.md",
];
export const README_BEGIN = "<!-- domain-split:begin -->";
export const README_END = "<!-- domain-split:end -->";
export const TABLE_BEGIN = "<!-- domain-split-folders:begin -->";
export const TABLE_END = "<!-- domain-split-folders:end -->";

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const MD = /\.(md|mdx)$/;
export const TEXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|json|jsonc|md|mdx|ya?ml|toml|sh|py|rs|css)$/;
const EXT = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".js",
  ".mjs",
  ".json",
  "/index.ts",
  "/index.tsx",
  "/index.js",
];
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The tracked file a specifier target resolves to, and how the specifier spelled it. */
export function resolveIn(set, target) {
  for (const e of EXT) if (set.has(target + e)) return { path: target + e, strip: e, add: "" };
  const js = /\.(m?js)$/.exec(target);
  if (js) {
    const ts = target.slice(0, -js[0].length) + ".ts";
    if (set.has(ts)) return { path: ts, strip: ".ts", add: js[0] };
  }
  return null;
}

/** The workspace a repository path belongs to, for the per-workspace counts. */
export function workspaceOf(path) {
  const parts = path.split("/");
  if (parts[0] === "packages" && parts.length > 2) return `${parts[0]}/${parts[1]}/${parts[2]}`;
  if (parts[0] === "apps" && parts.length > 1) return `${parts[0]}/${parts[1]}`;
  return parts.length > 1 ? parts[0] : "(repository root)";
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");

/** Static list of the names one entry file exports, following `export *` and `export … from`. */
export function exportedNames(entry, files, set) {
  const names = new Set();
  const seen = new Set();
  const unresolved = [];
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = files.get(file);
    if (text === undefined) return;
    const code = stripComments(text);
    // `export *` exposes every name of the target; the other forms only have to resolve.
    const follow = (spec, recurse) => {
      if (!spec.startsWith(".")) return;
      const hit = resolveIn(set, posix.normalize(posix.join(posix.dirname(file), spec)));
      if (!hit) unresolved.push(`${file}: ${spec}`);
      else if (recurse) visit(hit.path);
    };
    for (const m of code.matchAll(/export\s+\*\s+as\s+([\w$]+)\s+from\s+["']([^"']+)["']/g)) {
      names.add(m[1]);
      follow(m[2], false);
    }
    for (const m of code.matchAll(/export\s+\*\s+from\s+["']([^"']+)["']/g)) follow(m[1], true);
    for (const m of code.matchAll(
      /export\s+(?:type\s+)?\{([^}]*)\}(?:\s*from\s+["']([^"']+)["'])?/g,
    )) {
      for (const part of m[1].split(",")) {
        const item = part.trim().replace(/^type\s+/, "");
        if (!item) continue;
        const asName = /\bas\s+([\w$]+)$/.exec(item);
        names.add(asName ? asName[1] : item);
      }
      if (m[2]) follow(m[2], false);
    }
    const decl =
      /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:const\s+enum|const|let|var|function\*?|class|type|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm;
    for (const m of code.matchAll(decl)) names.add(m[1]);
    for (const m of code.matchAll(/^export\s+(?:const|let|var)\s+\{([^}]*)\}/gm))
      for (const part of m[1].split(",")) {
        const item = part.trim().split(":").pop().split("=")[0].trim();
        if (item) names.add(item);
      }
    if (/^export\s+default\b/m.test(code)) names.add("default");
  };
  visit(entry);
  return { names, unresolved };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Tarjan: the folder groups that import each other (size above one). */
function cycles(edges) {
  const nodes = [...new Set([...edges.keys(), ...[...edges.values()].flatMap((s) => [...s])])].sort(
    byCodePoint,
  );
  let index = 0;
  const idx = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const out = [];
  const strong = (v) => {
    idx.set(v, index);
    low.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of [...(edges.get(v) ?? [])].sort(byCodePoint)) {
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const group = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        group.push(w);
      } while (w !== v);
      if (group.length > 1) out.push(group.sort(byCodePoint));
    }
  };
  for (const n of nodes) if (!idx.has(n)) strong(n);
  return out.sort((a, b) => byCodePoint(a[0], b[0]));
}

const firstSentence = (note) => {
  const m = /^(.*?[.!?])(\s|$)/s.exec(note.replace(/\s+/g, " ").trim());
  return m ? m[1] : note.trim();
};

/**
 * Build the whole plan in memory.
 * @param {{ files: Map<string,string>, paths?: Iterable<string>, map: object, domain?: string }} input
 *   files: repository path to text for every tracked text file; paths: every tracked path (default: files).
 */
export function plan({ files, paths, map, domain = DEFAULT_DOMAIN }) {
  const src = `${domain}/src`;
  const problems = [];
  const leaveAlone = map.leaveAlone ?? DEFAULT_LEAVE_ALONE;
  const oldSet = new Set(paths ?? files.keys());
  for (const k of files.keys()) oldSet.add(k);

  // 1. The map.
  const moves = new Map();
  const taken = new Map();
  const relMoves = Object.entries(map.moves ?? {}).sort(([a], [b]) => byCodePoint(a, b));
  for (const [from, to] of relMoves) {
    const f = `${src}/${from}`;
    const t = `${src}/${to}`;
    if (!oldSet.has(f)) problems.push(`map: ${from} is not in ${src}`);
    if (from === "index.ts" || to === "index.ts" || to.endsWith("/index.ts"))
      problems.push(`map: ${from} -> ${to}: index files do not move and are not move targets`);
    if (posix.extname(from) !== posix.extname(to))
      problems.push(`map: ${from} -> ${to}: the extension must stay`);
    if (taken.has(t)) problems.push(`map: ${to} is the target of both ${taken.get(t)} and ${from}`);
    taken.set(t, from);
    if (oldSet.has(t) && !(to in map.moves))
      problems.push(`map: ${from} -> ${to}: the target file already exists`);
    moves.set(f, t);
  }
  const mapPath = (p) => moves.get(p) ?? p;
  const newSet = new Set([...oldSet].map(mapPath));
  const folders = map.folders ?? {};
  const destFolders = new Set(relMoves.map(([, to]) => posix.dirname(to)));
  for (const d of [...destFolders].sort(byCodePoint)) {
    const hasReadme = oldSet.has(`${src}/${d}/README.md`);
    if (!hasReadme && !(folders[d] && folders[d].note))
      problems.push(`map: new folder ${d} has no entry (title and note) in "folders"`);
  }

  // 2. Rewrite the files.
  const out = new Map(); // new path -> new text (only changed or created)
  const counts = new Map(); // new path -> specifiers changed
  const review = [];
  const skippedStale = [];
  const rewrites = []; // { file (new), spec, newSpec, target (new path) }
  const fromAlt = [...moves.keys()]
    .map((p) => p.slice(src.length + 1))
    .sort((a, b) => b.length - a.length || byCodePoint(a, b));
  const bareAlt = new Map(relMoves.filter(([f]) => !f.includes("/")));
  const repoPathRe = /(@?academorix\/domain\/src\/)((?:[\w.-]+\/)*[\w.-]*\w)/g;
  const dirConstRe = /\bconst\s+(\w+)\s*=\s*["'`][^"'`]*academorix\/domain\/src["'`]/g;
  const mentionsRe = /academorix\/domain\/src(?![\w/.-])/;

  for (const oldFile of [...files.keys()].sort(byCodePoint)) {
    const text = files.get(oldFile);
    const newFile = mapPath(oldFile);
    if (!TEXT.test(oldFile)) continue;
    const left = leaveAlone.some((p) => (p.endsWith("/") ? oldFile.startsWith(p) : oldFile === p));
    let next = text;
    let n = 0;
    const bump = (k = 1) => {
      n += k;
    };
    const oldDir = posix.dirname(oldFile);
    const newDir = posix.dirname(newFile);

    const fixRelative = (spec) => {
      if (spec.includes("${")) return spec;
      const cut = spec.search(/[#?]/);
      const pathPart = cut === -1 ? spec : spec.slice(0, cut);
      const tail = cut === -1 ? "" : spec.slice(cut);
      const target = posix.normalize(posix.join(oldDir, pathPart));
      if (target.startsWith("..")) return spec;
      const hit = resolveIn(oldSet, target);
      if (!hit) return spec;
      const newHit = mapPath(hit.path);
      if (newHit === hit.path && newDir === oldDir) return spec;
      const newTarget = newHit.slice(0, newHit.length - hit.strip.length) + hit.add;
      let rel = posix.relative(newDir, newTarget);
      if (rel === "") rel = ".";
      if (!rel.startsWith(".")) rel = `./${rel}`;
      if (pathPart.endsWith("/") && hit.strip === "/index.ts") rel += "/";
      const result = rel + tail;
      if (result === spec) return spec;
      bump();
      rewrites.push({ file: newFile, spec, newSpec: result, target: newHit });
      return result;
    };

    if (!left) {
      if (CODE.test(oldFile)) {
        next = next.replace(/(["'`])(\.{1,2}\/[^"'`\n\\]*)\1/g, (m, q, spec) => {
          const fixed = fixRelative(spec);
          return fixed === spec ? m : `${q}${fixed}${q}`;
        });
      } else if (MD.test(oldFile)) {
        next = next
          .replace(/\]\((\.{1,2}\/[^)\s]+)\)/g, (m, s) => {
            const fixed = fixRelative(s);
            return fixed === s ? m : `](${fixed})`;
          })
          .replace(/`(\.{1,2}\/[^`\s]+)`/g, (m, s) => {
            const fixed = fixRelative(s);
            return fixed === s ? m : `\`${fixed}\``;
          });
      }
      // Repository paths and deep imports.
      next = next.replace(repoPathRe, (m, prefix, sub) => {
        const p = `${src}/${sub}`;
        let target = null;
        if (moves.has(p)) target = moves.get(p);
        else {
          const hit = resolveIn(oldSet, p);
          if (hit && hit.strip !== "" && moves.has(hit.path))
            target = moves.get(hit.path).slice(0, -hit.strip.length);
        }
        if (!target) return m;
        bump();
        return prefix + target.slice(src.length + 1);
      });
      // `${DIR}/file.ts` templates.
      for (const dm of next.matchAll(dirConstRe)) {
        const re = new RegExp(
          "\\$\\{" + escapeRe(dm[1]) + "\\}/(" + fromAlt.map(escapeRe).join("|") + ")(?![\\w-])",
          "g",
        );
        next = next.replace(re, (m, sub) => {
          bump();
          return `\${${dm[1]}}/${moves.get(`${src}/${sub}`).slice(src.length + 1)}`;
        });
      }
      // The domain package's own metadata and notes.
      if (oldFile === `${domain}/package.json` || oldFile === `${domain}/tsdown.config.ts`) {
        next = next.replace(/(["'])((?:\.\/)?)(src|dist)\/([^"']+)\1/g, (m, q, dot, kind, rest) => {
          let base = rest;
          if (kind === "dist") base = rest.replace(/\.(d\.mts|mjs|d\.ts|js)$/, "");
          const want = kind === "src" ? base : `${base}.ts`;
          const to = moves.get(`${src}/${want}`);
          if (!to) return m;
          const rel = to.slice(src.length + 1);
          bump();
          const newRest = kind === "src" ? rel : rest.replace(base, rel.replace(/\.ts$/, ""));
          return `${q}${dot}${kind}/${newRest}${q}`;
        });
      }
      if (oldFile === `${domain}/AGENTS.md` || oldFile === `${domain}/README.md`) {
        next = next.replace(/`([\w-]+(?:\.test)?\.ts)`/g, (m, name) => {
          const to = bareAlt.get(name);
          if (!to) return m;
          bump();
          return `\`${to}\``;
        });
      }
    } else {
      // History files keep the path they were written with; count the ones that name an old path.
      for (const m of text.matchAll(repoPathRe))
        if (moves.has(`${src}/${m[2]}`)) {
          skippedStale.push(oldFile);
          break;
        }
    }

    // Anything that still mentions the bare source directory needs a human.
    if (!left && mentionsRe.test(next)) {
      const lines = next.split("\n");
      lines.forEach((line, i) => {
        if (mentionsRe.test(line) && !new RegExp(dirConstRe.source).test(line))
          review.push({ file: newFile, line: i + 1, text: line.trim().slice(0, 160) });
      });
    }
    if (next !== text || newFile !== oldFile) {
      if (next !== text) counts.set(newFile, n);
      out.set(newFile, next);
    }
  }

  // 3. READMEs: a managed block per destination folder and the folder table.
  const byDest = new Map();
  for (const [, to] of relMoves) {
    const d = posix.dirname(to);
    if (!byDest.has(d)) byDest.set(d, []);
    byDest.get(d).push(posix.basename(to));
  }
  const blockFor = (names) => {
    const rules = names.filter((n) => !n.endsWith(".test.ts")).sort(byCodePoint);
    const tests = names.filter((n) => n.endsWith(".test.ts")).sort(byCodePoint);
    const lines = [
      README_BEGIN,
      "Moved here from the top of `src/` (F25, ADR 0048 section 5):",
      "",
    ];
    if (rules.length) lines.push(`- Rules: ${rules.map((n) => `\`${n}\``).join(", ")}`);
    if (tests.length) lines.push(`- Tests: ${tests.map((n) => `\`${n}\``).join(", ")}`);
    lines.push(README_END);
    return lines.join("\n");
  };
  for (const [d, names] of [...byDest].sort(([a], [b]) => byCodePoint(a, b))) {
    const path = `${src}/${d}/README.md`;
    const block = blockFor(names);
    let text = out.get(path) ?? files.get(path);
    if (text === undefined) {
      const f = folders[d] ?? { title: d, note: "" };
      text = `# ${f.title}\n\n${f.note.trim()}\n\n${block}\n`;
    } else if (text.includes(README_BEGIN)) {
      text = text.replace(
        new RegExp(`${escapeRe(README_BEGIN)}[\\s\\S]*?${escapeRe(README_END)}`),
        () => block,
      );
    } else text = `${text.replace(/\s+$/, "")}\n\n${block}\n`;
    if (text !== files.get(path)) out.set(path, text);
  }
  {
    const readme = `${domain}/README.md`;
    const base = out.get(readme) ?? files.get(readme);
    if (base !== undefined && Object.keys(folders).length) {
      const rows = [
        TABLE_BEGIN,
        "## Folders under `src/` that hold the former top-level files",
        "",
        "| Folder | Holds |",
        "| --- | --- |",
        ...Object.entries(folders)
          .sort(([a], [b]) => byCodePoint(a, b))
          .map(([d, f]) => `| \`${d}/\` | ${firstSentence(f.note ?? "")} |`),
        TABLE_END,
      ].join("\n");
      const next = base.includes(TABLE_BEGIN)
        ? base.replace(
            new RegExp(`${escapeRe(TABLE_BEGIN)}[\\s\\S]*?${escapeRe(TABLE_END)}`),
            () => rows,
          )
        : `${base.replace(/\s+$/, "")}\n\n${rows}\n`;
      if (next !== files.get(readme)) out.set(readme, next);
    }
  }

  // 4. The new tree in memory, for the proofs.
  const newFiles = new Map();
  for (const [p, t] of files) {
    const np = mapPath(p);
    newFiles.set(np, out.get(np) ?? t);
  }
  for (const [p, t] of out) newFiles.set(p, t);
  for (const p of newFiles.keys()) newSet.add(p);

  // 4a. Exported names per entry point.
  const entries = new Set([`${src}/index.ts`]);
  try {
    const pkg = JSON.parse(files.get(`${domain}/package.json`) ?? "{}");
    for (const v of Object.values(pkg.exports ?? {})) {
      const t = v && typeof v === "object" ? v["academorix-source"] : null;
      if (typeof t === "string") entries.add(posix.join(domain, t));
    }
  } catch {
    problems.push(`${domain}/package.json is not valid JSON`);
  }
  const lostNames = [];
  const addedNames = [];
  const entryReport = [];
  const exportUnresolved = [];
  for (const e of [...entries].sort(byCodePoint)) {
    const before = exportedNames(e, files, oldSet);
    const after = exportedNames(mapPath(e), newFiles, newSet);
    for (const n of before.names) if (!after.names.has(n)) lostNames.push(`${e}: ${n}`);
    for (const n of after.names) if (!before.names.has(n)) addedNames.push(`${e}: ${n}`);
    if (after.unresolved.length > before.unresolved.length)
      exportUnresolved.push(...after.unresolved);
    entryReport.push({ entry: e, before: before.names.size, after: after.names.size });
  }

  // 4b. Specifiers: the ones I wrote must resolve to the intended file; none may be newly broken.
  const wrong = [];
  for (const r of rewrites) {
    const t = posix.normalize(posix.join(posix.dirname(r.file), r.newSpec.split(/[#?]/)[0]));
    const hit = resolveIn(newSet, t);
    if (!hit || hit.path !== r.target) wrong.push(`${r.file}: ${r.spec} -> ${r.newSpec}`);
  }
  const broken = [];
  const inverse = new Map([...moves].map(([from, to]) => [to, from]));
  const specRe = /(["'`])(\.{1,2}\/[^"'`\n\\]*)\1/g;
  for (const [np, text] of [...newFiles].sort(([a], [b]) => byCodePoint(a, b))) {
    if (!CODE.test(np)) continue;
    const op = inverse.get(np) ?? np;
    const oldText = files.get(op);
    if (oldText === undefined || text === oldText) continue;
    const oldUnresolved = new Set();
    for (const o of oldText.matchAll(specRe)) {
      const t = posix.normalize(posix.join(posix.dirname(op), o[2].split(/[#?]/)[0]));
      if (!resolveIn(oldSet, t)) oldUnresolved.add(o[2]);
    }
    for (const m of text.matchAll(specRe)) {
      const spec = m[2];
      if (spec.includes("${")) continue;
      const hit = resolveIn(
        newSet,
        posix.normalize(posix.join(posix.dirname(np), spec.split(/[#?]/)[0])),
      );
      if (hit) continue;
      if (!oldUnresolved.has(spec)) broken.push(`${np}: ${spec}`);
    }
  }

  // 5. Folder graph (non-test files under src, in the new tree).
  const folderOf = (p) => {
    const rel = p.slice(src.length + 1);
    return rel.includes("/") ? rel.split("/")[0] : "(root)";
  };
  const edges = new Map();
  const edgeCount = new Map();
  for (const [np, text] of newFiles) {
    if (!np.startsWith(`${src}/`) || !CODE.test(np) || /\.test\.|\/fixtures\//.test(np)) continue;
    if (np === `${src}/index.ts`) continue;
    for (const m of text.matchAll(specRe)) {
      const hit = resolveIn(newSet, posix.normalize(posix.join(posix.dirname(np), m[2])));
      if (!hit || !hit.path.startsWith(`${src}/`)) continue;
      const a = folderOf(np);
      const b = folderOf(hit.path);
      if (a === b) continue;
      if (!edges.has(a)) edges.set(a, new Set());
      edges.get(a).add(b);
      edgeCount.set(`${a} -> ${b}`, (edgeCount.get(`${a} -> ${b}`) ?? 0) + 1);
    }
  }

  // 6. Summary.
  const byWorkspace = new Map();
  for (const [p, n] of counts) {
    const w = workspaceOf(p);
    const cur = byWorkspace.get(w) ?? { files: 0, specifiers: 0 };
    cur.files += 1;
    cur.specifiers += n;
    byWorkspace.set(w, cur);
  }
  const perFolder = new Map();
  for (const [, to] of relMoves)
    perFolder.set(posix.dirname(to), (perFolder.get(posix.dirname(to)) ?? 0) + 1);
  const stay = new Set((map.stay ?? []).map((f) => `${src}/${f}`));
  const unmapped = [...oldSet]
    .filter(
      (p) =>
        p.startsWith(`${src}/`) &&
        !p.slice(src.length + 1).includes("/") &&
        p !== `${src}/index.ts`,
    )
    .filter((p) => !moves.has(p) && !stay.has(p))
    .sort(byCodePoint);

  return {
    problems,
    moves: [...moves].map(([from, to]) => ({ from, to })),
    writes: out,
    rewritten: [...counts]
      .map(([path, specifiers]) => ({ path, specifiers }))
      .sort((a, b) => byCodePoint(a.path, b.path)),
    byWorkspace: [...byWorkspace]
      .map(([workspace, v]) => ({ workspace, ...v }))
      .sort((a, b) => byCodePoint(a.workspace, b.workspace)),
    perFolder: [...perFolder]
      .map(([folder, count]) => ({ folder, files: count }))
      .sort((a, b) => byCodePoint(a.folder, b.folder)),
    entries: entryReport,
    lostNames: lostNames.sort(byCodePoint),
    addedNames: addedNames.sort(byCodePoint),
    exportUnresolved: [...new Set(exportUnresolved)].sort(byCodePoint),
    wrongSpecifiers: wrong.sort(byCodePoint),
    brokenSpecifiers: broken.sort(byCodePoint),
    needsReview: review.sort((a, b) => byCodePoint(a.file, b.file) || a.line - b.line),
    leftAlone: [...new Set(skippedStale)].sort(byCodePoint),
    unmapped,
    folderEdges: [...edgeCount]
      .map(([edge, count]) => ({ edge, count }))
      .sort((a, b) => byCodePoint(a.edge, b.edge)),
    folderCycles: cycles(edges),
  };
}

/** The proofs a plan must pass before --apply. */
export function blockers(p) {
  return [
    ...p.problems,
    ...p.lostNames.map((n) => `name no longer exported: ${n}`),
    ...p.exportUnresolved.map((n) => `export specifier does not resolve: ${n}`),
    ...p.wrongSpecifiers.map((n) => `specifier rewritten to the wrong file: ${n}`),
    ...p.brokenSpecifiers.map((n) => `specifier broken by the move: ${n}`),
  ];
}

/** Plain-text report. */
export function format(p, { markdown = false } = {}) {
  const h = (t) => (markdown ? `\n### ${t}\n` : `\n${t}`);
  const lines = [];
  lines.push(`files moved: ${p.moves.length}`);
  lines.push(
    `files rewritten: ${p.rewritten.length} (${p.rewritten.reduce((a, r) => a + r.specifiers, 0)} specifiers and paths)`,
  );
  lines.push(`names that would stop being exported: ${p.lostNames.length}`);
  lines.push(`names added to an entry point: ${p.addedNames.length}`);
  lines.push(`specifiers rewritten to the wrong file: ${p.wrongSpecifiers.length}`);
  lines.push(`specifiers broken by the move: ${p.brokenSpecifiers.length}`);
  lines.push(`problems in the map: ${p.problems.length}`);
  lines.push(h("Entry points (names exported before and after)"));
  for (const e of p.entries) lines.push(`- ${e.entry}: ${e.before} -> ${e.after}`);
  lines.push(h("Files per destination folder"));
  for (const f of p.perFolder) lines.push(`- ${f.folder}/: ${f.files}`);
  lines.push(h("Rewritten per workspace"));
  for (const w of p.byWorkspace)
    lines.push(`- ${w.workspace}: ${w.files} files, ${w.specifiers} specifiers`);
  lines.push(h("Folder imports and cycles (non-test files, after the move)"));
  lines.push(`- distinct folder-to-folder imports: ${p.folderEdges.length}`);
  lines.push(`- groups of folders that import each other: ${p.folderCycles.length}`);
  for (const c of p.folderCycles) lines.push(`  - ${c.length} folders: ${c.join(", ")}`);
  const coreOut = p.folderEdges.filter((e) => e.edge.startsWith("core -> "));
  lines.push(
    `- folders that core imports from: ${coreOut.map((e) => `${e.edge.slice(8)} (${e.count})`).join(", ") || "none"}`,
  );
  lines.push(h("Needs a human (a path built from the bare source folder)"));
  if (!p.needsReview.length) lines.push("- none");
  for (const r of p.needsReview) lines.push(`- ${r.file}:${r.line}: ${r.text}`);
  lines.push(h("Left alone on purpose (history documents that still name an old path)"));
  lines.push(`- ${p.leftAlone.length} file(s)`);
  if (p.unmapped.length) {
    lines.push(h("Top-level files not in the map (added since the map was made)"));
    for (const u of p.unmapped) lines.push(`- ${u}`);
  }
  const bl = blockers(p);
  if (bl.length) {
    lines.push(h("Blockers"));
    for (const b of bl) lines.push(`- ${b}`);
  }
  return lines.join("\n");
}

// ---- command line ---------------------------------------------------------------------------------------

function loadRepo(root) {
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const paths = git("ls-files", "-z").split("\0").filter(Boolean);
  const files = new Map();
  for (const p of paths) {
    if (!TEXT.test(p) || /(^|\/)(pnpm-lock\.yaml|package-lock\.json)$/.test(p)) continue;
    try {
      const abs = join(root, p);
      if (statSync(abs).size > 3_000_000) continue;
      files.set(p, readFileSync(abs, "utf8"));
    } catch {
      // deleted in the working tree: not part of the plan
    }
  }
  return { paths: paths.filter((p) => existsSync(join(root, p))), files, git };
}

export function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? null : argv[i + 1];
  };
  const mapFile = resolve(root, arg("--map") ?? "tools/scripts/data/domain-move-map.json");
  const apply = argv.includes("--apply");
  const map = JSON.parse(readFileSync(mapFile, "utf8"));
  const domain = map.domain ?? DEFAULT_DOMAIN;
  const repo = loadRepo(root);
  const p = plan({ files: repo.files, paths: repo.paths, map, domain });
  const bl = blockers(p);
  if (argv.includes("--json")) {
    console.log(JSON.stringify({ ...p, writes: [...p.writes.keys()].sort(byCodePoint) }, null, 2));
  } else
    console.log(
      `${apply ? "applying" : "dry run (nothing written)"}\n${format(p, { markdown: argv.includes("--markdown") })}`,
    );
  if (!apply) return bl.length ? 1 : 0;
  if (bl.length) {
    console.error("not applying: the plan has blockers");
    return 1;
  }
  for (const m of p.moves) {
    mkdirSync(join(root, posix.dirname(m.to)), { recursive: true });
    repo.git("mv", m.from, m.to);
  }
  for (const [path, text] of [...p.writes].sort(([a], [b]) => byCodePoint(a, b))) {
    mkdirSync(join(root, posix.dirname(path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  console.log(`moved ${p.moves.length} file(s), wrote ${p.writes.size} file(s)`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main(process.argv.slice(2)));
