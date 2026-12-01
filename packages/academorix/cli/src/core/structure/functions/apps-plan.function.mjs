// Academorix file contract:
// Purpose: plans the move of every app to the 19 Nov layout (apps/academorix/docs/src/internal/standards/repo-layout.md section 4): code under src/{boot,build,components/<name>/,constants,functions,hooks,stores,types,styles}, tests in __tests__ beside their subject, framework paths kept.
// Boundary: pure planning: reads the tracked file list and file texts, writes nothing; the rules per app come from src/config/structure/apps-layout.json; a file no rule names stays where it is.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 4, an app) and packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { planRefine } from "./apps-refine.function.mjs";

export const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
/** The kind folders of an app's src/ (the standard's list, plus hooks/ for shared hooks). */
export const KIND_FOLDERS = [
  "boot",
  "build",
  "components",
  "constants",
  "functions",
  "hooks",
  "stores",
  "types",
  "styles",
];
// Second extensions that belong to the same component (`foo.props.ts`, `foo.module.css`).
const COMPANION = /\.(?:test|spec|props|module|stories|styles|model|story)$/;

/** The name a file is grouped under: the basename without its extensions and companion suffixes. */
export function stemOf(name) {
  let s = name.replace(/\.d\.[cm]?ts$/, "").replace(/\.[^.]+$/, "");
  while (COMPANION.test(s)) s = s.replace(COMPANION, "");
  return s;
}

/** True when a module exports types only (no value an import could call). */
export function typesOnly(text) {
  const body = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  if (!/\bexport\b/.test(body)) return false;
  const value =
    /\bexport\s+(?:default\b|const\b|let\b|var\b|function\b|async\b|class\b|enum\b|abstract\b|\{(?!\s*type\b)|\*)/;
  return !value.test(body);
}

/**
 * The kind folder of one source file, from its name first and its text second.
 * Pure: `text` is the file's content (empty for a binary or unreadable file).
 */
export function kindOf(name, text = "") {
  const stem = stemOf(name);
  if (/\.d\.[cm]?ts$/.test(name)) return "types";
  if (/\.(?:css|scss)$/.test(name)) return "styles";
  if (name.endsWith(".json")) return "constants";
  if (/^use-[a-z0-9-]+$/.test(stem)) return "hooks";
  if (/(?:^|[.-])types?$/.test(stem)) return "types";
  // a store holds state a screen subscribes to: zustand, or a hand-made store named one (a "file-store" driver is not)
  if (
    /\bfrom\s+["']zustand(?:\/[\w-]+)?["']/.test(text) ||
    (/(?:^|[.-])stores?$/.test(stem) &&
      /\buseSyncExternalStore\b|\bsubscribe\s*[(:=]|\bcreateStore\b|\blisteners\b/.test(text))
  )
    return "stores";
  if (/(?:^|[.-])(?:constants?|strings|copy|tokens|catalogue|catalog)$/.test(stem))
    return "constants";
  if (/^boot(?:-|$)/.test(stem)) return "boot";
  if (
    /\.[cm]?tsx$/.test(name) &&
    /\bexport\s+(?:default\s+)?function\s+[A-Z]|\bexport\s+const\s+[A-Z]\w*\s*(?::[^=]+)?=\s*(?:\(|function|React\.|memo|forwardRef)/.test(
      text,
    )
  )
    return "components";
  if (CODE.test(name) && typesOnly(text)) return "types";
  return "functions";
}

const dirOf = (p) => posix.dirname(p);
const baseOf = (p) => posix.basename(p);

/**
 * Where a non-test file goes under one source rule. `rest` is its path below the rule's `from`; `src` the app's src root.
 * Kinds: `components` (a flat file gets its own <name>/ folder; folders stay), `lib` and `module` (each file to the folder
 * of its kind; a lib sub-folder or a module name becomes a sub-folder there), `styles` / `types` / `build` / `boot` /
 * `constants` / `functions` (the whole tree under that kind folder, below `name` when given), `loose` (the files directly
 * in `from`: entries kept, the rest classified as lib files; sub-folders are left to other rules), `assets` (the whole tree
 * to `to`, for a folder that is renamed as it is, `tests/` to `__tests__/`) and `file` (one path to `to`). A rule's own
 * `src` replaces the app's (an app with more than one project inside).
 */
export function targetOf(rule, rest, text, appSrc) {
  const src = rule.src ?? appSrc;
  const name = baseOf(rest);
  const sub = dirOf(rest) === "." ? "" : dirOf(rest);
  const join = (...parts) => posix.join(src, ...parts.filter(Boolean));
  switch (rule.kind) {
    case "components": {
      if (sub) return join("components", rest);
      if (/^index\.[cm]?[jt]sx?$/.test(name)) return join("components", name);
      const kind = kindOf(name, text);
      if (kind === "hooks") return join("hooks", name);
      return join("components", stemOf(name), name);
    }
    case "lib":
    case "module": {
      const kind = kindOf(name, text);
      const group = rule.kind === "module" ? posix.join(rule.name, sub) : sub;
      if (kind === "components") return join("components", group || stemOf(name), name);
      return join(kind, group, name);
    }
    case "loose": {
      if (sub) return null;
      return join(kindOf(name, text), name);
    }
    case "styles":
    case "types":
    case "build":
    case "boot":
    case "constants":
    case "functions":
      return join(rule.kind, rule.name ?? "", rest);
    case "assets":
      return posix.join(rule.to, rest);
    case "file":
      return rule.to;
    default:
      throw new Error(`apps layout: unknown rule kind ${rule.kind}`);
  }
}

/** The rule that owns a path, or null: the longest `from` prefix wins; `loose` owns only the files directly in its folder. */
export function ruleFor(rules, rel) {
  let best = null;
  for (const r of rules) {
    if (!rel.startsWith(r.from)) continue;
    if (r.kind === "file" && rel !== r.from) continue;
    if (r.kind === "loose" && rel.slice(r.from.length).includes("/")) continue;
    if (!best || r.from.length > best.from.length) best = r;
  }
  return best;
}

/** The path of a test's subject beside it (`x.test.ts` -> `x.ts` or `x.tsx`), or in the folder above `__tests__/`. */
export function subjectOf(rel, files) {
  const dir = dirOf(rel);
  const home = baseOf(dir) === "__tests__" ? dirOf(dir) : dir;
  const stem = baseOf(rel).replace(TEST, "");
  const found = [];
  for (const ext of [".ts", ".tsx", ".mts", ".mjs", ".js", ".jsx", ".cjs"]) {
    const p = posix.join(home, `${stem}${ext}`);
    if (files.has(p)) found.push(p);
  }
  return found[0] ?? null;
}

/**
 * Plans one app. `files` are the tracked paths relative to the app; `read(rel)` returns a file's text ("" when unreadable).
 * @returns {{ moves: { from: string, to: string }[], notes: string[] }} moves sorted by `from`; a file already in place is absent.
 */
export function planApp(config, files, read) {
  const src = config.src ?? "src";
  const appSrc = src;
  const rules = config.rules ?? [];
  const keep = config.keep ?? [];
  const entries = new Set(config.entries ?? []);
  const testDirs = config.testsInto ?? [];
  const all = new Set(files);
  const kept = (rel) =>
    entries.has(rel) || keep.some((k) => (k.endsWith("/") ? rel.startsWith(k) : rel === k));
  const target = new Map();
  const notes = [];
  // 1. every non-test file a rule owns
  for (const rel of [...files].sort()) {
    if (TEST.test(rel) || kept(rel)) continue;
    const rule = ruleFor(rules, rel);
    if (!rule) continue;
    const to = targetOf(rule, rel.slice(rule.from.length), CODE.test(rel) ? read(rel) : "", src);
    if (to && to !== rel) target.set(rel, to);
  }
  // 2. collisions: the first path (sorted) keeps the place; a later lib or module file falls back to functions/
  const taken = new Map();
  for (const rel of [...files].sort()) {
    const to = target.get(rel) ?? (TEST.test(rel) ? null : rel);
    if (!to) continue;
    if (!taken.has(to)) {
      taken.set(to, rel);
      continue;
    }
    const rule = ruleFor(rules, rel);
    const fallback = posix.join(
      rule?.src ?? src,
      "functions",
      rule?.name ?? "",
      rel.slice((rule?.from ?? "").length),
    );
    if (target.has(rel) && !taken.has(fallback) && !all.has(fallback)) {
      target.set(rel, fallback);
      taken.set(fallback, rel);
      notes.push(`${rel}: ${to} is taken by ${taken.get(to)}; placed at ${fallback}`);
    } else {
      target.delete(rel);
      notes.push(`${rel}: ${to} is taken by ${taken.get(to)}; left in place`);
    }
  }
  // The folder a folder's files move to: the one target folder its direct files share, else the rule's kind folder.
  const homeOf = (own) => {
    if (ruleFor(rules, posix.join(own, "x.ts"))?.kind === "loose") return own;
    const dirs = new Set(
      [...target].filter(([f]) => !TEST.test(f) && dirOf(f) === own).map(([, t]) => dirOf(t)),
    );
    if (dirs.size === 1) return [...dirs][0];
    const r = ruleFor(rules, posix.join(own, "x.ts"));
    if (!r) return own;
    const sub = `${own}/`.startsWith(r.from)
      ? `${own}/`.slice(r.from.length).replace(/\/$/, "")
      : "";
    const home = r.src ?? appSrc;
    switch (r.kind) {
      case "lib":
        return posix.join(home, "functions", sub);
      case "module":
        return posix.join(home, "functions", r.name, sub);
      case "components":
        return posix.join(home, "components", sub);
      case "assets":
        return posix.join(r.to, sub);
      default:
        return posix.join(home, r.kind, r.name ?? "", sub);
    }
  };
  // 3. tests: beside their subject's new place, in __tests__/
  for (const rel of [...files].sort()) {
    if (!TEST.test(rel) || kept(rel)) continue;
    const rule = ruleFor(rules, rel);
    const inScope = rule || testDirs.some((d) => rel.startsWith(d));
    if (!inScope) continue;
    const subject = subjectOf(rel, all);
    const own = baseOf(dirOf(rel)) === "__tests__" ? dirOf(dirOf(rel)) : dirOf(rel);
    const home = subject ? dirOf(target.get(subject) ?? subject) : homeOf(own);
    const dir = home.replace(/\/$/, "");
    // a test whose home is a tests folder of its own (`tests/` renamed `__tests__/`) is not nested again
    const to =
      baseOf(dir) === "__tests__"
        ? posix.join(dir, baseOf(rel))
        : posix.join(dir, "__tests__", baseOf(rel));
    if (to === rel) continue;
    if (taken.has(to) || all.has(to)) {
      notes.push(`${rel}: ${to} exists; left in place`);
      continue;
    }
    taken.set(to, rel);
    target.set(rel, to);
  }
  const moves = [...target]
    .map(([from, to]) => ({ from, to }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  return { moves, notes };
}

/** The tracked files of one app, relative to it. */
export function trackedFiles(repoRoot, appDir) {
  const out = execFileSync("git", ["ls-files", "-z", "--", appDir], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  return out
    .split("\0")
    .filter(Boolean)
    .filter((f) => existsSync(posix.join(repoRoot, f)))
    .map((f) => f.slice(appDir.length + 1));
}

/** The tracked files of one app at a commit, relative to it. */
export function filesAt(repoRoot, ref, appDir) {
  const out = execFileSync("git", ["ls-tree", "-r", "--name-only", "-z", ref, "--", appDir], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  return out
    .split("\0")
    .filter(Boolean)
    .map((f) => f.slice(appDir.length + 1));
}

/**
 * The refine moves of one unit (`rel`, its placed folder): planned from its tracked files when it is there, the committed ones
 * stay in the plan as the record (a second --plan after --apply writes the same file).
 */
export function refinePlan(repoRoot, rel, config = {}, committed = []) {
  const files = trackedFiles(repoRoot, rel);
  if (!files.length) return { moves: committed, notes: [] };
  // a recorded move whose source is gone was applied: it stays as the record; one whose source is still there is planned again
  const applied = committed.filter((m) => !existsSync(posix.join(repoRoot, rel, m.from)));
  const fresh = planRefine(rel, files, config);
  const placed = new Set(applied.map((m) => m.to));
  const moves = [...applied];
  for (const m of fresh.moves) if (!placed.has(m.from)) moves.push(m);
  moves.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  return { moves, notes: fresh.notes };
}

/**
 * The plan for every app in the layout config. A committed plan's moves stay in the plan (they are the record once
 * applied); fresh moves from the current tree are added, so a second --plan after --apply writes the same file.
 * `from` re-plans the one app named in `only` from the files of that commit (the base the restructure started from)
 * and replaces its recorded moves: when a layout change sends a file on from where an applied move put it, the plan
 * stays a base-to-final record and a replay moves the file once.
 */
export function buildAppsPlan(
  repoRoot,
  layout,
  committed = null,
  { from = null, only = null, place = (p) => p } = {},
) {
  const apps = {};
  for (const [name, config] of Object.entries(layout.apps)) {
    const appDir = `apps/${name}`;
    const atBase = from !== null && only === name;
    const files = atBase ? filesAt(repoRoot, from, appDir) : trackedFiles(repoRoot, appDir);
    const read = (rel) => {
      try {
        return atBase
          ? execFileSync("git", ["show", `${from}:${posix.join(appDir, rel)}`], {
              cwd: repoRoot,
              encoding: "utf8",
              maxBuffer: 1 << 28,
              stdio: ["ignore", "pipe", "ignore"],
            })
          : readFileSync(posix.join(repoRoot, appDir, rel), "utf8");
      } catch {
        return "";
      }
    };
    const fresh = planApp(config, files, read);
    // the refine stage runs in the folder the unit was placed in (`place` maps `apps/<name>` to it)
    // (while the layout of the unit is still to apply its files have the base's names: the committed refine moves stand)
    const refineBefore = committed?.apps?.[name]?.refine ?? [];
    const refined =
      !atBase && fresh.moves.length > 0
        ? { moves: refineBefore, notes: [] }
        : refinePlan(repoRoot, place(appDir), config.refine, refineBefore);
    const notes = [...new Set([...(committed?.apps?.[name]?.notes ?? []), ...fresh.notes])].sort();
    const refineNotes = refined.notes;
    if (atBase) {
      apps[name] = { moves: fresh.moves, refine: refined.moves, notes, refineNotes };
      continue;
    }
    const before = committed?.apps?.[name]?.moves ?? [];
    const placed = new Set(before.map((m) => m.to));
    const seen = new Set(before.map((m) => m.from));
    const moves = [...before];
    for (const m of fresh.moves)
      // a file whose place a recorded move already ends at sits one step before it (a plan re-run before the apply)
      if (!seen.has(m.from) && !placed.has(m.from) && !placed.has(m.to)) moves.push(m);
    moves.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    apps[name] = { moves, refine: refined.moves, notes, refineNotes };
  }
  return {
    layout: "apps/academorix/docs/src/internal/standards/repo-layout.md section 4",
    apps,
    summary: Object.fromEntries(Object.entries(apps).map(([n, a]) => [n, a.moves.length])),
  };
}
