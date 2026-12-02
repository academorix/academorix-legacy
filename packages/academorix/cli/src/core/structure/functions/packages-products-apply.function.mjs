// Academorix file contract:
// Purpose: applies the committed packages products plan (ACA-2841, Window B): git mv of every planned file, then every relative import, re-export, vi.mock path, relative path literal, CSS url(), package path string, exports-map target, workspace glob and lockfile entry that the move changes is rewritten, and the unit files a package misses are added.
// Boundary: idempotent (a move whose source is gone is skipped); edits tracked text outside docs/, .generated/structure/, vendored skills, fixtures and move registries; never changes a public specifier (an exports-map key) of a package.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import {
  applyPlan,
  planMove,
  relativeSpecifiers,
  resolveSpecifier,
  unitFiles,
  verifyResolves,
} from "./move-engine.function.mjs";
import { applyFixups, rewriteBaselines } from "./packages-apply.function.mjs";
import {
  loadProductsConfig,
  pendingAdds,
  pendingProductMoves,
  trackedFiles,
} from "./packages-products-plan.function.mjs";

const TEXT_CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const CSS = /\.css$/;

const readText = (file) => {
  try {
    const text = readFileSync(file, "utf8");
    return text.includes("\0") ? undefined : text;
  } catch {
    return undefined;
  }
};

/** The directories (every ancestor) of a list of paths, plus the root as ".". */
function dirIndex(files) {
  const dirs = new Set(["."]);
  for (const f of files)
    for (let cut = f.lastIndexOf("/"); cut > 0; cut = f.lastIndexOf("/", cut - 1))
      dirs.add(f.slice(0, cut));
  return dirs;
}

/**
 * Directory-level moves implied by a file map: an old directory whose every tracked file moved into one new directory (same remainders).
 * @returns Map(oldDir -> newDir), longest first when iterated by `longestPrefix`.
 */
export function dirMoves(files, moves) {
  const groups = new Map(); // oldDir -> { count, target, ok }
  const total = new Map();
  for (const f of files)
    for (let cut = f.lastIndexOf("/"); cut > 0; cut = f.lastIndexOf("/", cut - 1)) {
      const d = f.slice(0, cut);
      total.set(d, (total.get(d) ?? 0) + 1);
    }
  for (const [from, to] of moves) {
    for (let cut = from.lastIndexOf("/"); cut > 0; cut = from.lastIndexOf("/", cut - 1)) {
      const d = from.slice(0, cut);
      const rest = from.slice(cut);
      if (!to.endsWith(rest)) {
        const g = groups.get(d) ?? { count: 0, target: null, ok: true };
        g.ok = false;
        groups.set(d, g);
        continue;
      }
      const target = to.slice(0, to.length - rest.length);
      const g = groups.get(d) ?? { count: 0, target, ok: true };
      g.count += 1;
      if (g.target !== target) g.ok = false;
      groups.set(d, g);
    }
  }
  const out = new Map();
  for (const [d, g] of groups)
    if (g.ok && g.count === total.get(d) && g.target !== d) out.set(d, g.target);
  return out;
}

/** Maps a repo path through the file moves, then the longest moved directory prefix. */
export function makeMapper(moves, dirs) {
  const sorted = [...dirs.keys()].sort((a, b) => b.length - a.length);
  return (p) => {
    if (moves.has(p)) return moves.get(p);
    for (const d of sorted) {
      const to = dirs.get(d);
      if (p === d) return to;
      if (p.startsWith(`${d}/`)) {
        // a folder that moves into itself (`api` -> `api/functions`): a path already below the new folder is where it should be
        if (to.startsWith(`${d}/`) && (p === to || p.startsWith(`${to}/`))) return p;
        return `${to}${p.slice(d.length)}`;
      }
    }
    return p;
  };
}

// a path literal with a slash; a bare "." or ".." is never matched here (`split(".")` and `startsWith("..")` are not paths), a run of ".." arguments is UP_RUN
const LITERAL = /(["'`])(\.{1,2}\/[^"'`\n\r${}?\\]*)\1/g;
// `new URL(`../../x/${name}`, import.meta.url)`: a template literal that starts with a path
const URL_TEMPLATE = /new URL\(\s*`(\.{1,2}\/[^`$\n]*)(?=\$\{)/g;
const UP_RUN = /(["'])\.\.\1(?:\s*,\s*\1\.\.\1)*/g;
// a run of quoted strings that join into a repo path: `join(root, "packages", "academorix", "cli", "src", "x.mjs")`
const SEGMENT_RUN = /(["'])[^"'\n]+\1(?:\s*,\s*(["'])[^"'\n]+\2){2,}/g;
const QUOTED = /(["'])([^"'\n]+)\1/g;
// the calls whose ".." argument is a path
const PATH_CALLS = new Set(["resolve", "join", "URL"]);
const TEXT_FILE = /\.(?:jsonc?|ya?ml|sh|bash|md|mdx|html|toml|txt)$/i;
const REL_TOKEN = /(?<![A-Za-z0-9_@./-])(\.{1,2}\/[A-Za-z0-9_@./[\]()+-]*)/g;
const CSS_URL = /url\(\s*(["']?)(\.{1,2}\/[^)"']+)\1\s*\)/g;
const CSS_IMPORT = /@import\s+(?:url\()?\s*(["'])(\.{1,2}\/[^"']+)\1/g;

/** The name of the call whose argument list holds the character at `index` (`path.resolve(` is `resolve`), or "" at the top level. */
function calleeAt(text, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0 && i > index - 400; i--) {
    const c = text[i];
    if (c === ")") depth += 1;
    else if (c === "(") {
      if (depth === 0)
        return /([A-Za-z_$][\w$]*)\s*$/.exec(text.slice(Math.max(0, i - 40), i))?.[1] ?? "";
      depth -= 1;
    }
  }
  return "";
}

/**
 * Relative path strings that reach a moved file or folder, or sit in a file that moved: `new URL("../../x", import.meta.url)`, `resolve(here, "../../..")`,
 * `resolve(here, "..", "..", "..")`, a readFileSync path, a CSS `url()` or `@import`. Only a path that exists (as a tracked file or folder) is touched, and it is rewritten to
 * reach the same place from the file's new folder. Computed before the move, on the old tree.
 * @returns Map(file -> [{ spec, start, length, next }]) in the shape of the engine's edits.
 */
export function relativeLiteralEdits({ files, moves, map, exists, read, abs }) {
  const edits = new Map();
  for (const file of files) {
    const isCode = TEXT_CODE.test(file);
    const isCss = CSS.test(file);
    const isText = TEXT_FILE.test(file);
    if (!isCode && !isCss && !isText) continue;
    const text = read(file);
    if (!text || (!text.includes("..") && !text.includes("./"))) continue;
    const moved = moves.get(file) ?? file;
    const A = posix.dirname(file);
    const B = posix.dirname(moved);
    const taken = new Set();
    // a specifier the engine resolves is rewritten by the engine; one it cannot resolve (`x.md?raw`) is a path literal
    if (isCode)
      for (const s of relativeSpecifiers(text))
        if (resolveSpecifier(abs(file), s.spec)) taken.add(s.start);
    const list = [];
    const target = (lit) => {
      // a folder literal ends with a slash (`"../../x/"`): the folder is looked up without it
      const T = posix.normalize(posix.join(A, lit)).replace(/(.)\/$/, "$1");
      return T.startsWith("..") ? undefined : T;
    };
    const rewrite = (lit, T) => {
      const T2 = map(T);
      if (T2 === T && B === A) return undefined;
      // the text stays as written while it still reaches the same place from the new folder
      if (posix.normalize(posix.join(B, lit)).replace(/\/$/, "") === T2) return undefined;
      let next = posix.relative(B, T2) || ".";
      if (!next.startsWith(".")) next = `./${next}`;
      if (lit.endsWith("/") && !next.endsWith("/")) next = `${next}/`;
      return next === lit ? undefined : next;
    };
    // `new URL("../../x.json", import.meta.url)` may name a file that does not exist yet (a generated one) when its folder does
    const urlLiteralAt = (index) =>
      /new URL\(\s*$/.test(text.slice(Math.max(0, index - 20), index)) &&
      text.slice(index, index + 300).includes("import.meta.url");
    const scan = (re, group) => {
      for (const m of text.matchAll(re)) {
        const lit = m[group];
        const start = m.index + m[0].indexOf(lit);
        if (taken.has(start)) continue;
        // "./" and "../" alone are prefix tests (`startsWith("./")`), not paths
        if (re === LITERAL && (lit === "./" || lit === "../")) continue;
        const T = target(lit);
        if (T === undefined) continue;
        if (
          !exists(T) &&
          !(urlLiteralAt(m.index) && !lit.endsWith("/") && exists(posix.dirname(T)))
        )
          continue;
        const next = rewrite(lit, T);
        if (next) list.push({ spec: lit, start, length: lit.length, next });
      }
    };
    if (isCode) {
      scan(LITERAL, 2);
      // a template literal that starts with a path: `new URL(`../../x/${name}`, import.meta.url)`
      for (const m of text.matchAll(URL_TEMPLATE)) {
        const lit = m[1];
        const start = m.index + m[0].indexOf(lit);
        if (!text.slice(start, start + 300).includes("import.meta.url")) continue;
        const T = target(lit);
        if (T === undefined || !(exists(T) || exists(posix.dirname(T)))) continue;
        const next = rewrite(lit, T);
        if (next) list.push({ spec: lit, start, length: lit.length, next });
      }
      // `resolve(here, "..", "..", "..")`, `new URL("..", "..", import.meta.url)`: a run of ".." arguments climbs from the file's folder
      if (B !== A)
        for (const m of text.matchAll(UP_RUN)) {
          const before = text.slice(0, m.index).trimEnd().at(-1);
          const after = text.slice(m.index + m[0].length).trimStart()[0];
          if (!["(", ","].includes(before) || ![",", ")"].includes(after)) continue;
          const parts = m[0].split(/\s*,\s*/);
          if (parts.length === 1 && !PATH_CALLS.has(calleeAt(text, m.index))) continue;
          const n = parts.length;
          const T = posix.normalize(posix.join(A, ...Array(n).fill("..")));
          if (T.startsWith("..") || !exists(T)) continue;
          const back = posix.relative(B, map(T));
          if (!back || !back.split("/").every((x) => x === "..")) continue;
          const n2 = back.split("/").length;
          if (n2 === n) continue;
          const quote = m[1];
          const sep = /,\s*/.exec(m[0])?.[0] ?? ", ";
          list.push({
            spec: m[0],
            start: m.index,
            length: m[0].length,
            next: Array(n2).fill(`${quote}..${quote}`).join(sep),
          });
        }
    }
    if (isCode) {
      // `join(root, "packages", "academorix", "cli", "src", "x.mjs")`: the longest leading part of the run that is an existing path follows its move
      for (const run of text.matchAll(SEGMENT_RUN)) {
        const parts = [...run[0].matchAll(QUOTED)].map((q) => ({
          value: q[2],
          quote: q[1],
          start: run.index + q.index,
          length: q[0].length,
        }));
        const first = parts.findIndex((q) => q.value === "packages");
        if (first < 0) continue;
        const rest = parts.slice(first);
        for (let k = rest.length; k >= 1; k--) {
          const P = rest
            .slice(0, k)
            .map((q) => q.value)
            .join("/");
          if (!exists(P)) continue;
          const M = map(P);
          if (M !== P) {
            const quote = rest[0].quote;
            const sep =
              /,\s*/.exec(run[0].slice(rest[0].start - run.index + rest[0].length))?.[0] ?? ", ";
            const spanEnd = rest[k - 1].start + rest[k - 1].length;
            list.push({
              spec: text.slice(rest[0].start, spanEnd),
              start: rest[0].start,
              length: spanEnd - rest[0].start,
              next: M.split("/")
                .map((x) => `${quote}${x}${quote}`)
                .join(sep),
            });
          }
          break;
        }
      }
    }
    if (isCss) {
      scan(CSS_URL, 2);
      scan(CSS_IMPORT, 2);
    }
    if (isText) {
      // `../../academorix/cli/src/scripts/x.mjs` in a package.json script, `./src/http/index.ts` in an exports map, a link in a README
      for (const m of text.matchAll(REL_TOKEN)) {
        // a key of a package.json (an exports map, a glob key such as ./locales/*/x.json too) is a public specifier, never a path
        if (file.endsWith("/package.json")) {
          const open = text.lastIndexOf('"', m.index);
          const close = text.indexOf('"', m.index);
          const lineEnd = text.indexOf("\n", m.index);
          if (
            open >= 0 &&
            close > open &&
            (lineEnd < 0 || close < lineEnd) &&
            /^\s*:/.test(text.slice(close + 1))
          )
            continue;
        }
        let lit = m[1];
        let T;
        while (lit.length > 2) {
          const t = posix.normalize(posix.join(A, lit)).replace(/\/$/, "");
          if (!t.startsWith("..") && exists(t)) {
            T = t;
            break;
          }
          if (/[.,)\-/]$/.test(lit)) lit = lit.slice(0, -1);
          else break;
        }
        if (T === undefined) continue;
        const next = rewrite(lit, T);
        if (next)
          list.push({ spec: lit, start: m.index + m[0].indexOf(lit), length: lit.length, next });
      }
    }
    if (list.length) edits.set(file, list);
  }
  return edits;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The files whose text is never rewritten: records, registries, plans, vendored skills, fixtures, the lockfile (its own step) and applied migrations. */
function skipped(cfg, rel) {
  return (
    cfg.noRewrite.some((p) => rel === p || rel.startsWith(p)) ||
    /(^|\/)migrations\//.test(rel) ||
    /\.(?:png|jpe?g|gif|webp|avif|ico|icns|svgz|pdf|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|zip|gz|tgz|glb|gltf|bin|wasm)$/i.test(
      rel,
    )
  );
}

/**
 * Rewrites path strings in tracked text: `packages/<scope>/<name>/...` anywhere (a moved file, or a moved folder as a prefix), and package-relative
 * paths (`src/http/index.ts`, `./css/theme.css`, `pictograms.ts` at a package root) inside the package that owns them.
 * @param oldToNew - Map(old repo path -> new repo path) of files; @param map - maps any repo path (file or folder).
 * @param roots - [{ oldRoot, newRoot, relMoves: Map(oldRel -> newRel), relDirs: Map(oldRelDir -> newRelDir) }]
 * @returns the repo-relative files changed.
 */
export function rewriteTokens(repoRoot, cfg, files, map, roots) {
  const changed = [];
  const repoToken = /(?<![A-Za-z0-9_@-])packages\/[A-Za-z0-9_@./[\]()+-]+/g;
  const byNewRoot = new Map(roots.map((r) => [r.newRoot, r]));
  const ownerOf = (rel) => {
    for (const r of byNewRoot.values()) if (rel.startsWith(`${r.newRoot}/`)) return r;
    return undefined;
  };
  const keyRe = new Map();
  const relRegex = (owner) => {
    if (keyRe.has(owner.newRoot)) return keyRe.get(owner.newRoot);
    const keys = [...new Set([...owner.relMoves.keys(), ...owner.relDirs.keys()])].filter(
      (k) => owner.relMoves.get(k) !== k && !k.startsWith(".."),
    );
    // longest first so a file wins over its folder prefix
    keys.sort((a, b) => b.length - a.length);
    const withSlash = keys.filter((k) => k.includes("/"));
    // a single word without a dot is a folder name (`css`): it only counts when a slash follows
    const item = (k) =>
      !k.includes("/") && !k.includes(".") ? `${escapeRe(k)}(?=\\/)` : escapeRe(k);
    const make = (list, allowDot) =>
      list.length
        ? new RegExp(
            `(?<![A-Za-z0-9_@./-])${allowDot ? "(?:\\.\\/)?" : ""}(${list.map(item).join("|")})(?![A-Za-z0-9_-])`,
            "g",
          )
        : null;
    const r = { code: make(withSlash, false), config: make(keys, true) };
    keyRe.set(owner.newRoot, r);
    return r;
  };
  const lookupRel = (owner, token) => {
    let k = token;
    while (k) {
      if (owner.relMoves.has(k)) return { k, next: owner.relMoves.get(k) };
      let hit;
      for (const [d, nd] of owner.relDirs) {
        if ((k === d || k.startsWith(`${d}/`)) && (!hit || d.length > hit.d.length))
          hit = { d, nd };
      }
      if (hit) return { k, next: `${hit.nd}${k.slice(hit.d.length)}` };
      if (k.endsWith(".") || k.endsWith("-")) k = k.slice(0, -1);
      else break;
    }
    return undefined;
  };
  for (const rel of files) {
    if (skipped(cfg, rel) || rel === "pnpm-lock.yaml") continue;
    const abs = join(repoRoot, rel);
    const text = readText(abs);
    if (!text) continue;
    // the keys of a package.json (an exports map above all) are public specifiers, never paths: only its values follow a move
    const keys = [];
    let out = rel.endsWith("/package.json")
      ? text.replace(
          /"(?:[^"\\\n]|\\.)*"(?=\s*:)/g,
          (key) => `"@@manifest-key-${keys.push(key) - 1}@@"`,
        )
      : text;
    if (text.includes("packages/")) {
      out = out.replace(repoToken, (m) => {
        let k = m;
        while (k) {
          const next = map(k);
          if (next !== k) return `${next}${m.slice(k.length)}`;
          if (/[.\-/]$/.test(k)) k = k.slice(0, -1);
          else break;
        }
        return m;
      });
    }
    const owner = ownerOf(rel);
    if (owner) {
      const rest = rel.slice(owner.newRoot.length + 1);
      const rootLevel = !rest.includes("/");
      const re = relRegex(owner);
      const regex = rootLevel || rest.startsWith("scripts/") ? re.config : re.code;
      if (regex) {
        out = out.replace(regex, (m, key) => {
          const hit = lookupRel(owner, key);
          if (!hit) return m;
          const next = hit.next;
          // keep a leading ./ when the old token had one
          const lead = m.startsWith("./") ? "./" : "";
          // do not touch the middle of a longer token (a trailing path char)
          return `${lead}${next}${key.slice(hit.k.length)}`;
        });
      }
    }
    if (keys.length) out = out.replace(/"@@manifest-key-(\d+)@@"/g, (_, i) => keys[Number(i)]);
    if (out !== text) {
      writeFileSync(abs, out);
      changed.push(rel);
    }
  }
  return changed;
}

/** The lowest common directory of a list of file paths (posix, relative). */
export function commonDir(paths) {
  const dirs = paths.map((p) => posix.dirname(p).split("/"));
  let common = dirs[0] ?? [];
  for (const d of dirs.slice(1)) {
    let i = 0;
    while (i < common.length && i < d.length && common[i] === d[i]) i += 1;
    common = common.slice(0, i);
  }
  return common.join("/") || ".";
}

/** The entry files named by a tsdown config (`entry: [...]` or `entry: { name: "..." }`), or null when it names none. */
export function tsdownEntries(text) {
  const m = /entry\s*:\s*([[{])/.exec(text);
  if (!m) return null;
  const open = m[1];
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  let end = -1;
  for (let i = m.index + m[0].length - 1; i < text.length; i++) {
    if (text[i] === open) depth += 1;
    else if (text[i] === close && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const body = text.slice(m.index + m[0].length, end);
  const out = [];
  for (const s of body.matchAll(/["'`]([^"'`]+)["'`]/g)) {
    const e = s[1].replace(/^\.\//, "");
    if (e.startsWith("!") || !/\.[cm]?[tj]sx?$/.test(e)) continue;
    // a glob entry stands for the files of its folder: the folder is what the common root sees
    out.push(
      e.includes("*")
        ? `${e
            .split("/")
            .slice(
              0,
              e.split("/").findIndex((p) => p.includes("*")),
            )
            .join("/")}/_.ts`
        : e,
    );
  }
  return out.length ? out : null;
}

/** The dist path (types and default) of a source file given the common root of the entries: unbundled output mirrors the source tree below that root. */
export function distOf(sourceRel, root) {
  const below = root === "." ? sourceRel : posix.relative(root, sourceRel);
  const stem = below.replace(/\.[cm]?[tj]sx?$/, "");
  return { types: `./dist/${stem}.d.mts`, default: `./dist/${stem}.mjs` };
}

/**
 * package.json exports and main/types after the move: the `academorix-source` targets are rewritten by the path pass; the dist targets follow the common root of the tsdown entries.
 * @returns the new text, or the same text when nothing changes.
 */
export function fixDistTargets(pkgText, tsdownText) {
  const entries = tsdownEntries(tsdownText ?? "");
  if (!entries) return pkgText;
  const root = commonDir(entries);
  let pkg;
  try {
    pkg = JSON.parse(pkgText);
  } catch {
    return pkgText;
  }
  const replaced = new Map();
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    const src = value["academorix-source"];
    if (typeof src === "string" && src.startsWith("./src/")) {
      const want = distOf(src.slice(2), root);
      for (const key of ["types", "default"])
        if (typeof value[key] === "string" && value[key] !== want[key])
          replaced.set(value[key], want[key]);
    }
    for (const v of Object.values(value)) visit(v);
  };
  visit(pkg.exports);
  if (!replaced.size) return pkgText;
  // one pass over the text, so a new target is never rewritten again as an old one
  const keys = [...replaced.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return pkgText.replace(
    new RegExp(`"(${keys.join("|")})"`, "g"),
    (_, k) => `"${replaced.get(k)}"`,
  );
}

/** The workspace globs: one `packages/*` + `/*` line instead of a line per product folder. */
export function fixWorkspaceGlobs(text) {
  const lines = text.split("\n");
  const out = [];
  let inserted = lines.some((l) => /^\s*-\s*["']packages\/\*\/\*["']\s*$/.test(l));
  for (const line of lines) {
    if (/^\s*-\s*["']packages\/(?:[a-z0-9-]+)\/\*["']\s*$/.test(line)) {
      if (!inserted) {
        out.push('  - "packages/*/*"');
        inserted = true;
      }
      continue;
    }
    if (/^\s*#\s*Product packages \(product boundaries/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n");
}

/** The lockfile after package moves: importer keys, link: targets, importer order. `homes` is `{ oldPackagePath: newPackagePath }`. */
export function fixLockfile(text, homes) {
  const lines = text.split("\n");
  // the lockfile has two documents (the environment lock first); the importers of the workspace are in the last one
  const start = lines.lastIndexOf("importers:");
  if (start < 0) return text;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++)
    if (/^\S/.test(lines[i])) {
      end = i;
      break;
    }
  const tail = lines.slice(end);
  const blocks = [];
  const lead = [];
  for (const line of lines.slice(start + 1, end)) {
    const m = /^ {2}([^\s].*):$/.exec(line);
    if (m) blocks.push({ key: m[1], lines: [line] });
    else if (blocks.length) blocks.at(-1).lines.push(line);
    else lead.push(line);
  }
  const head = [...lines.slice(0, start + 1), ...lead];
  const newKey = (key) => homes[key] ?? key;
  const oldKeys = blocks.map((b) => b.key);
  const wasSorted = oldKeys.every((k, i) => i === 0 || oldKeys[i - 1] <= k);
  for (const b of blocks) {
    const imp = b.key;
    b.newKey = newKey(imp);
    b.lines = b.lines.map((l, i) => {
      if (i === 0) return `  ${b.newKey}:`;
      return l.replace(/(version:\s*link:)(\S+)/, (all, pre, rel) => {
        const target = posix.normalize(posix.join(imp, rel));
        const moved = homes[target];
        if (!moved && b.newKey === imp) return all;
        const next = posix.relative(b.newKey, moved ?? target);
        return `${pre}${next}`;
      });
    });
  }
  if (wasSorted) blocks.sort((a, b) => (a.newKey < b.newKey ? -1 : a.newKey > b.newKey ? 1 : 0));
  return [...head, ...blocks.flatMap((b) => b.lines), ...tail].join("\n");
}

/** The text of a new unit file. */
export function unitFileText(add, pkgName, licenseText) {
  switch (add.kind) {
    case "changelog":
      return `# ${pkgName}\n\n## Unreleased\n\n- File added (repo layout, Window B)\n`;
    case "license":
      return licenseText;
    case "readme":
      return `# ${pkgName}\n\nSee \`AGENTS.md\` for what this package holds and the rules for changing it, and \`package.json\` for its public entry points.\n`;
    case "tsconfig":
      return `{\n  "extends": "../../../tsconfig.base.json",\n  "include": ["src", "bin"]\n}\n`;
    case "vitest":
      return `import { defineConfig } from "vitest/config";\n\n// Workspace packages resolve to src/ in tests through the \`academorix-source\` export condition (as in every package).\nexport default defineConfig({\n  ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },\n});\n`;
    default:
      return "";
  }
}

/**
 * The text a bundler import the move engine cannot resolve (`x.md?raw`, `x.css?url`: the engine does not strip the query) gets when its file moves: it keeps meaning the same place, so the relative path is rewritten to the same target (mapped when the target moves too).
 * A relative specifier without a query that the engine cannot resolve is data (a code sample in a fixture or a template string) and stays as written.
 * @param {{ file: string, spec: string }[]} unresolved the engine's list: the file's old repo path and the specifier as written
 * @param {(path: string) => string} finalOf the new repo path of a file (itself when it does not move)
 * @param {(path: string) => string} map the new repo path of any path (itself when it does not move)
 * @returns `{ file, spec, next }` per specifier whose text changes; `file` is the new repo path.
 */
export function retargetUnresolved(unresolved, finalOf, map) {
  const out = [];
  for (const u of unresolved) {
    const query = /\?[A-Za-z]+$/.exec(u.spec)?.[0];
    if (!u.spec.startsWith(".") || !query) continue;
    const bare = u.spec.slice(0, u.spec.length - query.length);
    const target = posix.normalize(posix.join(posix.dirname(u.file), bare)).replace(/\/$/, "");
    const file = finalOf(u.file);
    let next = posix.relative(posix.dirname(file), map(target)) || ".";
    if (!next.startsWith(".")) next = `./${next}`;
    if (bare.endsWith("/") && !next.endsWith("/")) next = `${next}/`;
    if (`${next}${query}` !== u.spec) out.push({ file, spec: u.spec, next: `${next}${query}` });
  }
  return out;
}

/**
 * Removes the folders a move left empty, each up to (not including) its package's `packages/<product>/<package>` folder; a folder with anything in it stays (rmdir never removes content).
 * @param {string} repoRoot the repository root
 * @param {{ from: string }[]} moves the moves that were applied (repo paths)
 * @returns how many folders were removed
 */
export function pruneEmptyDirs(repoRoot, moves) {
  if (!repoRoot || resolve(repoRoot) === resolve("/"))
    throw new Error("pruneEmptyDirs: no repo root");
  let removed = 0;
  // deepest first, so a parent is empty by the time it is tried
  const dirs = [...new Set(moves.map((m) => posix.dirname(m.from)))].sort(
    (a, b) => b.length - a.length,
  );
  for (const dir of dirs) {
    let d = dir;
    while (d.startsWith("packages/") && d.split("/").length > 3) {
      try {
        rmdirSync(join(repoRoot, d));
        removed += 1;
      } catch {
        break;
      }
      d = posix.dirname(d);
    }
  }
  return removed;
}

/**
 * Applies the pending moves and adds of a plan.
 * @returns what changed, for the command to print.
 */
export function applyProductMoves(repoRoot, plan, cfg = loadProductsConfig()) {
  const pending = pendingProductMoves(repoRoot, plan);
  const adds = pendingAdds(repoRoot, plan);
  const result = { moved: pending.length, added: 0, addedPaths: [], tokenFiles: [] };
  if (!pending.length && !adds.length) return result;
  const files = trackedFiles(repoRoot);
  const homes = Object.fromEntries(
    Object.entries(plan.packages)
      .filter(([k, p]) => p.home !== k)
      .map(([k, p]) => [k, p.home]),
  );
  if (pending.length) {
    const unitDir = join(repoRoot, "packages");
    const strip = (p) => p.slice("packages/".length);
    const moved = new Set(pending.map((m) => strip(m.from)));
    const map = {
      moves: pending.map((m) => ({ from: strip(m.from), to: strip(m.to) })),
      keep: unitFiles(unitDir).filter((f) => !moved.has(f)),
    };
    const engine = planMove({
      repo: repoRoot,
      unit: "packages",
      map,
      scan: ["services", "apps", "packages", "tools", "ci", "tests", "infra", "workers"],
      protectedPaths: [],
      headers: false,
    });
    const fileMoves = new Map(pending.map((m) => [m.from, m.to]));
    const dirs = dirMoves(files, fileMoves);
    // a top-level src folder that moves under core/ moves as a whole, whatever its files do inside it (a renamed file does not break the folder)
    for (const m of pending) {
      const f = /^(packages\/[^/]+\/[^/]+)\/src\/([^/]+)\//.exec(m.from);
      const t = /^(packages\/[^/]+\/[^/]+)\/src\/core\/([^/]+)\//.exec(m.to);
      if (f && t && f[2] === t[2] && !dirs.has(`${f[1]}/src/${f[2]}`) && f[2] !== "core")
        dirs.set(`${f[1]}/src/${f[2]}`, `${t[1]}/src/core/${t[2]}`);
    }
    // a package that changes its product folder moves as a whole, whatever its files do inside it
    for (const [k, h] of Object.entries(homes)) dirs.set(k, h);
    const mapper = makeMapper(fileMoves, dirs);
    const fileSet = new Set(files);
    const dirSet = dirIndex(files);
    const exists = (p) => fileSet.has(p) || dirSet.has(p);
    const scanFiles = files.filter((f) => !skipped(cfg, f));
    const extra = relativeLiteralEdits({
      files: scanFiles,
      moves: fileMoves,
      map: mapper,
      exists,
      read: (f) => readText(join(repoRoot, f)),
      abs: (f) => join(repoRoot, f),
    });
    const absOf = (rel) => join(repoRoot, rel);
    const byFile = new Map(engine.edits.map((e) => [e.file, e]));
    // the engine already rewrote every resolved import specifier; drop an edit that touches the same text
    for (const [rel, changes] of extra) {
      const file = absOf(rel);
      const known = byFile.get(file);
      if (known) {
        const taken = new Set(known.changes.map((c) => c.start));
        known.changes.push(...changes.filter((c) => !taken.has(c.start)));
      } else {
        const entry = { file, changes };
        engine.edits.push(entry);
        byFile.set(file, entry);
      }
    }
    // the old text of package files, for the dist fix after the path pass
    const packageTexts = new Map();
    for (const [k, p] of Object.entries(plan.packages)) {
      packageTexts.set(k, {
        pkg: readText(absOf(`${k}/package.json`)),
        tsdown: readText(absOf(`${k}/tsdown.config.ts`)),
        home: p.home,
      });
    }
    // the specifiers that already did not resolve before the move (code samples in test strings, missing files): this move does not break them
    const missingBefore = verifyResolves(
      repoRoot,
      [...engine.edits.map((e) => e.file), ...engine.moves.map((m) => m.from)].filter(
        (f) => TEXT_CODE.test(f) && existsSync(f),
      ),
    );
    applyPlan(engine, { repo: repoRoot });
    // bundler imports the engine could not resolve keep pointing at the same place from the new folder
    const movedTo = new Map(
      engine.moves.map((m) => [posix.relative(repoRoot, m.from), posix.relative(repoRoot, m.to)]),
    );
    const retargets = retargetUnresolved(engine.unresolved, (f) => movedTo.get(f) ?? f, mapper);
    for (const r of retargets) {
      const abs = join(repoRoot, r.file);
      const text = readText(abs);
      if (text === undefined) continue;
      const quoted = new RegExp(`(["'\`])${escapeRe(r.spec)}(?=\\1)`, "g");
      const out = text.replace(quoted, (_m, q) => `${q}${r.next}`);
      if (out !== text) writeFileSync(abs, out);
    }
    // path strings
    const roots = Object.entries(plan.packages).map(([oldRoot, p]) => {
      const relMoves = new Map();
      for (const m of p.moves) {
        const a = m.from.slice(oldRoot.length + 1);
        const b = m.to.slice(p.home.length + 1);
        relMoves.set(a, b);
      }
      const relDirs = new Map();
      for (const [d, nd] of dirs)
        if (d.startsWith(`${oldRoot}/`) && nd.startsWith(`${p.home}/`))
          relDirs.set(d.slice(oldRoot.length + 1), nd.slice(p.home.length + 1));
      return { oldRoot, newRoot: p.home, relMoves, relDirs };
    });
    const after = trackedFiles(repoRoot);
    // root-level entries that did not move still resolve; only moved keys are rewritten (filtered in relRegex)
    const changed = rewriteTokens(repoRoot, cfg, after, mapper, roots);
    result.tokenFiles = changed;
    // exports maps: dist targets follow the entries
    for (const texts of packageTexts.values()) {
      const pkgFile = absOf(`${texts.home}/package.json`);
      const tsdownFile = absOf(`${texts.home}/tsdown.config.ts`);
      const pkgNow = readText(pkgFile);
      const tsdownNow = readText(tsdownFile);
      if (!pkgNow || !tsdownNow) continue;
      const out = fixDistTargets(pkgNow, tsdownNow);
      if (out !== pkgNow) writeFileSync(pkgFile, out);
    }
    // baselines and the earlier plans keep their keys current
    rewriteBaselines(repoRoot, fileMoves);
    pruneEmptyDirs(repoRoot, pending);
    // a fixup that names an `after` path waits until that path exists (its package is moved)
    const fixups = applyFixups(
      repoRoot,
      (cfg.fixups ?? []).filter((f) => !f.after || existsSync(join(repoRoot, f.after))),
    );
    result.fixupsApplied = fixups.applied.length;
    result.fixupsUnmatched = fixups.unmatched;
    result.folderReaders = engine.folderReaders;
    result.unresolvedInMovedFiles = engine.unresolved;
    result.specifiersRewritten = engine.summary.specifiersRewritten;
    const finalOf = (f) => engine.moves.find((m) => m.from === f)?.to ?? f;
    const touched = [
      ...new Set([...engine.edits.map((e) => finalOf(e.file)), ...engine.moves.map((m) => m.to)]),
    ].filter((f) => TEXT_CODE.test(f) && existsSync(f));
    // a specifier that did not resolve before the move and still means the same place is not broken by it (the list above reports it)
    const stillMissing = new Set([
      ...retargets.map((r) => `${r.file}: ${r.next}`),
      ...missingBefore.map((entry) => {
        const at = entry.indexOf(": ");
        const file = entry.slice(0, at);
        return `${movedTo.get(file) ?? file}: ${entry.slice(at + 2)}`;
      }),
    ]);
    result.broken = verifyResolves(repoRoot, touched).filter((entry) => {
      if (stillMissing.has(entry)) return false;
      const at = entry.indexOf(": ");
      const spec = entry.slice(at + 2);
      if (!/\?[A-Za-z]+$/.test(spec)) return true;
      return !resolveSpecifier(
        resolve(repoRoot, entry.slice(0, at)),
        spec.replace(/\?[A-Za-z]+$/, ""),
      );
    });
    // workspace globs and lockfile
    const ws = join(repoRoot, "pnpm-workspace.yaml");
    const wsText = readText(ws);
    if (wsText) {
      const out = fixWorkspaceGlobs(wsText);
      if (out !== wsText) writeFileSync(ws, out);
    }
    if (Object.keys(homes).length) {
      const lock = join(repoRoot, "pnpm-lock.yaml");
      const lockText = readText(lock);
      if (lockText) {
        const out = fixLockfile(lockText, homes);
        if (out !== lockText) writeFileSync(lock, out);
      }
    }
  }
  // the unit files a package misses
  const license = readText(join(repoRoot, "LICENSE")) ?? "";
  for (const a of pendingAdds(repoRoot, plan)) {
    const pkgDir = a.path.split("/").slice(0, 3).join("/");
    let name = pkgDir;
    try {
      name =
        JSON.parse(readFileSync(join(repoRoot, pkgDir, "package.json"), "utf8")).name ?? pkgDir;
    } catch {
      /* the package.json is read for the name only */
    }
    mkdirSync(dirname(join(repoRoot, a.path)), { recursive: true });
    writeFileSync(join(repoRoot, a.path), unitFileText(a, name, license));
    result.added += 1;
    result.addedPaths.push(a.path);
  }
  if (result.addedPaths.length)
    execFileSync("git", ["-C", repoRoot, "add", "-N", "--", ...result.addedPaths], {
      stdio: "ignore",
    });
  return result;
}
