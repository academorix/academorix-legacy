// Academorix file contract:
// Purpose: carries a development range (`from`..`to`, base layout) onto a restructured tree (`onto`): every file the range changed goes to the place the restructure gave it (the move map is git's rename detection from `from` to `onto`, a same-named pair across units re-paired inside the file's own unit, with a same-name fallback below its similarity; a new file goes where its folder's files went), the base and development's side are first re-pointed into the restructured layout (relative specifiers; paths named from the module's folder or a root it climbs to: file and folder URLs, the climb to the repository root, joined paths, registry strings; repo paths of moved files and of folders that moved as a whole), then merged three-way: line by line, a JSON file key by key (a key the restructure deleted stays deleted), a file its tool writes whole (the pnpm lockfile) kept for regeneration; where both sides changed the same lines development's side wins and the spot is recorded; then the move rewriter runs again over every line the restructured file did not hold, the record's edits (what no move map derives) are made, every line the transplant brought is re-checked for a stale path of any of those kinds, each carried file is proved to hold development's lines, and a line development removed that the restructure had moved into a file it made is listed.
// Boundary: writes only the work tree of the repository it runs in, which must be clean and at `onto`; reads blobs with git; never stages, commits or deletes outside the files the range and the record name; a run on a tree that already holds the range writes nothing (idempotent).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands) and apps/academorix/docs/src/internal/standards/repo-layout.md (section 4)
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  literalRefs,
  relativeRef,
  rootRefs,
  urlRefs,
  withoutOverlaps,
} from "./apps-apply.function.mjs";
import {
  applyRecord,
  applyTextEdit,
  checkRecordPath,
  conflictParts,
  editKind,
  stepEdits,
} from "./replay-record.function.mjs";
import { isPinnedFingerprint } from "./gitleaks-fingerprint.function.mjs";
import { frozenRecordKind } from "./migration-record.function.mjs";
import { relativeSpecifiers, resolveSpecifier, specifierFor } from "./move-engine.function.mjs";

/** The repository the CLI runs from: its TypeScript parses, its oxfmt formats (the tree carried into may have no install). */
const toolRepo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const ts = createRequire(join(toolRepo, "apps/e2e/package.json"))("typescript");

const git = (repoRoot, args, input) =>
  execFileSync("git", args, {
    cwd: repoRoot,
    input,
    maxBuffer: 1 << 30,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
  });

const gitText = (repoRoot, ...args) => git(repoRoot, args).toString("utf8");

/** The paths of a tree, as a set. */
export function treeFiles(repoRoot, ref) {
  return new Set(
    gitText(repoRoot, "ls-tree", "-r", "--name-only", "-z", ref).split("\0").filter(Boolean),
  );
}

/** The blob of `path` at `ref`, or null when the tree does not hold it. */
export function blobAt(repoRoot, ref, path) {
  try {
    return git(repoRoot, ["cat-file", "blob", `${ref}:${path}`]);
  } catch {
    return null;
  }
}

/** The file mode of `path` at `ref` ("100644", "100755", …), or null. */
export function modeAt(repoRoot, ref, path) {
  const out = gitText(repoRoot, "ls-tree", ref, "--", path).trim();
  return out ? out.split(/\s+/)[0] : null;
}

/**
 * Parses `git diff --name-status -z` output into entries. Renames give `{ status: "R", from, to, score }`, the rest
 * `{ status, path }`.
 */
export function parseNameStatus(out) {
  const parts = out.split("\0");
  const entries = [];
  for (let i = 0; i < parts.length - 1;) {
    const st = parts[i];
    if (st === "") {
      i += 1;
      continue;
    }
    if (st.startsWith("R") || st.startsWith("C")) {
      entries.push({
        status: st[0],
        score: Number(st.slice(1)),
        from: parts[i + 1],
        to: parts[i + 2],
      });
      i += 3;
    } else {
      entries.push({ status: st[0], path: parts[i + 1] });
      i += 2;
    }
  }
  return entries;
}

/** True for a test file: `*.test.*` / `*.spec.*`, or a file under a `__tests__/` or `test/` folder. */
export const isTest = (path) =>
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) || /(^|\/)(__tests__|tests?)\//.test(path);

/**
 * The move map of a restructure: where each file of `fromRef` is in `ontoRef` (git rename detection, unlimited),
 * which files it deleted, and a placer for paths `fromRef` does not hold (a new file goes where the files of its
 * folder went: the folder's tests vote for a test, the rest for the rest; a folder with no vote asks its parent).
 * @returns {{ renamed: Map<string, string>, deleted: Set<string>, fromFiles: Set<string>, ontoFiles: Set<string>, place: (path: string) => { to: string | null, how: string, votes?: Record<string, number> } }}
 */
export function moveMap(repoRoot, fromRef, ontoRef) {
  const entries = parseNameStatus(
    gitText(
      repoRoot,
      "diff",
      "-M",
      "-l0",
      "--name-status",
      "-z",
      "--diff-filter=RD",
      fromRef,
      ontoRef,
    ),
  );
  const fromFiles = treeFiles(repoRoot, fromRef);
  const ontoFiles = treeFiles(repoRoot, ontoRef);
  const renamed = keepUnits(
    repairDuplicates(
      entries.filter((e) => e.status === "R"),
      blobIds(repoRoot, fromRef),
      blobIds(repoRoot, ontoRef),
    ),
    ontoFiles,
    (from, to) => lineShare(blobAt(repoRoot, fromRef, from), blobAt(repoRoot, ontoRef, to)),
  );
  const deleted = new Set();
  for (const e of entries) if (e.status === "D") deleted.add(e.path);
  const children = new Map();
  for (const f of fromFiles) {
    const d = posix.dirname(f);
    if (!children.has(d)) children.set(d, []);
    children.get(d).push(f);
  }
  const mapped = (f) => (renamed.has(f) ? renamed.get(f) : ontoFiles.has(f) ? f : null);
  // files the restructure added, by the first part of their name (`audit-publish.function.ts` -> `audit-publish`)
  const byStem = new Map();
  for (const f of ontoFiles) {
    if (fromFiles.has(f)) continue;
    const s = stem(f);
    if (!byStem.has(s)) byStem.set(s, []);
    byStem.get(s).push(f);
  }
  const place = (path) => {
    if (renamed.has(path)) return { to: renamed.get(path), how: "renamed" };
    if (ontoFiles.has(path)) return { to: path, how: "same" };
    if (deleted.has(path)) {
      // a move git's similarity missed (the restructure rewrote much of the file): a new file of the same name in the
      // unit the folder went to, either in that very folder or holding at least half of the old file's lines
      const folder = byFolder(path).to ?? path;
      const unit = unitOf(folder);
      const old = blobAt(repoRoot, fromRef, path);
      const near = (byStem.get(stem(path)) ?? [])
        .filter((c) => unitOf(c) === unit)
        .map((c) => ({
          c,
          there: posix.dirname(c) === posix.dirname(folder),
          share: lineShare(old, blobAt(repoRoot, ontoRef, c)),
        }))
        .filter((x) => x.there || x.share >= 0.5)
        .sort(
          (a, b) => Number(b.there) - Number(a.there) || b.share - a.share || (a.c < b.c ? -1 : 1),
        );
      if (near.length)
        return {
          to: near[0].c,
          how: near[0].there
            ? `same name where its folder went (${Math.round(near[0].share * 100)}% of its lines: below git's rename similarity)`
            : `same name in ${unit}, ${Math.round(near[0].share * 100)}% of its lines (below git's rename similarity)`,
        };
      return { to: null, how: "deleted by the restructure" };
    }
    return byFolder(path);
  };
  function byFolder(path) {
    const test = isTest(path);
    let dir = posix.dirname(path);
    let rest = posix.basename(path);
    for (;;) {
      const kids = children.get(dir) ?? [];
      const tally = (pick) => {
        const votes = {};
        for (const k of kids.filter(pick)) {
          const m = mapped(k);
          if (m === null) continue;
          // the folder this child's folder became: its new folder, less what the child's own path kept below `dir`
          const d = posix.dirname(m);
          votes[d] = (votes[d] ?? 0) + 1;
        }
        return votes;
      };
      let votes = tally((k) => isTest(k) === test);
      if (Object.keys(votes).length === 0) votes = tally(() => true);
      const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      if (ranked.length) return { to: posix.join(ranked[0][0], rest), how: "folder", votes };
      if (dir === "." || dir === "") return { to: path, how: "no folder vote: kept" };
      rest = posix.join(posix.basename(dir), rest);
      dir = posix.dirname(dir);
    }
  }
  return { renamed, deleted, fromFiles, ontoFiles, place };
}

/** The blob id of every file of a tree: path -> sha. */
export function blobIds(repoRoot, ref) {
  const ids = new Map();
  for (const row of gitText(repoRoot, "ls-tree", "-r", "-z", ref).split("\0")) {
    const m = /^\d+ blob ([0-9a-f]+)\t(.+)$/s.exec(row);
    if (m) ids.set(m[2], m[1]);
  }
  return ids;
}

/**
 * How alike two paths are: the parts they end with in common first (`cast/char-hana.webp`), then the other parts they
 * share (`mobile`).
 */
export function pathLikeness(a, b) {
  const x = a.split("/");
  const y = b.split("/");
  let tail = 0;
  while (tail < x.length && tail < y.length && x[x.length - 1 - tail] === y[y.length - 1 - tail])
    tail += 1;
  const rest = new Set(y.slice(0, y.length - tail));
  return tail * 100 + x.slice(0, x.length - tail).filter((s) => rest.has(s)).length;
}

/**
 * The renames of a diff as a map, with the renames of byte-identical files paired again: git pairs copies of one file
 * (the cast heads every app ships) with any of their new places, so `apps/mobile/assets/cast/x.webp` can come out as
 * the landing's copy. Within each group of identical old files whose new places are identical too, each old file takes
 * the new place most like its own path (`pathLikeness`, best pair first).
 * @param {{ from: string, to: string }[]} renames
 * @param {Map<string, string>} fromIds  old path -> blob id
 * @param {Map<string, string>} ontoIds  new path -> blob id
 */
export function repairDuplicates(renames, fromIds, ontoIds) {
  const renamed = new Map(renames.map((e) => [e.from, e.to]));
  const groups = new Map();
  for (const e of renames) {
    const id = fromIds.get(e.from);
    if (!id || ontoIds.get(e.to) !== id) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(e);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const pairs = group
      .flatMap((a) =>
        group.map((b) => ({ from: a.from, to: b.to, score: pathLikeness(a.from, b.to) })),
      )
      .sort((p, q) => q.score - p.score || (p.from + p.to < q.from + q.to ? -1 : 1));
    const usedFrom = new Set();
    const usedTo = new Set();
    for (const p of pairs) {
      if (usedFrom.has(p.from) || usedTo.has(p.to)) continue;
      usedFrom.add(p.from);
      usedTo.add(p.to);
      renamed.set(p.from, p.to);
    }
  }
  return renamed;
}

/**
 * The renames with every same-named pair across units paired again inside the file's own unit (ACA-2958 C2). Git's
 * rename detection pairs a file with any file alike enough, and the services hold many copies of one generated file
 * (`orm.ts`, `audit-publish.ts`), changed alike by the restructure: it paired `services/academy/workforce/orm.ts` with
 * calendar-sync's new `src/database/orm.ts`, and the transplant then re-pointed workforce's `./orm` imports into
 * calendar-sync. `repairDuplicates` re-pairs only copies left byte-identical; this re-pairs the changed ones too.
 *
 * A unit (`unitOf`) went where more than half of its renamed files went. A rename out of its unit's place is re-paired
 * to an unclaimed file of the same name (`stem`) and extension in that place: the one holding most of the old file's lines, then
 * the path most like its own. A rename with no such file there is a real move to another unit and is kept.
 * @param {Map<string, string>} renamed  old path -> new path
 * @param {Set<string>} ontoFiles  the paths of the restructured tree
 * @param {(from: string, to: string) => number} [share]  the share of the old file's lines the new file holds (0..1)
 * @returns {Map<string, string>}
 */
export function keepUnits(renamed, ontoFiles, share = () => 0) {
  const tally = new Map();
  for (const [from, to] of renamed) {
    const votes = tally.get(unitOf(from)) ?? new Map();
    votes.set(unitOf(to), (votes.get(unitOf(to)) ?? 0) + 1);
    tally.set(unitOf(from), votes);
  }
  const home = new Map();
  for (const [unit, votes] of tally) {
    const ranked = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const total = ranked.reduce((s, [, v]) => s + v, 0);
    if (ranked[0][1] * 2 > total) home.set(unit, ranked[0][0]);
  }
  const stray = (from, to) => home.has(unitOf(from)) && unitOf(to) !== home.get(unitOf(from));
  const taken = new Set();
  for (const [from, to] of renamed) if (!stray(from, to)) taken.add(to);
  const named = new Map();
  for (const f of ontoFiles) {
    const k = `${unitOf(f)}\0${stem(f)}`;
    if (!named.has(k)) named.set(k, []);
    named.get(k).push(f);
  }
  const out = new Map(renamed);
  for (const [from, to] of [...renamed].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (!stray(from, to)) continue;
    const near = (named.get(`${home.get(unitOf(from))}\0${stem(from)}`) ?? [])
      .filter((c) => !taken.has(c) && posix.extname(c) === posix.extname(from))
      .map((c) => ({ c, share: share(from, c), like: pathLikeness(from, c) }))
      .sort((a, b) => b.share - a.share || b.like - a.like || (a.c < b.c ? -1 : 1));
    if (!near.length) continue;
    out.set(from, near[0].c);
    taken.add(near[0].c);
  }
  return out;
}

/** The first part of a file name: `audit-publish.function.ts` and `audit-publish.ts` are both `audit-publish`. */
export const stem = (path) => posix.basename(path).split(".")[0];

/** The unit a path belongs to: its first three folders (`services/studio/studio`, `packages/academorix/domain`). */
export const unitOf = (path) => path.split("/").slice(0, 3).join("/");

/** The share of the non-empty lines of `a` that `b` holds (0 when either is missing). */
export function lineShare(a, b) {
  if (a === null || b === null) return 0;
  const lines = a
    .toString("utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return 0;
  const have = new Set(
    b
      .toString("utf8")
      .split("\n")
      .map((l) => l.trim()),
  );
  return lines.filter((l) => have.has(l)).length / lines.length;
}

/** True when a buffer looks binary (a NUL byte in its first 8 KB). */
const binary = (buf) => buf !== null && buf.subarray(0, 8192).includes(0);

/** The lines of a text, each with its line end. */
const linesOf = (text) => (text === "" ? [] : text.split(/(?<=\n)/));

/**
 * The line hunks that turn `a` into `b` (git diff --no-index, no context): `{ s, l, j, l2 }`, base lines `s`..`s+l`
 * (0-based; `l` 0 is an insertion before line `s`) become lines `j`..`j+l2` of `b`.
 */
export function lineHunks(a, b, dir) {
  const fa = join(dir, "hunk-a");
  const fb = join(dir, "hunk-b");
  writeFileSync(fa, a);
  writeFileSync(fb, b);
  let out = "";
  try {
    out = execFileSync("git", ["diff", "--no-index", "--no-color", "-U0", "--", fa, fb], {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    if (e.status !== 1) throw e;
    out = e.stdout;
  }
  const hunks = [];
  for (const m of out.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const l = m[2] === undefined ? 1 : Number(m[2]);
    const l2 = m[4] === undefined ? 1 : Number(m[4]);
    hunks.push({
      s: l === 0 ? Number(m[1]) : Number(m[1]) - 1,
      l,
      j: l2 === 0 ? Number(m[3]) : Number(m[3]) - 1,
      l2,
    });
  }
  return hunks;
}

/** Development's change of a text, as the lines it removed and added (for a spot the transplant does not merge). */
export function changedLines(base, theirs) {
  const dir = mkdtempSync(join(tmpdir(), "replay-onto-"));
  try {
    const B = linesOf(base);
    const T = linesOf(theirs);
    return lineHunks(base, theirs, dir).map((h) => ({
      removed: B.slice(h.s, h.s + h.l).join(""),
      added: T.slice(h.j, h.j + h.l2).join(""),
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Resolves one block both sides changed, line by line: the restructure's side stays where development left the base
 * lines alone; a base line development changed takes development's line; where the restructure changed only lines
 * development also changed, development's lines replace them; where it changed more (a block it rewrote or removed),
 * development's changed lines join its lines. Returns the text and whether development's side won a line.
 */
export function resolveBlock(ours, base, theirs, dir) {
  const B = linesOf(base);
  const O = linesOf(ours);
  const T = linesOf(theirs);
  const n = B.length;
  const oh = lineHunks(base, ours, dir).map((h) => ({
    ...h,
    lines: O.slice(h.j, h.j + h.l2),
    dropped: false,
  }));
  const kept = Array.from({ length: n }, () => true);
  for (const h of oh) for (let i = h.s; i < h.s + h.l; i += 1) kept[i] = false;
  const repl = Array.from({ length: n }, () => null);
  const devIns = Array.from({ length: n + 1 }, () => []);
  let won = false;
  const devHunks = lineHunks(base, theirs, dir);
  // development's change is already in the restructure's side (a second run, or the same edit made on both sides):
  // every run of lines it added is there, and no line it removed (one that says something) is left
  const oursLines = new Set(O);
  const made = devHunks.every((h) => {
    const added = T.slice(h.j, h.j + h.l2);
    const removed = B.slice(h.s, h.s + h.l).filter(
      (l) => l.trim().length > 3 && !added.includes(l),
    );
    return (
      (added.length === 0 || ours.includes(added.join(""))) &&
      removed.every((l) => !oursLines.has(l))
    );
  });
  if (made) return { text: ours, won: false };
  for (const h of devHunks) {
    const lines = T.slice(h.j, h.j + h.l2);
    const inside = (x) =>
      h.l > 0
        ? x.l > 0
          ? x.s < h.s + h.l && h.s < x.s + x.l
          : x.s > h.s && x.s < h.s + h.l
        : x.s === h.s && x.l === 0;
    const overlap = oh.filter(inside);
    if (!overlap.length) {
      if (h.l > 0) {
        for (let i = h.s; i < h.s + h.l; i += 1) repl[i] = [];
        repl[h.s] = lines;
      } else devIns[h.s].push(...lines);
      continue;
    }
    won = true;
    for (const x of overlap) if (x.l > 0 && x.s >= h.s && x.s + x.l <= h.s + h.l) x.dropped = true;
    for (let i = h.s; i < h.s + h.l; i += 1) if (kept[i]) repl[i] = [];
    // a line the restructure's kept side already holds is not written twice (a second run finds its own result)
    const held = new Set(overlap.filter((x) => !x.dropped).flatMap((x) => x.lines));
    devIns[h.s].push(...lines.filter((l) => !held.has(l)));
  }
  const oursIns = Array.from({ length: n + 1 }, () => []);
  for (const h of oh) if (!h.dropped) oursIns[h.s].push(...h.lines);
  let out = "";
  for (let g = 0; g <= n; g += 1) {
    out += oursIns[g].join("") + devIns[g].join("");
    if (g < n && kept[g]) out += (repl[g] ?? [B[g]]).join("");
  }
  return { text: out, won };
}

/**
 * Three-way merge of one file (git merge-file, diff3 style). Each block both sides changed is resolved line by line
 * (resolveBlock): development's side wins the lines it changed; every block where it won is returned as a spot
 * { line, ours, base, theirs, result } (line: where the block starts in the result).
 * @returns {{ text: string, spots: { line: number, ours: string, base: string, theirs: string, result: string }[] }}
 */
export function mergeTheirsWins(ours, base, theirs) {
  if (ours === base) return { text: theirs, spots: [] };
  if (theirs === base || theirs === ours) return { text: ours, spots: [] };
  const dir = mkdtempSync(join(tmpdir(), "replay-onto-"));
  try {
    const f = (n, t) => {
      const p = join(dir, n);
      writeFileSync(p, t);
      return p;
    };
    let out;
    try {
      out = execFileSync(
        "git",
        [
          "merge-file",
          "-p",
          "--diff3",
          "-L",
          "ours",
          "-L",
          "base",
          "-L",
          "theirs",
          f("o", ours),
          f("b", base),
          f("t", theirs),
        ],
        { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] },
      );
    } catch (e) {
      if (typeof e.status !== "number" || e.status < 0 || e.status > 127) throw e;
      out = e.stdout;
    }
    const spots = [];
    let text = "";
    for (const p of conflictParts(out)) {
      if (p.kind === "text") text += p.text;
      else {
        const r = resolveBlock(p.ours, p.base ?? "", p.theirs, dir);
        if (r.won)
          spots.push({
            line: text.split("\n").length,
            ours: p.ours,
            base: p.base ?? "",
            theirs: p.theirs,
            result: r.text,
          });
        text += r.text;
      }
    }
    return { text, spots };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A tsconfig's text as JSON (comments and trailing commas removed), or null. */
export function parseJsonc(text) {
  try {
    return JSON.parse(
      text
        .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, str) => str ?? "")
        .replace(/,(\s*[}\]])/g, "$1"),
    );
  } catch {
    return null;
  }
}

/**
 * The folder the `@/` alias names for a file of a tree: the `paths["@/*"]` of the nearest tsconfig.json above it
 * (`./src/*` in apps/academorix/console is apps/academorix/console/src), or null when no tsconfig above names one.
 */
export function aliasRoot(files, read, path) {
  for (let d = posix.dirname(path); d && d !== "."; d = posix.dirname(d)) {
    const cfg = `${d}/tsconfig.json`;
    if (!files.has(cfg)) continue;
    const target = parseJsonc(read(cfg) ?? "")?.compilerOptions?.paths?.["@/*"]?.[0];
    if (typeof target === "string")
      return posix.normalize(posix.join(d, target.replace(/\/\*$/, "")));
  }
  return null;
}

/** The `@/` specifiers of a source file (imports, re-exports, dynamic import(), vi.mock), with offset and length. */
export function aliasSpecifiers(text) {
  const found = [];
  for (const f of ts.preProcessFile(text, true, true).importedFiles)
    if (f.fileName.startsWith("@/"))
      found.push({ spec: f.fileName, start: f.pos + 1, length: f.fileName.length });
  for (const m of text.matchAll(
    /\bvi\.(?:mock|doMock|unmock|doUnmock|importActual|importMock)\s*\(\s*(["'])(@\/[^"']*)\1/g,
  ))
    found.push({ spec: m[2], start: m.index + m[0].lastIndexOf(m[2]), length: m[2].length });
  return found;
}

/** True when a TypeScript / JavaScript text parses (a merge must never leave a file that does not). */
export function parses(path, text) {
  const kind = path.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : path.endsWith(".jsx")
      ? ts.ScriptKind.JSX
      : /\.[cm]?ts$/.test(path)
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, kind);
  return (sf.parseDiagnostics ?? []).length === 0;
}

/**
 * Formats texts as the repository's formatter would at their paths (oxfmt of the CLI's install, the repository's
 * config), so the merge compares development's lines with the restructured, formatted ones. Texts it cannot format
 * stay as they are. Returns a map path -> text.
 */
export function formatTexts(repoRoot, texts) {
  const out = new Map(texts);
  const bin = join(toolRepo, "node_modules/.bin/oxfmt");
  const cfg = join(repoRoot, ".oxfmtrc.jsonc");
  if (!existsSync(bin) || !existsSync(cfg) || texts.size === 0) return out;
  const dir = mkdtempSync(join(tmpdir(), "replay-fmt-"));
  try {
    const names = [];
    for (const [p, t] of texts) {
      if (!/\.(ts|tsx|js|mjs|cjs|jsx|json|jsonc|md|mdx|yaml|yml|css)$/.test(p)) continue;
      const abs = join(dir, p);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, t);
      names.push(p);
    }
    // the config sits at the copy's root, as at the repository's, so its ignore patterns name the same paths
    writeFileSync(join(dir, ".oxfmtrc.jsonc"), readFileSync(cfg));
    for (let i = 0; i < names.length; i += 200) {
      try {
        execFileSync(bin, ["--no-error-on-unmatched-pattern", ...names.slice(i, i + 200)], {
          cwd: dir,
          stdio: "ignore",
        });
      } catch {
        /* a file that does not parse stays unformatted; the others are formatted */
      }
    }
    for (const p of names) out.set(p, readFileSync(join(dir, p), "utf8"));
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Three-way merge of parsed JSON values, key by key: what only one side changed is taken from it; where both changed
 * the same key (or array, or value) development's side wins and the key path is returned as a spot. A key development
 * deleted goes; a key the restructure deleted stays deleted, and when development changed it the spot lists
 * development's value (as a file the restructure deleted stays deleted).
 * @returns {{ value: unknown, spots: { key: string, ours: unknown, base: unknown, theirs: unknown }[] }}
 */
export function mergeJson(ours, base, theirs, key = "") {
  if (same(theirs, base)) return { value: ours, spots: [] };
  if (same(ours, base) || same(ours, theirs)) return { value: theirs, spots: [] };
  if (!isObject(ours) || !isObject(base) || !isObject(theirs))
    return { value: theirs, spots: [{ key: key || "(root)", ours, base, theirs }] };
  const value = {};
  const spots = [];
  const names = [...Object.keys(ours), ...Object.keys(theirs).filter((k) => !(k in ours))];
  for (const k of names) {
    const at = key ? `${key}.${k}` : k;
    const inO = k in ours;
    const inB = k in base;
    const inT = k in theirs;
    if (inB && !inT) {
      // development deleted the key
      if (inO && !same(ours[k], base[k]))
        spots.push({ key: at, ours: ours[k], base: base[k], theirs: undefined });
      continue;
    }
    if (!inO) {
      // development added it; or the restructure deleted it, and the deletion stands
      if (!inB) value[k] = theirs[k];
      else if (!same(theirs[k], base[k]))
        spots.push({
          key: at,
          ours: undefined,
          base: base[k],
          theirs: theirs[k],
          note: "the restructure deleted the key: the deletion stands; development's value is in the report",
        });
      continue;
    }
    if (!inB && !inT) {
      // the restructure added the key
      value[k] = ours[k];
      continue;
    }
    if (!inB) {
      // both added the key
      value[k] = theirs[k];
      if (!same(ours[k], theirs[k]))
        spots.push({ key: at, ours: ours[k], base: undefined, theirs: theirs[k] });
      continue;
    }
    const m = mergeJson(ours[k], base[k], theirs[k], at);
    value[k] = m.value;
    spots.push(...m.spots);
  }
  return { value, spots };
}

/** Files a tool writes whole (the pnpm lockfile): the restructure's file stays and the spot asks for a regeneration. */
export const REGENERATED = [/(^|\/)pnpm-lock\.yaml$/];

const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const RESOLVE_EXT = ["", ".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".js", ".jsx", ".json"];
const INDEX_EXT = RESOLVE_EXT.slice(1).map((e) => `/index${e}`);

/** The file a relative specifier names inside a set of tree paths, from a file at `fromPath`, or null. */
export function resolveInTree(files, fromPath, spec) {
  const base = posix.normalize(posix.join(posix.dirname(fromPath), spec));
  for (const e of [...RESOLVE_EXT, ...INDEX_EXT]) if (files.has(base + e)) return base + e;
  return null;
}

/** The repo-relative path tokens in a line (runs of path characters with a slash). */
const PATH_TOKEN = /[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@[\]()-]+)+\/?/g;

/** The lines of `text` that development wrote (in `theirs` and not in `base`), as a set. */
export function developmentLines(base, theirs) {
  const had = new Set(base.split("\n"));
  return new Set(theirs.split("\n").filter((l) => l.trim() !== "" && !had.has(l)));
}

/**
 * Rewrites, on the lines development wrote, the repo paths of files that moved. `place(path)` names where a path is
 * now (a moved file, or a path below a folder that moved: see `pathPlacer`); without it, only the exact paths of
 * `moves` are rewritten. A gitleaks fingerprint pinned to a commit (.gitleaksignore) names the path at that commit and
 * is never rewritten.
 * @param {string} text
 * @param {Set<string>} devLines
 * @param {Map<string, string>} moves  old path -> new path
 * @param {(path: string) => string | null | undefined} [place]
 * @returns {{ text: string, rewrites: [string, string][] }}
 */
export function rewritePathTokens(text, devLines, moves, place) {
  const rewrites = [];
  const where = (bare) => {
    const dest = place ? place(bare) : moves.get(bare);
    return dest && dest !== bare ? dest : null;
  };
  const out = text
    .split("\n")
    .map((line) => {
      if (!devLines.has(line) || isPinnedFingerprint(line)) return line;
      // a repo path written as the string parts of a call after its first argument: join(hub, "apps", "mobile")
      let l = line.replace(PARTS_CALL, (call, list, quote) => {
        const parts = [...list.matchAll(/(["'])([^"'\n]*)\1/g)].map((x) => x[2]);
        if (parts.length < 2 || parts.some((x) => x === "" || x.includes("/") || x.includes("${")))
          return call;
        const bare = parts.join("/");
        const dest = where(bare);
        if (!dest) return call;
        rewrites.push([bare, dest]);
        const args = dest
          .split("/")
          .map((x) => `, ${quote}${x}${quote}`)
          .join("");
        return call.slice(0, call.length - list.length) + args;
      });
      // a repo path inside a regular expression, its slashes and dots escaped: apps\/mobile\/eas\.json
      l = l.replace(ESCAPED_TOKEN, (tok) => {
        const bare = tok.replace(/\\([./])/g, "$1");
        const dest = where(bare);
        if (!dest) return tok;
        rewrites.push([bare, dest]);
        return dest.replace(/[./]/g, "\\$&");
      });
      return l.replace(PATH_TOKEN, (tok, offset, whole) => {
        const t = pathToken(tok, offset, whole);
        const dest = where(t.bare);
        if (!dest) return tok;
        rewrites.push([t.bare, dest]);
        return t.lead + dest + t.tail;
      });
    })
    .join("\n");
  return { text: out, rewrites };
}

/** A call's string arguments after its first one: `join(hub, "apps", "mobile", "eas.json")`. */
const PARTS_CALL = /\b(?:path\.)?(?:join|resolve)\(\s*[\w$.]+((?:\s*,\s*(["'])[^"'\n]*\2)+)/g;

/** A repo path in a regular expression's source: parts joined by `\/`, dots written `\.`. */
const ESCAPED_TOKEN = /(?:[A-Za-z0-9_@-]|\\\.)+(?:\\\/(?:[A-Za-z0-9_@-]|\\\.)+)+/g;

/**
 * One path token of a line, read as a repo path: trailing punctuation off, and a first part glued to an
 * interpolation kept aside (`$export_dir/apps/mobile` and `${SHA}-android-production/apps/mobile` name `apps/mobile`
 * below a folder the code chose).
 * @returns {{ lead: string, bare: string, tail: string }}
 */
export function pathToken(tok, offset, line) {
  const glued = line[offset - 1] === "$" || line[offset - 1] === "}";
  const cut = glued && tok.includes("/") ? tok.indexOf("/") + 1 : 0;
  const body = tok.slice(cut);
  const bare = body.replace(/[.)\]]+$/, "");
  return { lead: tok.slice(0, cut), bare, tail: body.slice(bare.length) };
}

/** The repo paths a line names in any of the forms `rewritePathTokens` rewrites (none on a pinned gitleaks fingerprint: its path is history). */
export function linePaths(line) {
  const found = [];
  if (isPinnedFingerprint(line)) return found;
  for (const m of line.matchAll(PARTS_CALL)) {
    const parts = [...m[1].matchAll(/(["'])([^"'\n]*)\1/g)].map((x) => x[2]);
    if (parts.length >= 2 && !parts.some((x) => x === "" || x.includes("/") || x.includes("${")))
      found.push(parts.join("/"));
  }
  for (const m of line.matchAll(ESCAPED_TOKEN)) found.push(m[0].replace(/\\([./])/g, "$1"));
  for (const m of line.matchAll(PATH_TOKEN)) found.push(pathToken(m[0], m.index, line).bare);
  return found;
}

/** Every folder that holds a file of a set of tree paths (the root, "", excluded). */
export function foldersOf(files) {
  const dirs = new Set();
  for (const f of files)
    for (let d = posix.dirname(f); d !== "." && d !== "" && !dirs.has(d); d = posix.dirname(d))
      dirs.add(d);
  return dirs;
}

/**
 * Where a folder of the old layout went: the folder its files went to with the rest of their path kept
 * (`packages/x/locales/en.json` -> `packages/x/assets/lang/en.json` says `packages/x/locales` -> `packages/x/assets/lang`),
 * when more than half of its placed files agree; null when they do not (the folder was split up). The files directly
 * in the folder vote first (an app's package.json says where the app went, even when most of its code went one folder
 * down, into src/); when they do not agree, every file below the folder votes.
 * @param {string} folder
 * @param {string[]} files  the old-layout files below the folder
 * @param {(path: string) => string | null} placed  where an old-layout file is now (null: gone)
 */
export function folderPlace(folder, files, placed) {
  const own = files.filter((f) => posix.dirname(f) === folder);
  return (own.length && majorityPlace(folder, own, placed)) || majorityPlace(folder, files, placed);
}

/** The folder more than half of the placed `voters` went to with the rest of their path kept, or null. */
function majorityPlace(folder, voters, placed) {
  const votes = new Map();
  let counted = 0;
  for (const f of voters) {
    const to = placed(f);
    if (!to) continue;
    counted += 1;
    const rest = f.slice(folder.length);
    if (!to.endsWith(rest)) continue;
    const g = to.slice(0, to.length - rest.length);
    votes.set(g, (votes.get(g) ?? 0) + 1);
  }
  const ranked = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return ranked.length && ranked[0][1] * 2 > counted ? ranked[0][0] : null;
}

/**
 * Where a repo path of the old layout is now, as a path token names it: a moved file; a file the restructure replaced
 * by one of the same name (the move map's fallback); or a path below a folder that is gone and went to one place as a
 * whole (the longest such folder of at least two parts: `tools/box/eas-cli/package-lock` -> the eas-cli folder's new
 * place). Null for a path the old layout did not hold, or one still where it was.
 * @param {{ moves: Map<string, string>, oldFiles: Set<string>, oldDirs: Set<string>, finalFiles: Set<string>, finalDirs: Set<string>, fallback: (path: string) => string | null, folder: (path: string) => string | null }} at
 */
export function pathPlacer(at) {
  return (bare) => {
    const slash = bare.endsWith("/") ? "/" : "";
    const p = bare.replace(/\/$/, "");
    if (at.moves.has(p)) return at.moves.get(p) + slash;
    if (at.oldFiles.has(p)) {
      if (at.finalFiles.has(p)) return null;
      const to = at.fallback(p);
      return to && at.finalFiles.has(to) ? to + slash : null;
    }
    const segs = p.split("/");
    for (let k = segs.length; k >= 2; k -= 1) {
      const f = segs.slice(0, k).join("/");
      if (!at.oldDirs.has(f)) continue;
      if (at.finalDirs.has(f)) return null;
      const g = at.folder(f);
      return g ? [g, ...segs.slice(k)].join("/") + slash : null;
    }
    return null;
  };
}

/**
 * The file's own folder written in place, the forms `urlRefs` (apps-apply) does not read: `path.dirname(...)` and
 * `url.fileURLToPath(...)` through their module objects.
 */
const SELF_DIR =
  "(?:path\\.)?dirname\\(\\s*(?:url\\.)?fileURLToPath\\(\\s*import\\.meta\\.url\\s*\\)\\s*\\)";

/**
 * Paths climbed or joined from the file's own folder: `resolve(dirname(fileURLToPath(import.meta.url)), "../..")`,
 * `path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")`, `join(here, "..", "..")` and
 * `join(HERE, "eas-cli", "package.json")` where `here` / `HERE` is bound to the file's folder. Each is read as one path
 * relative to the file's folder.
 */
export function selfClimbRefs(text) {
  const names = [SELF_DIR, "import\\.meta\\.dirname", "__dirname"];
  for (const m of text.matchAll(
    new RegExp(
      `\\b(?:const|let)\\s+(\\w+)\\s*=\\s*(?:${SELF_DIR}|import\\.meta\\.dirname)\\s*[;\\n]`,
      "g",
    ),
  ))
    names.push(m[1]);
  const re = new RegExp(
    `(?<![\\w$])(?:path\\.)?(?:join|resolve)\\(\\s*(?:${names.join("|")})((?:\\s*,\\s*(["'])[^"'\\n]*\\2)+)`,
    "g",
  );
  const out = [];
  for (const m of text.matchAll(re)) {
    const parts = [...m[1].matchAll(/(["'])([^"'\n]*)\1/g)].map((x) => x[2]);
    if (!parts.length || parts.some((x) => x.includes("${"))) continue;
    out.push({
      start: m.index + m[0].length - m[1].length,
      length: m[1].length,
      spec: parts.join("/"),
      render: (next) =>
        next === "."
          ? ""
          : next
              .replace(/\/$/, "")
              .split("/")
              .filter((x) => x !== ".")
              .map((x) => `, ${m[2]}${x}${m[2]}`)
              .join(""),
    });
  }
  return out;
}

/**
 * How a re-pointed reference is written back: a reference written as one string keeps one string (its quote, a `./`
 * only where it had one, its trailing slash); one written as several parts keeps the form its finder gives.
 */
function writeBack(text, ref) {
  const slice = text.slice(ref.start, ref.start + ref.length);
  const strings = [...slice.matchAll(/(["'])([^"'\n]*)\1/g)];
  if (strings.length !== 1) return ref.render ?? ((next) => next);
  const [whole, quote, content] = strings[0];
  const at = strings[0].index;
  return (next) => {
    let v = next;
    if (!/^\.\.?(\/|$)/.test(content)) v = v.replace(/^\.\//, "");
    if (content.endsWith("/") && !v.endsWith("/")) v += "/";
    return slice.slice(0, at) + quote + v + quote + slice.slice(at + whole.length);
  };
}

/** A path read as relative: the part before its first wildcard segment, and the pattern after it. */
function splitGlob(spec) {
  const segs = spec.split("/");
  const globAt = segs.findIndex((s) => /[*{}[\]?]/.test(s));
  if (globAt === -1) return { head: spec, tail: "" };
  return { head: segs.slice(0, globAt).join("/") || ".", tail: segs.slice(globAt).join("/") };
}

/** The area of a replay record that a transplant applies (`structure replay --onto … --record <file>`). */
export const TRANSPLANT_AREA = "transplant";

/** The committed transplant record of Window B m1 (development's c5d491ff2c..63e5964b87 onto the m1 tree). */
export const M1_TRANSPLANT_RECORD =
  "packages/academorix/cli/src/config/structure/codemods/replay/m1-transplant.json";

/**
 * The files of a transplant record whose repo paths are fixture data: the `verbatimPaths` of its `transplant` area
 * (`{ file, why }`, the file at its carried path).
 * @param {object | null} record
 * @returns {string[]}
 */
export function verbatimPaths(record) {
  if (!record) return [];
  const area = (record.areas ?? []).find((a) => a.area === TRANSPLANT_AREA);
  return (area?.verbatimPaths ?? []).map((v) => {
    checkRecordPath(v.file);
    if (typeof v.why !== "string" || v.why.trim() === "")
      throw new Error(`a verbatim-paths entry for ${v.file} says why`);
    return v.file;
  });
}

/**
 * Carries `from`..`to` onto the work tree at `onto` (see the file contract). Returns a report: per file where it went
 * and how, the both-changed spots (development's side taken), the rewrites made after the merge, the stale paths
 * left on development's lines, the files that do not hold development's lines (`missing`; must be empty), the lines
 * development removed that a file the restructure made still holds (`leftovers`; must be empty) and what the record
 * did (`record`; nothing may be `missed`).
 * A record (the `transplant` area of a replay record) holds the edits no move map can derive: an edit of a file the
 * range carries is made on development's side before the merge (so a second run merges the same text), and every edit
 * is made on the result after it, as `structure replay --area transplant` makes it.
 * @param {{ repoRoot: string, onto: string, from: string, to: string, mapRef?: string, record?: object | null }} opts
 */
export function transplant({ repoRoot, onto, from, to, mapRef = onto, record = null }) {
  const fixups = record ? stepEdits(record, TRANSPLANT_AREA).fixups : [];
  for (const fx of fixups) {
    checkRecordPath(fx.file);
    editKind(fx);
  }
  // files whose repo paths are fixture data (a throwaway repository a test builds): the path-token rewrite and its
  // stale check leave them as development wrote them; their climbs and module paths are still re-pointed
  const verbatim = new Set(verbatimPaths(record));
  const head = gitText(repoRoot, "rev-parse", "HEAD").trim();
  const ontoSha = gitText(repoRoot, "rev-parse", `${onto}^{commit}`).trim();
  if (head !== ontoSha)
    throw new Error(`the work tree is at ${head.slice(0, 10)}, not at --onto ${onto}`);
  if (gitText(repoRoot, "status", "--porcelain", "--untracked-files=no").trim() !== "")
    throw new Error("the work tree has changes: commit or set them aside before a transplant");
  // the move map is the restructure's (from `from` to `mapRef`, the restructured tip before any carry), so a second
  // run on a tree that already holds the range reads the same map
  const map = moveMap(repoRoot, from, mapRef);
  const ontoFiles = treeFiles(repoRoot, onto);
  const toFiles = treeFiles(repoRoot, to);
  const delta = parseNameStatus(
    gitText(repoRoot, "diff", "--no-renames", "--name-status", "-z", from, to),
  );
  const files = [];
  const placed = new Map();
  for (const e of delta) {
    const p = map.place(e.path);
    placed.set(e.path, p.to);
    files.push({ status: e.status, path: e.path, dest: p.to, how: p.how, votes: p.votes });
  }
  // the move map the rewriter uses: the restructure's moves plus where this range's files went
  const moves = new Map(map.renamed);
  for (const [a, b] of placed) if (b) moves.set(a, b);
  const nowFiles = new Set(ontoFiles);
  // where every file is once the range is carried: the targets a re-pointed specifier may name
  const finalFiles = new Set(ontoFiles);
  for (const f of files) {
    if (!f.dest) continue;
    if (f.status === "D") finalFiles.delete(f.dest);
    else finalFiles.add(f.dest);
  }
  // the old layout (the range's two ends) and the carried tree, as files and folders
  const oldFiles = new Set([...map.fromFiles, ...toFiles]);
  const oldDirs = foldersOf(oldFiles);
  const finalDirs = foldersOf(finalFiles);
  const below = new Map();
  for (const f of oldFiles)
    for (let d = posix.dirname(f); d !== "." && d !== ""; d = posix.dirname(d)) {
      if (!below.has(d)) below.set(d, []);
      below.get(d).push(f);
    }
  const placedFile = (f) => moves.get(f) ?? (ontoFiles.has(f) ? f : null);
  const folders = new Map();
  const folderTo = (d) => {
    if (!folders.has(d)) folders.set(d, folderPlace(d, below.get(d) ?? [], placedFile));
    return folders.get(d);
  };
  const placePath = pathPlacer({
    moves,
    oldFiles,
    oldDirs,
    finalFiles,
    finalDirs,
    fallback: (p) => map.place(p).to,
    folder: folderTo,
  });
  /** A repo-relative path for an absolute one inside the repository ("" is its root), or null outside it. */
  const relOf = (abs) => {
    const r = relative(repoRoot, abs).split(sep).join("/");
    return r === ".." || r.startsWith("../") || r.startsWith("/") ? null : r;
  };
  /** Where an old-layout file or folder is in the carried tree (itself when it stayed), or null. */
  const placeRel = (rel) => {
    if (rel === "") return "";
    if (moves.has(rel)) return moves.get(rel);
    if (oldFiles.has(rel)) return finalFiles.has(rel) ? rel : map.place(rel).to;
    if (oldDirs.has(rel)) return finalDirs.has(rel) ? rel : folderTo(rel);
    return null;
  };
  const existsFinal = (rel) => rel === "" || finalFiles.has(rel) || finalDirs.has(rel);
  /** The move of an absolute old-layout path, for the apps finders (undefined when it did not move). */
  const newOfAbs = (abs) => {
    const rel = relOf(abs);
    if (rel === null) return undefined;
    const there = placeRel(rel);
    return there !== null && there !== rel && existsFinal(there)
      ? join(repoRoot, there)
      : undefined;
  };
  const treeDirs = new Map();
  /** True when an absolute path names the root, a file or a folder of a tree (a set of repo paths). */
  const inTree = (tree) => {
    if (!treeDirs.has(tree)) treeDirs.set(tree, foldersOf(tree));
    const dirs = treeDirs.get(tree);
    return (abs) => {
      const r = relOf(abs);
      return r !== null && (r === "" || tree.has(r) || dirs.has(r));
    };
  };
  /**
   * The paths a code file names relative to its own folder or to a root it climbs to (file URLs, the climb to the
   * repository root, `join(root, "apps", "edge", "x")`, registry strings like `module: "./checks/x.mjs"`), re-pointed
   * from `oldPath` (in `tree`, the old layout) to `dest` in the carried tree. A path whose target the move map does
   * not place is left for the stale check.
   */
  const repointPaths = (text, oldPath, dest, tree) => {
    const oldDir = join(repoRoot, posix.dirname(oldPath));
    const newDir = join(repoRoot, posix.dirname(dest));
    const was = inTree(tree);
    const refs = withoutOverlaps([
      ...selfClimbRefs(text),
      ...urlRefs(text),
      ...rootRefs(text, oldDir, newOfAbs),
      ...literalRefs(text, oldDir, newDir, newOfAbs, was),
    ]);
    const edits = [];
    for (const r of refs) {
      const glob = splitGlob(r.spec);
      const oldRel = relOf(resolve(r.baseOld ?? oldDir, glob.head));
      if (oldRel === null || !was(join(repoRoot, oldRel))) continue;
      const newRel = placeRel(oldRel);
      if (newRel === null || !existsFinal(newRel)) continue;
      let next = relativeRef(r.baseNew ?? newDir, join(repoRoot, newRel), glob.head.endsWith("/"));
      if (glob.tail) next = `${next.replace(/\/$/, "")}/${glob.tail}`;
      if (r.bare) next = next.replace(/^\.\//, "");
      if (next === r.spec || next === `./${r.spec}`) continue;
      edits.push({ ...r, next });
    }
    let out = text;
    const done = [];
    for (const e of edits.sort((a, b) => b.start - a.start)) {
      out = out.slice(0, e.start) + writeBack(out, e)(e.next) + out.slice(e.start + e.length);
      done.push({ from: e.spec, to: e.next });
    }
    return { text: out, done };
  };
  const cache = new Map();
  const reader = (ref) => (path) => {
    const k = `${ref}:${path}`;
    if (!cache.has(k)) cache.set(k, blobAt(repoRoot, ref, path)?.toString("utf8") ?? null);
    return cache.get(k);
  };
  /** The file a base (no extension needed) names inside a set of tree paths, or null. */
  const resolveBase = (pool, base) => {
    for (const e of [...RESOLVE_EXT, ...INDEX_EXT]) if (pool.has(base + e)) return base + e;
    return null;
  };
  /**
   * A text of the base layout (`oldPath` in `tree` at `ref`) moved into the restructured namespace before the merge:
   * its relative and `@/` specifiers re-pointed from `dest`, the repo paths of moved files rewritten. Base and
   * development both go through it (and the formatter after it), so the merge compares like with like and a line the
   * restructure only re-pointed or re-wrapped is no conflict.
   */
  const normalize = (buf, oldPath, tree, ref, dest) => {
    if (buf === null) return { text: "", rewrites: [] };
    let text = buf.toString("utf8");
    const rewrites = [];
    if (CODE.test(dest) && CODE.test(oldPath)) {
      const abs = join(repoRoot, dest);
      const oldRoot = aliasRoot(tree, reader(ref), oldPath);
      const newRoot = aliasRoot(ontoFiles, reader(onto), dest);
      const specs = [
        ...relativeSpecifiers(text).map((sp) => ({ ...sp, alias: false })),
        ...(oldRoot && newRoot ? aliasSpecifiers(text).map((sp) => ({ ...sp, alias: true })) : []),
      ].sort((a, b) => b.start - a.start);
      for (const sp of specs) {
        const oldTarget = sp.alias
          ? resolveBase(tree, posix.join(oldRoot, sp.spec.slice(2)))
          : resolveInTree(tree, oldPath, sp.spec);
        if (!oldTarget) continue;
        const newTarget = moves.get(oldTarget) ?? map.place(oldTarget).to;
        if (!newTarget || !(ontoFiles.has(newTarget) || finalFiles.has(newTarget))) continue;
        let spec;
        if (!sp.alias) spec = specifierFor(abs, join(repoRoot, newTarget), sp.spec, oldTarget);
        else {
          if (!newTarget.startsWith(`${newRoot}/`)) continue;
          let rel = newTarget.slice(newRoot.length + 1);
          if (!CODE.test(sp.spec)) rel = rel.replace(CODE, "");
          if (/(^|\/)index(\.[^./]+)?$/.test(oldTarget) && !/(^|\/)index(\.\w+)?$/.test(sp.spec))
            rel = rel.replace(/\/index$/, "");
          spec = `@/${rel}`;
        }
        if (spec === sp.spec) continue;
        text = text.slice(0, sp.start) + spec + text.slice(sp.start + sp.length);
        rewrites.push({
          file: dest,
          from: sp.spec,
          to: spec,
          kind: sp.alias ? "alias" : "specifier",
          when: "before the merge",
        });
      }
    }
    if (CODE.test(dest) && CODE.test(oldPath)) {
      // paths relative to the module's folder or a root it climbs to: file and folder URLs, climbs, joined paths and
      // registry strings, as the apps move rewrites them (the climb to the root changes with the folder's depth)
      const r = repointPaths(text, oldPath, dest, tree);
      text = r.text;
      for (const w of r.done)
        rewrites.push({ file: dest, ...w, kind: "path ref", when: "before the merge" });
    }
    const t = verbatim.has(dest)
      ? { text, rewrites: [] }
      : rewritePathTokens(text, new Set(text.split("\n")), moves, placePath);
    for (const [a, b] of t.rewrites)
      rewrites.push({ file: dest, from: a, to: b, kind: "path", when: "before the merge" });
    return { text: t.text, rewrites };
  };
  const spots = [];
  const written = new Map();
  const rewrites = [];
  const devText = new Map();
  // first pass: deletions, the restructure's deletions, and both sides re-pointed for every file to merge
  const work = [];
  for (const f of files) {
    const theirs = blobAt(repoRoot, to, f.path);
    const base = blobAt(repoRoot, from, f.path);
    if (f.status === "D") {
      if (!f.dest || !nowFiles.has(f.dest)) {
        f.result = "already gone";
        continue;
      }
      const ours = blobAt(repoRoot, onto, f.dest);
      if (base !== null && ours !== null && !ours.equals(base))
        spots.push({
          file: f.dest,
          path: f.path,
          kind: "modify/delete",
          note: "development deleted a file the restructure changed: the deletion wins",
        });
      rmSync(join(repoRoot, f.dest), { force: true });
      nowFiles.delete(f.dest);
      f.result = "deleted";
      continue;
    }
    if (!f.dest) {
      spots.push({
        file: f.path,
        path: f.path,
        kind: "delete/modify",
        note: "the restructure deleted a file development changed: the deletion stands; development's change is in the report",
        theirs: theirs?.toString("utf8") ?? null,
        base: base?.toString("utf8") ?? null,
      });
      f.result = "restructure deleted it";
      continue;
    }
    const ours = nowFiles.has(f.dest) ? blobAt(repoRoot, onto, f.dest) : null;
    // a frozen record is the record itself: an applied migration (the deploy roll ledger hashes its bytes, ACA-2958 C4)
    // or a file of a versioned legal record folder (SHA256SUMS pins it, acceptances hash it). It is carried as
    // development's bytes, never re-pointed (not even in a comment), normalised or merged line by line
    const frozen = frozenRecordKind(f.dest) ?? frozenRecordKind(f.path);
    const textual = !frozen && !binary(theirs) && !binary(base) && !binary(ours);
    const nb = textual ? normalize(base, f.path, map.fromFiles, from, f.dest) : null;
    const nt = textual ? normalize(theirs, f.path, toFiles, to, f.dest) : null;
    if (nt) {
      rewrites.push(...nt.rewrites);
      // the record's edits of this file are part of development's side as carried (before the formatter, as the
      // restructured files went through it)
      for (const fx of fixups)
        if (fx.file === f.dest && editKind(fx) === "text")
          nt.text = applyTextEdit(nt.text, fx).text;
    }
    work.push({ f, ours, base, theirs, textual, frozen, nb, nt });
  }
  // both sides through the repository's formatter, as the restructured files went through it
  const fb = formatTexts(
    repoRoot,
    new Map(work.filter((w) => w.textual && w.nb.text !== "").map((w) => [w.f.dest, w.nb.text])),
  );
  const ft = formatTexts(
    repoRoot,
    new Map(work.filter((w) => w.textual).map((w) => [w.f.dest, w.nt.text])),
  );
  for (const w of work) {
    if (!w.textual) continue;
    if (fb.has(w.f.dest)) w.nb.text = fb.get(w.f.dest);
    w.nt.text = ft.get(w.f.dest);
    devText.set(w.f.dest, { base: w.nb.text, theirs: w.nt.text });
  }
  for (const { f, ours, base, theirs, textual, frozen, nb, nt } of work) {
    let result;
    if (ours === null) {
      result = nt ? Buffer.from(nt.text, "utf8") : theirs;
      f.result = f.status === "A" ? "added" : "re-added";
    } else if (!textual) {
      if (base !== null && ours.equals(base)) result = theirs;
      else if (ours.equals(theirs)) result = ours;
      else {
        result = theirs;
        spots.push({
          file: f.dest,
          path: f.path,
          kind: frozen ?? "binary",
          note:
            frozen === "applied migration"
              ? "both sides changed an applied migration: development's bytes win, as written"
              : frozen
                ? "both sides changed a file of a versioned legal record folder: development's bytes win, as written"
                : "both sides changed a binary file: development's side wins",
        });
      }
      f.result = "merged";
    } else if (REGENERATED.some((re) => re.test(f.dest))) {
      result = ours;
      if (nb.text !== nt.text)
        spots.push({
          file: f.dest,
          path: f.path,
          kind: "regenerate",
          note: "a file its tool writes whole: the restructure's file stays; regenerate it with the carried manifests in",
          diff: changedLines(nb.text, nt.text),
        });
      f.result = "kept for regeneration";
    } else {
      const parsed = (t) => {
        try {
          return { ok: true, v: JSON.parse(t) };
        } catch {
          return { ok: false };
        }
      };
      // a JSON file merges key by key and keeps its layout when the layout is JSON.stringify's (1, 2 or a tab);
      // any other file, or a JSON file in a layout of its own, merges line by line
      const oursText = ours.toString("utf8");
      const isJson = f.dest.endsWith(".json");
      const po = isJson ? parsed(oursText) : { ok: false };
      const pb = po.ok ? parsed(nb.text === "" ? "{}" : nb.text) : { ok: false };
      const pt = pb.ok ? parsed(nt.text) : { ok: false };
      const indent = pt.ok
        ? [2, 1, "\t", 4].find((n) => `${JSON.stringify(po.v, null, n)}\n` === oursText)
        : undefined;
      const m = indent === undefined ? mergeTheirsWins(oursText, nb.text, nt.text) : null;
      if (pt.ok && (indent !== undefined || !parsed(m.text).ok)) {
        const jm = mergeJson(po.v, pb.v, pt.v);
        for (const sp of jm.spots)
          spots.push({ file: f.dest, path: f.path, kind: "both changed (json key)", ...sp });
        result = same(jm.value, po.v)
          ? ours
          : Buffer.from(`${JSON.stringify(jm.value, null, indent ?? 2)}\n`, "utf8");
        f.json = true;
      } else if (CODE.test(f.dest) && !parses(f.dest, m.text) && parses(f.dest, nt.text)) {
        // the line merge left a file that does not parse: development's file, re-pointed, wins whole
        result = Buffer.from(nt.text, "utf8");
        spots.push({
          file: f.dest,
          path: f.path,
          kind: "file: development's side",
          note: "the line merge did not parse; development's file, re-pointed into the layout, is taken whole",
          ours: oursText,
          base: nb.text,
          theirs: nt.text,
        });
      } else {
        for (const sp of m.spots)
          spots.push({ file: f.dest, path: f.path, kind: "both changed", ...sp });
        result = Buffer.from(m.text, "utf8");
      }
      f.result = "merged";
    }
    const abs = join(repoRoot, f.dest);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, result);
    const mode = modeAt(repoRoot, to, f.path);
    if (mode === "100755") chmodSync(abs, 0o755);
    nowFiles.add(f.dest);
    written.set(f.dest, f);
  }
  // the rewriter again, after the merge, over every line the restructured file did not hold: a relative specifier that
  // still does not resolve is re-pointed through the move map, a repo path of a moved file is rewritten
  const stale = [];
  for (const [dest, f] of written) {
    const abs = join(repoRoot, dest);
    if (!devText.has(dest)) continue;
    const ours = ontoFiles.has(dest) ? blobAt(repoRoot, onto, dest) : null;
    const oursLines = new Set(ours === null ? [] : ours.toString("utf8").split("\n"));
    let text = readFileSync(abs, "utf8");
    const devLines = new Set(text.split("\n").filter((l) => l.trim() !== "" && !oursLines.has(l)));
    if (CODE.test(dest)) {
      const specs = relativeSpecifiers(text).sort((a, b) => b.start - a.start);
      for (const s of specs) {
        if (resolveSpecifier(abs, s.spec)) continue;
        const oldTarget = resolveInTree(toFiles, f.path, s.spec);
        if (!oldTarget) continue;
        const newTarget = moves.get(oldTarget) ?? map.place(oldTarget).to;
        if (!newTarget || !nowFiles.has(newTarget)) continue;
        const spec = specifierFor(abs, join(repoRoot, newTarget), s.spec, oldTarget);
        text = text.slice(0, s.start) + spec + text.slice(s.start + s.length);
        rewrites.push({
          file: dest,
          from: s.spec,
          to: spec,
          kind: "specifier",
          when: "after the merge",
        });
      }
    }
    const t = verbatim.has(dest)
      ? { text, rewrites: [] }
      : rewritePathTokens(text, devLines, moves, placePath);
    for (const [a, b] of t.rewrites)
      rewrites.push({ file: dest, from: a, to: b, kind: "path", when: "after the merge" });
    text = t.text;
    writeFileSync(abs, text);
  }
  // the record's edits on the result (an edit already made, on development's side or by an earlier run, is reported
  // as made): what a move map cannot derive, such as a test whose meaning names the old layout
  const recorded = record
    ? applyRecord({ repoRoot, record, area: TRANSPLANT_AREA })
    : { applied: [], already: [], missed: [], blocks: 0, written: [] };
  // stale check on the lines the transplant brought (the both-changed spots took development's lines too)
  const devTree = inTree(toFiles);
  for (const [dest, f] of written) {
    if (!devText.has(dest)) continue;
    const abs = join(repoRoot, dest);
    const ours = ontoFiles.has(dest) ? blobAt(repoRoot, onto, dest) : null;
    const oursLines = new Set(ours === null ? [] : ours.toString("utf8").split("\n"));
    const text = readFileSync(abs, "utf8");
    const lines = text.split("\n");
    // every line the transplant left that the restructured file did not hold (development's, merged or won)
    const after = new Set(lines.filter((l) => l.trim() !== "" && !oursLines.has(l)));
    const brought = (start) => after.has(lines[text.slice(0, start).split("\n").length - 1]);
    const lineAt = (start) => text.slice(0, start).split("\n").length;
    if (CODE.test(dest)) {
      for (const s of relativeSpecifiers(text))
        if (brought(s.start) && !resolveSpecifier(abs, s.spec))
          stale.push({ file: dest, line: lineAt(s.start), spec: s.spec });
      // paths named from the module's folder or a root: stale when they do not resolve in the carried tree but did
      // for development (from the file's old folder, or a root development's file climbed to), or when the
      // transplant wrote them
      const oldDir = join(repoRoot, posix.dirname(f.path));
      const newDir = join(repoRoot, posix.dirname(dest));
      const raw = blobAt(repoRoot, to, f.path)?.toString("utf8") ?? "";
      const oldRoots = [...new Set(rootRefs(raw, oldDir, () => undefined).map((r) => r.baseOld))];
      const wrote = new Set(rewrites.filter((w) => w.file === dest).map((w) => w.to));
      const now = (p) => relOf(p) !== null && (relOf(p) === "" || existsSync(p));
      const refs = withoutOverlaps([
        ...selfClimbRefs(text),
        ...urlRefs(text),
        ...rootRefs(text, newDir, () => undefined),
      ]);
      for (const r of refs) {
        if (!brought(r.start)) continue;
        const part = splitGlob(r.spec).head;
        if (now(resolve(r.baseOld ?? newDir, part))) continue;
        const bases = r.baseOld ? oldRoots : [oldDir];
        if (wrote.has(r.spec) || bases.some((b) => devTree(resolve(b, part))))
          stale.push({ file: dest, line: lineAt(r.start), spec: r.spec });
      }
      // a string that names a file or folder from the module's old folder, still in that form
      for (const r of literalRefs(text, oldDir, newDir, () => undefined, devTree)) {
        if (!brought(r.start) || (r.baseOld && r.baseOld !== oldDir)) continue;
        if (!now(resolve(newDir, r.spec)))
          stale.push({ file: dest, line: lineAt(r.start), spec: r.spec });
      }
    }
    lines.forEach((l, i) => {
      if (!after.has(l) || verbatim.has(dest)) return;
      for (const bare of linePaths(l)) {
        const d = placePath(bare);
        if (d && d !== bare) stale.push({ file: dest, line: i + 1, spec: bare });
      }
    });
  }
  // lines development removed that the restructure had moved out of the file into a file it made in the same unit
  // (a declaration it extracted, such as a secret() into src/infra/secrets.ts; made: neither an old path nor where an
  // old file went): the merge cannot reach them there, so they are listed until the record removes them
  // read from the restructured tip the map comes from (`mapRef`), so a second run sees the same files and lines
  const targets = new Set(map.renamed.values());
  const made = new Map();
  for (const e of treeFiles(repoRoot, mapRef)) {
    if (map.fromFiles.has(e) || targets.has(e)) continue;
    const u = unitOf(e);
    if (!made.has(u)) made.set(u, []);
    made.get(u).push(e);
  }
  const leftovers = [];
  for (const w of work) {
    if (!w.textual || w.ours === null || w.f.status !== "M") continue;
    const meaningful = (l) => l.length >= 16 && /[A-Za-z]{3}/.test(l);
    const kept = new Set(w.nt.text.split("\n").map((l) => l.trim()));
    const held = new Set(
      (blobAt(repoRoot, mapRef, w.f.dest)?.toString("utf8") ?? "").split("\n").map((l) => l.trim()),
    );
    const removed = new Set(
      w.nb.text
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => meaningful(l) && !kept.has(l) && !held.has(l)),
    );
    if (!removed.size) continue;
    for (const e of made.get(unitOf(w.f.dest)) ?? []) {
      const p = join(repoRoot, e);
      if (e === w.f.dest || !existsSync(p)) continue;
      readFileSync(p, "utf8")
        .split("\n")
        .forEach((l, i) => {
          const s = l.trim();
          if (removed.has(s) || removed.has(s.replace(/^export\s+/, "")))
            leftovers.push({ file: e, line: i + 1, text: s, path: w.f.path });
        });
    }
  }
  // the content proof: every carried file holds development's lines (as rewritten), every deleted one is gone
  const missing = [];
  for (const f of files) {
    if (f.status === "D") {
      if (f.dest && existsSync(join(repoRoot, f.dest)))
        missing.push(`${f.path}: still at ${f.dest}`);
      continue;
    }
    if (!f.dest) continue;
    const abs = join(repoRoot, f.dest);
    if (!existsSync(abs)) {
      missing.push(`${f.path}: not at ${f.dest}`);
      continue;
    }
    if (f.result === "kept for regeneration") continue;
    const theirs = blobAt(repoRoot, to, f.path);
    const dev = devText.get(f.dest);
    if (f.json) {
      // a JSON file merged key by key holds development's change when merging it in again changes nothing
      const r = JSON.parse(readFileSync(abs, "utf8"));
      const again = mergeJson(
        r,
        JSON.parse(dev.base === "" ? "{}" : dev.base),
        JSON.parse(dev.theirs),
      );
      if (!same(again.value, r))
        missing.push(`${f.path}: ${f.dest} lacks a key development changed`);
      continue;
    }
    if (!dev) {
      if (!readFileSync(abs).equals(theirs))
        missing.push(`${f.path}: ${f.dest} is not development's binary`);
      continue;
    }
    const now = readFileSync(abs, "utf8");
    if (CODE.test(f.dest) && !parses(f.dest, now))
      missing.push(`${f.path}: ${f.dest} does not parse`);
    const have = new Set(now.split("\n"));
    const own = rewrites.filter((r) => r.file === f.dest);
    const ownPaths = new Map(own.filter((w) => w.kind === "path").map((w) => [w.from, w.to]));
    const lost = [...developmentLines(dev.base, dev.theirs)].filter((l) => {
      if (have.has(l)) return false;
      // a line the rewriter re-pointed counts in its rewritten form (paths token by token, as the rewriter reads them)
      let r = rewritePathTokens(l, new Set([l]), ownPaths).text;
      for (const w of own) if (w.kind === "specifier") r = r.split(w.from).join(w.to);
      return !have.has(r);
    });
    if (lost.length)
      missing.push(
        `${f.path}: ${lost.length} development line(s) not in ${f.dest} (first: ${lost[0].trim().slice(0, 100)})`,
      );
  }
  let unchanged = 0;
  let changed = 0;
  for (const f of files) {
    if (!f.dest) continue;
    const abs = join(repoRoot, f.dest);
    const before = ontoFiles.has(f.dest) ? blobAt(repoRoot, onto, f.dest) : null;
    const now = existsSync(abs) ? readFileSync(abs) : null;
    const kept = before === null ? now === null : now !== null && now.equals(before);
    f.changed = !kept;
    if (kept) unchanged += 1;
    else changed += 1;
  }
  const spotFiles = new Set(spots.map((s) => s.file));
  return {
    onto: ontoSha,
    from: gitText(repoRoot, "rev-parse", `${from}^{commit}`).trim(),
    to: gitText(repoRoot, "rev-parse", `${to}^{commit}`).trim(),
    summary: {
      files: files.length,
      written: changed,
      unchanged,
      deleted: files.filter((f) => f.result === "deleted").length,
      added: files.filter((f) => f.status === "A").length,
      bothChanged: spots.length,
      bothChangedFiles: spotFiles.size,
      // development's side re-pointed into the restructured layout before the merge, and what the rewriter fixed after it
      repointed: rewrites.filter((w) => w.when === "before the merge").length,
      rewritten: rewrites.filter((w) => w.when === "after the merge").length,
      recorded: recorded.applied.length + recorded.already.length,
    },
    files,
    spots,
    rewrites,
    stale,
    missing,
    leftovers,
    record: {
      applied: recorded.applied,
      already: recorded.already,
      missed: recorded.missed,
      written: recorded.written,
    },
  };
}
