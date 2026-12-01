// Academorix file contract:
// Purpose: the reference rewrite of `academorix structure docs`: every way a tracked file names a moved, merged or deleted docs path (a repo path, a relative climb, a Markdown or HTML link, a path inside a regular expression, a path built from string parts) made to name the new home, or `<commit>:<path>` for a deleted document.
// Boundary: pure; reads nothing and writes nothing. The caller hands it the old tree (an oracle) and the plan; apply() in docs-apply.function.mjs does the IO.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { posix } from "node:path";

import { fingerprintSpans } from "./gitleaks-fingerprint.function.mjs";

const { dirname, join, normalize, relative } = posix;

const SCHEME = /^[a-zA-Z][\w+.-]*:/;
const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const LINKED = /\.(?:md|mdx|html?)$/;

/** True for a value the rewrite writes for a deleted document. */
export const isPointer = (value, removedAt) =>
  typeof value === "string" && value.startsWith(`${removedAt}:`);

/**
 * The path mapper of a plan. `active` = the old paths that move in this run or moved before; a path outside it maps to
 * itself (a reference to a file that has not moved yet stays as it is).
 * @returns {{ map: (p: string) => string | null | undefined, removedAt: string }} map: the new path, `<commit>:<path>`
 *   for a deleted document, `null` for a folder whose files go to different homes, `undefined` when nothing moves.
 */
export function makeMapper(plan, active = new Set(Object.keys(plan.files))) {
  const files = plan.files;
  const pointer = (p) => `${plan.removedAt}:${p}`;
  const fileTarget = (p) => {
    const e = files[p];
    if (!e || !active.has(p)) return p;
    if (e.to) return e.to;
    if (e.mergeInto) return fileTarget(e.mergeInto);
    return pointer(p);
  };
  const rescues = (plan.rescues ?? []).map((r) => r.from);
  const folders = new Map();
  const vote = (dir, value) => {
    const cur = folders.get(dir);
    folders.set(dir, cur === undefined || cur === value ? value : "mixed");
  };
  for (const [from, e] of Object.entries(files)) {
    if (e.mergeInto) continue; // a merged file never decides where its folder went
    const rescue = rescues.find((r) => from === r || from.startsWith(`${r}/`));
    for (let d = dirname(from); d !== "." && d !== ""; d = dirname(d)) {
      // a rescued file only speaks for the folders inside what was rescued; above that its deleted siblings decide
      if (rescue && !(d === rescue || d.startsWith(`${rescue}/`))) continue;
      if (!active.has(from)) {
        vote(d, "mixed");
        continue;
      }
      const target = fileTarget(from);
      const rest = from.slice(d.length);
      if (isPointer(target, plan.removedAt)) vote(d, "removed");
      else if (target.endsWith(rest)) vote(d, `to:${target.slice(0, target.length - rest.length)}`);
      else vote(d, "mixed");
    }
  }
  const map = (p) => {
    if (files[p]) return active.has(p) ? fileTarget(p) : undefined;
    const f = folders.get(p);
    if (f === undefined) return undefined;
    if (f === "removed") return pointer(p);
    if (f === "mixed") return null;
    return f.slice(3);
  };
  return { map, removedAt: plan.removedAt };
}

/** The old tree as an oracle: which repo paths were files and which were folders. */
export function treeOracle(paths) {
  const fileSet = new Set(paths);
  const dirs = new Set();
  for (const f of paths)
    for (let d = dirname(f); d !== "." && d !== "" && !dirs.has(d); d = dirname(d)) dirs.add(d);
  return (p) => (fileSet.has(p) ? "file" : dirs.has(p) ? "dir" : undefined);
}

/** The longest leading part of a repo path, cut at a `/`, that names something in the old tree: [prefix, rest]. */
export function longestPrefix(p, exists) {
  const clean = p.replace(/\/+$/, "");
  if (exists(clean)) return [clean, p.slice(clean.length)];
  const bare = clean.replace(/[.,;:]+$/, ""); // the full stop or comma that ends a sentence
  if (bare !== clean && exists(bare)) return [bare, p.slice(bare.length)];
  const parts = clean.split("/");
  for (let n = parts.length - 1; n > 0; n--) {
    const q = parts.slice(0, n).join("/");
    if (exists(q)) return [q, p.slice(q.length)];
  }
  return null;
}

const escapeRegex = (p) => p.replace(/\./g, "\\.").replace(/\//g, "\\/");
const unescapeRegex = (p) => p.replace(/\\\//g, "/").replace(/\\\./g, ".");

const PATH = String.raw`[\w@.+~\-/]`;
/** A repo path that starts with docs/: not the tail of another path or word (a URL's /blob/<ref>/ and turbo's root excepted). */
const ROOT_TOKEN = new RegExp(
  String.raw`(?:(?<![\w@/.:\\~+$-])|(?<=\/(?:blob|tree|raw|edit)\/[^/\s)"'\x60]+\/)|(?<=\$TURBO_ROOT\$\/))docs\/${PATH}*`,
  "g",
);
const CLIMB = new RegExp(String.raw`(?<![\w@/.~+$\\-])(?:\.\.?\/)+${PATH}*`, "g");
const ESCAPED = /(?<![\w@.\\~+-])docs\\\/(?:[\w@+~-]|\\\.|\\\/)+/g;
const SEGMENTS = /(["'])docs\1(\s*,\s*)(["'])([\w@.+~-]+)\3/g;
const MD_LINK =
  /(!?)\[((?:[^[\]\n]|\[[^\]\n]*\])*)\]\(\s*(<[^>\n]+>|[^)\s]+)(\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g;
const REF_DEF = /^( {0,3}\[[^\]\n]+\]:[ \t]*)(<[^>\n]+>|\S+)/gm;
const HTML_ATTR = /\b(href|src)=(["'])([^"'\n]+)\2/g;

/**
 * One file's text with every reference rewritten.
 * @param {{ text: string, file: string, newFile?: string, exists: (p: string) => "file" | "dir" | undefined,
 *   mapper: ReturnType<typeof makeMapper>, keep?: "live" | "all" }} input - `file` is the old repo path, `newFile` where
 *   it goes (the same path when it stays); `keep: "live"` leaves the references to deleted documents as they are.
 * @returns {{ text: string, notes: { line: number, token: string, why: string }[] }}
 */
export function rewriteReferences({ text, file, newFile = file, exists, mapper, keep = "all" }) {
  const { map, removedAt } = mapper;
  const oldDir = dirname(file);
  const newDir = dirname(newFile);
  const moving = newFile !== file;
  const spans = [];
  const notes = [];
  const lineOf = (index) => text.slice(0, index).split("\n").length;
  const taken = (start, end) => spans.some((s) => start < s.end && end > s.start);
  const note = (index, token, why) => notes.push({ line: lineOf(index), token, why });
  const put = (start, end, value) => {
    if (!taken(start, end)) spans.push({ start, end, value });
  };
  const dropPointer = (value) => keep === "live" && isPointer(value, removedAt);
  // a gitleaks fingerprint pinned to a commit names the path AT that commit: its commit and path fields are claimed as
  // written, so no rewrite below lands in them
  for (const s of fingerprintSpans(text)) spans.push({ ...s, value: text.slice(s.start, s.end) });

  /** The new repo path for an old one (prefix-mapped), or undefined when nothing changes, or null when it cannot be mapped. */
  const mapRepoPath = (p) => {
    const hit = longestPrefix(p, exists);
    if (!hit) return undefined;
    const [prefix, rest] = hit;
    const to = map(prefix);
    if (to === undefined) return undefined;
    if (to === null) return null;
    return to + rest;
  };

  /**
   * A path written relative to this file, rewritten for the file's new folder and the target's new home. `exact`: the
   * whole path must name something in the old tree (a relative-looking token in prose or a table, such as the export
   * subpath `./web` of a package, names nothing there and is not a reference to the file's own folder).
   */
  const relink = (target, { dotted, exact = false }) => {
    const resolved = normalize(join(oldDir, target));
    if (resolved === "." || resolved.startsWith("..")) return undefined;
    const hit = longestPrefix(resolved, exists);
    if (!hit) return undefined;
    const [prefix, rest] = hit;
    if (exact && rest && !/^[.,;:/]+$/.test(rest)) return undefined;
    let to = map(prefix);
    if (to === null) return null;
    if (to === undefined) {
      if (!moving) return undefined;
      to = prefix;
    }
    if (isPointer(to, removedAt)) return { pointer: to + rest };
    let rel = relative(newDir, to) || ".";
    if (dotted && !rel.startsWith(".")) rel = `./${rel}`;
    rel += target.endsWith("/") && !rest.endsWith("/") && !rel.endsWith("/") ? "/" : "";
    return { path: rel + rest };
  };

  // 1. Markdown and HTML links: the target is relative to the file (or, written docs/..., to the repository root).
  if (LINKED.test(file)) {
    const linkTarget = (raw) => {
      const bracketed = raw.startsWith("<") && raw.endsWith(">");
      const t = bracketed ? raw.slice(1, -1) : raw;
      if (!t || /^[#/{]/.test(t) || SCHEME.test(t)) return undefined;
      const cut = t.search(/[#?]/);
      const pathPart = cut === -1 ? t : t.slice(0, cut);
      const tail = cut === -1 ? "" : t.slice(cut);
      if (!pathPart) return undefined;
      let plain = pathPart;
      try {
        plain = decodeURI(pathPart);
      } catch {
        /* not encoded */
      }
      const encode = (p) => (plain !== pathPart ? encodeURI(p) : p);
      const wrap = (p) => (bracketed ? `<${p}>` : p);
      const dotted = pathPart.startsWith("./") || pathPart.startsWith("../");
      let r = relink(plain, { dotted });
      if (r === undefined && plain.startsWith("docs/") && !exists(normalize(join(oldDir, plain)))) {
        const to = mapRepoPath(plain);
        if (to === null) return null;
        if (to !== undefined) r = isPointer(to, removedAt) ? { pointer: to } : { path: to };
      }
      if (r === undefined || r === null) return r;
      if (r.pointer) return { pointer: r.pointer };
      const next = wrap(encode(r.path) + tail);
      return next === raw ? undefined : { path: next };
    };
    for (const m of text.matchAll(MD_LINK)) {
      const [whole, , label, raw] = m;
      const r = linkTarget(raw);
      const start = m.index + whole.lastIndexOf(raw);
      if (r === null) note(m.index, raw, "link to a folder whose files went to different homes");
      if (!r) continue;
      if (r.pointer) {
        if (dropPointer(r.pointer)) continue;
        // The label often repeats the path (`[\`docs/plans/x.md\`](../plans/x.md)`): it is rewritten too, once.
        const shown = (label.trim() || raw).replace(ROOT_TOKEN, (t) => {
          const to = mapRepoPath(t);
          return to && !dropPointer(to) ? to : t;
        });
        put(
          m.index,
          m.index + whole.length,
          shown.includes(r.pointer) ? shown : `${shown} (\`${r.pointer}\`)`,
        );
      } else put(start, start + raw.length, r.path);
    }
    for (const m of text.matchAll(REF_DEF)) {
      const [, head, raw] = m;
      const r = linkTarget(raw);
      if (r === null)
        note(m.index, raw, "reference link to a folder whose files went to different homes");
      if (!r || (r.pointer && dropPointer(r.pointer))) continue;
      put(m.index + head.length, m.index + head.length + raw.length, r.pointer ?? r.path);
    }
    for (const m of text.matchAll(HTML_ATTR)) {
      const [whole, , , raw] = m;
      const r = linkTarget(raw);
      if (!r || (r.pointer && dropPointer(r.pointer))) continue;
      const start = m.index + whole.lastIndexOf(raw);
      put(start, start + raw.length, r.pointer ?? r.path);
    }
  }

  // 2. Relative climbs anywhere (a code string, a backticked path in prose).
  for (const m of text.matchAll(CLIMB)) {
    const token = m[0];
    const start = m.index;
    if (taken(start, start + token.length)) continue;
    // A bare `./` or `../` names no file (it is the start of a glob or of path arithmetic): nothing to follow.
    if (/^(?:\.\.?\/)+$/.test(token)) continue;
    const r = relink(token, { dotted: true, exact: true });
    if (r === null) {
      note(start, token, "climb to a folder whose files went to different homes");
      continue;
    }
    if (r) {
      const value = r.pointer ?? r.path;
      if (r.pointer && dropPointer(r.pointer)) continue;
      if (r.pointer && CODE.test(file)) note(start, token, "code names a deleted document");
      if (value !== token) put(start, start + token.length, value);
      continue;
    }
    // A climb read from the repository root (or another base), not from this file: `join(appDir, "../../docs/x")`.
    if (moving) continue;
    const climbs = /^(?:\.\.?\/)+/.exec(token)[0];
    const tail = token.slice(climbs.length);
    if (!tail.startsWith("docs/")) continue;
    const to = mapRepoPath(tail);
    if (to === null)
      note(start, token, "root climb to a folder whose files went to different homes");
    if (!to || dropPointer(to)) continue;
    if (isPointer(to, removedAt) && CODE.test(file))
      note(start, token, "code names a deleted document");
    put(start, start + token.length, isPointer(to, removedAt) ? to : climbs + to);
  }

  // 3. Repo paths written from the root: docs/standards/ui.md.
  for (const m of text.matchAll(ROOT_TOKEN)) {
    const token = m[0];
    const start = m.index;
    if (taken(start, start + token.length)) continue;
    const to = mapRepoPath(token);
    if (to === null) {
      note(start, token, "names a folder whose files went to different homes");
      continue;
    }
    if (to === undefined || to === token || dropPointer(to)) continue;
    if (isPointer(to, removedAt) && CODE.test(file) && !isCommentAt(text, start))
      note(start, token, "code names a deleted document");
    put(start, start + token.length, to);
  }

  // 4. Code only: the same path inside a regular expression, and built from string parts.
  if (CODE.test(file)) {
    for (const m of text.matchAll(ESCAPED)) {
      const token = m[0];
      const start = m.index;
      if (taken(start, start + token.length)) continue;
      const to = mapRepoPath(unescapeRegex(token));
      if (to === null || (to && isPointer(to, removedAt))) {
        note(start, token, "a regular expression names a path that has no single new home");
        continue;
      }
      if (to) put(start, start + token.length, escapeRegex(to));
    }
    for (const m of text.matchAll(SEGMENTS)) {
      const [whole, q1, sep, q3, seg] = m;
      const p = `docs/${seg}`;
      if (exists(p) !== "dir" && exists(p) !== "file") continue;
      const to = map(p);
      if (to === undefined) continue;
      if (to === null || isPointer(to, removedAt)) {
        note(m.index, whole, "a path built from parts names a path that has no single new home");
        continue;
      }
      const parts = to.split("/");
      put(
        m.index,
        m.index + whole.length,
        parts.map((s, i) => (i === 0 ? `${q1}${s}${q1}` : `${q3}${s}${q3}`)).join(sep),
      );
    }
  }

  let out = text;
  for (const s of [...spans].sort((a, b) => b.start - a.start))
    out = out.slice(0, s.start) + s.value + out.slice(s.end);
  return { text: out, notes };
}

/** True when the index sits after `//` or `*` on its line (a comment, where a pointer is prose). */
function isCommentAt(text, index) {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  return /^\s*(?:\/\/|\*|\/\*|#)|\s\/\/\s/.test(text.slice(lineStart, index));
}
