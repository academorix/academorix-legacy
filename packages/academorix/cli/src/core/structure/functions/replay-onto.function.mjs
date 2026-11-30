// Academorix file contract:
// Purpose: carries a development range (`from`..`to`, base layout) onto a restructured tree (`onto`): every file the range changed goes to the place the restructure gave it (the move map is git's rename detection from `from` to `onto`; a new file goes where its folder's files went), merged three-way with `from` as the base; where both sides changed the same lines development's side wins and the spot is recorded; then the move rewriter re-points what the carried lines name (relative specifiers through the move map, repo paths of moved files), re-checks every line development won for a stale path, and proves each carried file holds development's lines.
// Boundary: writes only the work tree of the repository it runs in, which must be clean and at `onto`; reads blobs with git; never stages, commits or deletes outside the files the range names; a run on a tree that already holds the range writes nothing (idempotent).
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
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { conflictParts } from "./replay-record.function.mjs";
import { relativeSpecifiers, resolveSpecifier, specifierFor } from "./move-engine.function.mjs";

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
  const renamed = new Map();
  const deleted = new Set();
  for (const e of entries) {
    if (e.status === "R") renamed.set(e.from, e.to);
    else if (e.status === "D") deleted.add(e.path);
  }
  const fromFiles = treeFiles(repoRoot, fromRef);
  const ontoFiles = treeFiles(repoRoot, ontoRef);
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
      // unit the folder went to, holding at least half of the old file's lines
      const unit = unitOf(byFolder(path).to ?? path);
      const old = blobAt(repoRoot, fromRef, path);
      const near = (byStem.get(stem(path)) ?? [])
        .filter((c) => unitOf(c) === unit)
        .map((c) => ({ c, share: lineShare(old, blobAt(repoRoot, ontoRef, c)) }))
        .filter((x) => x.share >= 0.5)
        .sort((a, b) => b.share - a.share || (a.c < b.c ? -1 : 1));
      if (near.length)
        return {
          to: near[0].c,
          how: `same name in ${unit}, ${Math.round(near[0].share * 100)}% of its lines (below git's rename similarity)`,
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

/**
 * Three-way merge of one file (git merge-file, diff3 style). Every block both sides changed takes `theirs` (the
 * development side) and is returned as a spot { line, ours, base, theirs } (line: where it starts in the result).
 * @returns {{ text: string, spots: { line: number, ours: string, base: string, theirs: string }[] }}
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
        spots.push({
          line: text.split("\n").length,
          ours: p.ours,
          base: p.base ?? "",
          theirs: p.theirs,
        });
        text += p.theirs;
      }
    }
    return { text, spots };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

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
 * Rewrites, on the lines development wrote, the repo paths of files that moved (exact file paths, longest first).
 * @param {string} text
 * @param {Set<string>} devLines
 * @param {Map<string, string>} moves  old path -> new path
 * @returns {{ text: string, rewrites: [string, string][] }}
 */
export function rewritePathTokens(text, devLines, moves) {
  const rewrites = [];
  const out = text
    .split("\n")
    .map((line) => {
      if (!devLines.has(line)) return line;
      return line.replace(PATH_TOKEN, (tok) => {
        const bare = tok.replace(/[.)\]]+$/, "");
        const tail = tok.slice(bare.length);
        const dest = moves.get(bare);
        if (!dest || dest === bare) return tok;
        rewrites.push([bare, dest]);
        return dest + tail;
      });
    })
    .join("\n");
  return { text: out, rewrites };
}

/**
 * Carries `from`..`to` onto the work tree at `onto` (see the file contract). Returns a report: per file where it went
 * and how, the both-changed spots (development's side taken), the rewrites made after the merge, the stale paths
 * left on development's lines, and the files that do not hold development's lines (`missing`; must be empty).
 * @param {{ repoRoot: string, onto: string, from: string, to: string }} opts
 */
export function transplant({ repoRoot, onto, from, to }) {
  const head = gitText(repoRoot, "rev-parse", "HEAD").trim();
  const ontoSha = gitText(repoRoot, "rev-parse", `${onto}^{commit}`).trim();
  if (head !== ontoSha)
    throw new Error(`the work tree is at ${head.slice(0, 10)}, not at --onto ${onto}`);
  if (gitText(repoRoot, "status", "--porcelain", "--untracked-files=no").trim() !== "")
    throw new Error("the work tree has changes: commit or set them aside before a transplant");
  const map = moveMap(repoRoot, from, onto);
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
  const nowFiles = new Set(map.ontoFiles);
  const spots = [];
  const written = new Map();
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
    let result;
    if (ours === null) {
      result = theirs;
      f.result = f.status === "A" ? "added" : "re-added";
    } else if (binary(ours) || binary(theirs) || binary(base)) {
      if (base !== null && ours.equals(base)) result = theirs;
      else if (ours.equals(theirs)) result = ours;
      else {
        result = theirs;
        spots.push({
          file: f.dest,
          path: f.path,
          kind: "binary",
          note: "both sides changed a binary file: development's side wins",
        });
      }
      f.result = "merged";
    } else {
      const m = mergeTheirsWins(
        ours.toString("utf8"),
        (base ?? Buffer.alloc(0)).toString("utf8"),
        theirs.toString("utf8"),
      );
      for (const s of m.spots)
        spots.push({ file: f.dest, path: f.path, kind: "both changed", ...s });
      result = Buffer.from(m.text, "utf8");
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
  // the rewriter, after the merge: relative specifiers that no longer resolve, then the repo paths of moved files,
  // both only where development wrote the line
  const rewrites = [];
  const stale = [];
  for (const [dest, f] of written) {
    const abs = join(repoRoot, dest);
    const theirs = blobAt(repoRoot, to, f.path);
    if (binary(theirs)) continue;
    const base = blobAt(repoRoot, from, f.path);
    // the lines development wrote, and every line of a spot where development's side won (it may name an old path)
    const won = spots
      .filter((s) => s.file === dest && typeof s.theirs === "string")
      .flatMap((s) => s.theirs.split("\n").filter((l) => l.trim() !== ""));
    const devLines = new Set([
      ...developmentLines((base ?? Buffer.alloc(0)).toString("utf8"), theirs.toString("utf8")),
      ...won,
    ]);
    let text = readFileSync(abs, "utf8");
    if (CODE.test(dest)) {
      const specs = relativeSpecifiers(text).sort((a, b) => b.start - a.start);
      for (const s of specs) {
        if (resolveSpecifier(abs, s.spec)) continue;
        const oldTarget = resolveInTree(toFiles, f.path, s.spec);
        if (!oldTarget) continue;
        const newTarget = moves.get(oldTarget) ?? (nowFiles.has(oldTarget) ? oldTarget : null);
        if (!newTarget || !nowFiles.has(newTarget)) continue;
        const spec = specifierFor(abs, join(repoRoot, newTarget), s.spec, oldTarget);
        text = text.slice(0, s.start) + spec + text.slice(s.start + s.length);
        rewrites.push({ file: dest, from: s.spec, to: spec, kind: "specifier" });
      }
    }
    const t = rewritePathTokens(text, devLines, moves);
    for (const [a, b] of t.rewrites) rewrites.push({ file: dest, from: a, to: b, kind: "path" });
    text = t.text;
    writeFileSync(abs, text);
    // stale check on every line development wrote (the both-changed spots took development's lines too)
    const lines = text.split("\n");
    const after = new Set([
      ...developmentLines((base ?? Buffer.alloc(0)).toString("utf8"), text),
      ...won,
    ]);
    if (CODE.test(dest))
      for (const s of relativeSpecifiers(text)) {
        const line = text.slice(0, s.start).split("\n").length;
        if (after.has(lines[line - 1]) && !resolveSpecifier(abs, s.spec))
          stale.push({ file: dest, line, spec: s.spec });
      }
    lines.forEach((l, i) => {
      if (!after.has(l)) return;
      for (const tok of l.match(PATH_TOKEN) ?? []) {
        const bare = tok.replace(/[.)\]]+$/, "");
        if (moves.has(bare) && moves.get(bare) !== bare)
          stale.push({ file: dest, line: i + 1, spec: bare });
      }
    });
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
    const theirs = blobAt(repoRoot, to, f.path);
    if (binary(theirs)) {
      if (!readFileSync(abs).equals(theirs))
        missing.push(`${f.path}: ${f.dest} is not development's binary`);
      continue;
    }
    const base = blobAt(repoRoot, from, f.path);
    const have = new Set(readFileSync(abs, "utf8").split("\n"));
    const own = rewrites.filter((r) => r.file === f.dest);
    const lost = [
      ...developmentLines((base ?? Buffer.alloc(0)).toString("utf8"), theirs.toString("utf8")),
    ].filter((l) => {
      if (have.has(l)) return false;
      // a line the rewriter re-pointed counts in its rewritten form
      let r = l;
      for (const w of own) r = r.split(w.from).join(w.to);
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
    const before = map.ontoFiles.has(f.dest) ? blobAt(repoRoot, onto, f.dest) : null;
    const now = existsSync(abs) ? readFileSync(abs) : null;
    const same = before === null ? now === null : now !== null && now.equals(before);
    f.changed = !same;
    if (same) unchanged += 1;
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
      rewritten: rewrites.length,
    },
    files,
    spots,
    rewrites,
    stale,
    missing,
  };
}
