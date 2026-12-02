// Academorix file contract:
// Purpose: applies the recorded edits of a structure replay (codemods/replay/<name>.json, the m1 record first): per area and replay step, the exact-text edits ({ file, from, to }), the conflict blocks a recorded side or text resolves, the recorded results kept by content hash ({ file, blob }) and the recorded deletions, so a replay of the areas never waits for a person to resolve the same spot again.
// Boundary: writes only files inside the repository named by the record (repo-relative, no `..`); reads blobs with git; idempotent: an edit already made is reported as such and changes nothing; never stages, commits or runs another tool.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands) and apps/academorix/docs/src/internal/standards/repo-layout.md (section 4)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The committed record of the Window B m1 replay (step A). */
export const M1_RECORD =
  "packages/academorix/cli/src/config/structure/codemods/replay/m1-replay.json";

/** The replay step an edit belongs to when it names none: after the area's own merge or tool pass. */
export const DEFAULT_STEP = "after";

const START = "<<<<<<< ";
const BASE = "||||||| ";
const SPLIT = "=======";
const END = ">>>>>>> ";

/**
 * Splits a text into plain runs and conflict blocks (the markers git writes: `<<<<<<<`, an optional `|||||||` base
 * section, `=======`, `>>>>>>>`). A block keeps its full text (markers included) and its ours, base and theirs sides.
 * @param {string} text
 * @returns {({ kind: "text", text: string } | { kind: "block", text: string, ours: string, base: string | null, theirs: string })[]}
 */
export function conflictParts(text) {
  const lines = text.split(/(?<=\n)/);
  const parts = [];
  let plain = "";
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith(START)) {
      plain += lines[i];
      i += 1;
      continue;
    }
    let j = i + 1;
    const sides = { ours: "", base: null, theirs: "" };
    let side = "ours";
    let closed = false;
    for (; j < lines.length; j += 1) {
      const line = lines[j];
      if (line.startsWith(END)) {
        closed = true;
        break;
      }
      if (side === "ours" && line.startsWith(BASE)) {
        side = "base";
        sides.base = "";
      } else if (side !== "theirs" && line.replace(/\r?\n$/, "") === SPLIT) side = "theirs";
      else sides[side] += line;
    }
    if (!closed) {
      plain += lines.slice(i).join("");
      break;
    }
    if (plain) parts.push({ kind: "text", text: plain });
    plain = "";
    parts.push({ kind: "block", text: lines.slice(i, j + 1).join(""), ...sides });
    i = j + 1;
  }
  if (plain) parts.push({ kind: "text", text: plain });
  return parts;
}

/** The number of conflict blocks in a text. */
export const conflictCount = (text) => conflictParts(text).filter((p) => p.kind === "block").length;

/**
 * The edits of one area for one replay step: the area's `fixups` whose `at` is `step` (no `at` means `after`).
 * @param {{ areas: { area: string, fixups?: object[], resolve?: object[] }[] }} record
 * @param {string} area
 * @param {string} [step]
 */
export function stepEdits(record, area, step = DEFAULT_STEP) {
  const a = (record.areas ?? []).find((x) => x.area === area);
  if (!a) throw new Error(`the record has no area "${area}"`);
  const at = (e) => (e.at ?? DEFAULT_STEP) === step;
  return { fixups: (a.fixups ?? []).filter(at), resolve: (a.resolve ?? []).filter(at) };
}

/** The replay steps an area's record names, in their first-seen order. */
export function recordSteps(record, area) {
  const a = (record.areas ?? []).find((x) => x.area === area);
  if (!a) throw new Error(`the record has no area "${area}"`);
  return [...new Set([...(a.fixups ?? []), ...(a.resolve ?? [])].map((e) => e.at ?? DEFAULT_STEP))];
}

/** Throws unless `file` is a plain repo-relative path (no absolute path, no `..`, no empty part). */
export function checkRecordPath(file) {
  if (
    typeof file !== "string" ||
    file === "" ||
    file.startsWith("/") ||
    file.split("/").some((part) => part === "" || part === "." || part === "..")
  )
    throw new Error(`a recorded edit names a path inside the repository, not "${file}"`);
  return file;
}

/** One edit's kind: a deletion, a recorded result by content hash, or exact text. */
export function editKind(edit) {
  if (edit.delete === true) return "delete";
  if (typeof edit.blob === "string") return "blob";
  if (typeof edit.from === "string" && typeof edit.to === "string") return "text";
  throw new Error(
    `a recorded edit of ${edit.file} is neither { from, to }, { blob } nor { delete }`,
  );
}

const gitBlob = (repoRoot, sha) =>
  execFileSync("git", ["cat-file", "blob", sha], {
    cwd: repoRoot,
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "pipe"],
  });

const gitHash = (repoRoot, data) =>
  execFileSync("git", ["hash-object", "--stdin"], {
    cwd: repoRoot,
    input: data,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();

/**
 * Applies one exact-text edit to a text. A conflict block whose ours side is `from` is replaced whole by `to` (the
 * first such block, so a record lists one edit per block); otherwise every occurrence of `from` becomes `to`. An
 * edit whose `to` contains its `from` needs an `unless` (the text that shows it was made), or a second run would
 * apply it again.
 * @returns {{ text: string, state: "applied" | "already" | "missed", block: boolean }}
 */
export function applyTextEdit(text, edit) {
  if (edit.from === "") throw new Error(`a recorded edit of ${edit.file} has an empty "from"`);
  const parts = conflictParts(text);
  const hit = parts.findIndex((p) => p.kind === "block" && p.ours === edit.from);
  if (hit !== -1) {
    const out = parts.map((p, i) => (i === hit ? edit.to : p.text)).join("");
    return { text: out, state: "applied", block: true };
  }
  // a block resolved to its own ours side ("to" is "from") is made once no block is left to match
  if (edit.to === edit.from)
    return { text, state: text.includes(edit.to) ? "already" : "missed", block: false };
  if (edit.to.includes(edit.from) && !edit.unless)
    throw new Error(
      `a recorded edit of ${edit.file}: "to" contains "from", so it would apply twice (give an "unless")`,
    );
  if (edit.unless && text.includes(edit.unless)) return { text, state: "already", block: false };
  if (text.includes(edit.from))
    return { text: text.split(edit.from).join(edit.to), state: "applied", block: false };
  if (edit.to === "" || text.includes(edit.unless ?? edit.to))
    return { text, state: "already", block: false };
  return { text, state: "missed", block: false };
}

/**
 * Resolves the conflict blocks a rule names: in every file whose path contains `under`, each block takes its
 * `take` side (`ours` or `theirs`).
 * @returns {{ text: string, blocks: number }}
 */
export function resolveBlocks(text, take) {
  if (take !== "ours" && take !== "theirs")
    throw new Error(`a resolve rule takes "ours" or "theirs", not "${take}"`);
  let blocks = 0;
  const out = conflictParts(text)
    .map((p) => {
      if (p.kind === "text") return p.text;
      blocks += 1;
      return p[take];
    })
    .join("");
  return { text: out, blocks };
}

/** Tracked files of the work tree that hold a conflict start marker (git grep; none when there are none). */
export function filesWithMarkers(repoRoot) {
  try {
    return execFileSync("git", ["grep", "-l", "-I", "-E", "^<{7} ", "--", "."], {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 1 << 26,
      stdio: ["ignore", "pipe", "pipe"],
    })
      .split("\n")
      .filter(Boolean);
  } catch (e) {
    if (e.status === 1) return [];
    throw e;
  }
}

/**
 * Applies the recorded edits of one area and replay step to the work tree at `repoRoot`.
 * Exact-text edits and deletions first, in record order, then the recorded results by content hash, then the
 * resolve rules over the files that still hold conflict blocks. With `dryRun` nothing is written.
 * @param {{ repoRoot: string, record: object, area: string, step?: string, dryRun?: boolean }} opts
 * @returns {{ applied: string[], already: string[], missed: string[], blocks: number, written: string[] }}
 */
export function applyRecord({ repoRoot, record, area, step = DEFAULT_STEP, dryRun = false }) {
  const { fixups, resolve } = stepEdits(record, area, step);
  const report = { applied: [], already: [], missed: [], blocks: 0, written: [] };
  const texts = new Map();
  const read = (file) => {
    if (!texts.has(file)) {
      const p = join(repoRoot, file);
      texts.set(file, existsSync(p) ? readFileSync(p, "utf8") : null);
    }
    const v = texts.get(file);
    return Buffer.isBuffer(v) ? v.toString("utf8") : v;
  };
  const changed = new Set();
  const label = (fx) => `${fx.file}${fx.from ? `: ${fx.from.split("\n")[0].slice(0, 80)}` : ""}`;
  for (const fx of fixups) {
    checkRecordPath(fx.file);
    const kind = editKind(fx);
    if (kind === "delete") {
      if (read(fx.file) === null) report.already.push(label(fx));
      else {
        texts.set(fx.file, null);
        changed.add(fx.file);
        report.applied.push(`${fx.file}: deleted`);
      }
      continue;
    }
    if (kind === "blob") {
      const want = gitBlob(repoRoot, fx.blob);
      const p = join(repoRoot, fx.file);
      const have = existsSync(p) ? readFileSync(p) : null;
      if (have && gitHash(repoRoot, have) === fx.blob)
        report.already.push(`${fx.file}: ${fx.blob}`);
      else {
        texts.set(fx.file, want);
        changed.add(fx.file);
        report.applied.push(`${fx.file}: ${fx.blob.slice(0, 10)}`);
      }
      continue;
    }
    const text = read(fx.file);
    if (text === null) {
      report.missed.push(`${fx.file}: file missing`);
      continue;
    }
    const r = applyTextEdit(text, fx);
    if (r.state === "applied") {
      texts.set(fx.file, r.text);
      changed.add(fx.file);
      if (r.block) report.blocks += 1;
    }
    report[r.state].push(label(fx));
  }
  if (resolve.length) {
    for (const file of filesWithMarkers(repoRoot)) {
      const rule = resolve.find((x) => file.includes(x.under));
      if (!rule) continue;
      const text = read(file);
      if (text === null) continue;
      const r = resolveBlocks(text, rule.take);
      if (!r.blocks) continue;
      texts.set(file, r.text);
      changed.add(file);
      report.blocks += r.blocks;
      report.applied.push(`${file}: ${r.blocks} block(s) take ${rule.take}`);
    }
  }
  if (!dryRun) {
    for (const file of changed) {
      const p = join(repoRoot, file);
      const text = texts.get(file);
      if (text === null) rmSync(p, { force: true });
      else {
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, text);
      }
      report.written.push(file);
    }
  }
  return report;
}
