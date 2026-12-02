#!/usr/bin/env node
// Tidy scan: files and links that nothing needs (repo tidy, 17 Nov 2026). Report-only.
//
//   pnpm academorix structure tidy                  report, text
//   pnpm academorix structure tidy --format json    the findings document (lib/findings.mjs)
//   pnpm academorix check repo --only tidy   the same rules through the one findings list
//
// Reads `git ls-files`, so only tracked files count. Rules (check id "tidy"; nothing here blocks):
//   left-over-file       warn   a tracked *.bak / *.orig / *.rej / *.swp / .DS_Store / Thumbs.db, or a
//                               copy named " 2", " copy", "-old", "(1)"
//   empty-placeholder    info   a 0-byte .gitkeep in a folder that already holds other tracked files
//   dead-markdown-link   warn   a relative [text](path) in a tracked .md (outside .agents/ and
//                               docs/history/archive/) whose target is not a tracked file or folder
//   unreferenced-script  info   a tools/scripts/*.mjs or tools/ci/*.mjs (not a test, not a
//                               library) whose file name no other tracked text file mentions
//
// Not covered, by design: dead source files and unused dependencies (needs an import graph, which
// is a person's or a tool's call), generated files, migrations, anything under apps/academorix/docs/src/internal/policies.
import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finding, report } from "../../check/functions/findings.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");
const CHECK = "tidy";

export const LEFT_OVER = /(?:\.(?:bak|orig|rej|swp)|~)$|(?:^|\/)(?:\.DS_Store|Thumbs\.db)$/;
export const COPY_NAME =
  / 2\.[A-Za-z0-9]+$| copy(?: \d+)?\.[A-Za-z0-9]+$|[-_.]old\.[A-Za-z0-9]+$|\(1\)\.[A-Za-z0-9]+$/;
const TEXT = /\.(?:md|mdx|json|jsonc|ya?ml|toml|mjs|cjs|js|ts|tsx|sh)$/;
const MAX_TEXT_BYTES = 500_000;
const SKIP_PREFIXES = [".agents/", ".opencode/", "docs/history/archive/"];

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Left-over file names among `files`. */
export function leftOverFindings(files) {
  const out = [];
  for (const p of files) {
    if (LEFT_OVER.test(p) || COPY_NAME.test(p))
      out.push(
        finding({
          check: CHECK,
          rule: "left-over-file",
          severity: "warn",
          path: p,
          message: "A back-up, editor or copy file is tracked.",
          fix: "git rm it; git keeps the history.",
        }),
      );
  }
  return out;
}

/** 0-byte .gitkeep files in folders that hold other tracked files. `sizeOf(path)` gives bytes. */
export function emptyPlaceholderFindings(files, sizeOf) {
  const byDir = new Map();
  for (const p of files) {
    const d = posix.dirname(p);
    byDir.set(d, (byDir.get(d) ?? 0) + 1);
  }
  const out = [];
  for (const p of files) {
    if (posix.basename(p) !== ".gitkeep") continue;
    if ((byDir.get(posix.dirname(p)) ?? 0) > 1 && sizeOf(p) === 0)
      out.push(
        finding({
          check: CHECK,
          rule: "empty-placeholder",
          severity: "info",
          path: p,
          message: "An empty .gitkeep sits in a folder that already holds tracked files.",
          fix: "git rm it.",
        }),
      );
  }
  return out;
}

/** Relative link targets of a markdown text with their lines; code fences are skipped. */
export function relativeLinks(text) {
  const out = [];
  let fenced = false;
  text.split("\n").forEach((lineText, i) => {
    if (/^\s*(```|~~~)/.test(lineText)) fenced = !fenced;
    if (fenced) return;
    const noCode = lineText.replace(/`[^`]*`/g, "");
    for (const m of noCode.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const raw = m[1];
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(raw)) continue;
      const target = raw.split("#")[0].split("?")[0];
      if (target) out.push({ target: decodeURIComponent(target), line: i + 1 });
    }
  });
  return out;
}

/** Dead relative links of one markdown file. `exists(path)` tells a tracked file or folder. */
export function deadLinkFindings(path, text, exists) {
  const out = [];
  for (const { target, line } of relativeLinks(text)) {
    const resolved = target.startsWith("/")
      ? target.slice(1)
      : posix.normalize(posix.join(posix.dirname(path), target));
    if (resolved.startsWith("..") || exists(resolved.replace(/\/$/, ""))) continue;
    out.push(
      finding({
        check: CHECK,
        rule: "dead-markdown-link",
        severity: "warn",
        path,
        line,
        message: `The link to ${target} points at nothing tracked.`,
        fix: "Fix the path or remove the link.",
      }),
    );
  }
  return out;
}

/** Scripts whose file name no other text file mentions. `corpus` is [{ path, text }]. */
export function unreferencedScriptFindings(files, corpus) {
  const scripts = files.filter(
    (p) => /^(?:tools\/scripts|tools\/ci)\/[^/]+\.mjs$/.test(p) && !p.endsWith(".test.mjs"),
  );
  const out = [];
  for (const s of scripts) {
    const base = posix.basename(s);
    const stem = base.replace(/\.mjs$/, "");
    const own = new Set([s, `${posix.dirname(s)}/${stem}.test.mjs`]);
    const mentioned = corpus.some((f) => !own.has(f.path) && f.text.includes(base));
    if (!mentioned)
      out.push(
        finding({
          check: CHECK,
          rule: "unreferenced-script",
          severity: "info",
          path: s,
          message: "No script, workflow, package.json or document mentions this file by name.",
          fix: "Wire it into a package.json script or a workflow, document it, or remove it.",
        }),
      );
  }
  return out;
}

function tracked(repoRoot) {
  const r = spawnSync("git", ["ls-files", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0) throw new Error(`git ls-files failed: ${r.stderr}`);
  return r.stdout.split("\0").filter(Boolean).sort(byCodePoint);
}

/** repo-check adapter and CLI entry: the findings of every rule on the tracked tree. */
export async function run({ root: repoRoot = root } = {}) {
  const files = tracked(repoRoot);
  const set = new Set(files);
  const dirs = new Set();
  for (const p of files)
    for (let d = posix.dirname(p); d !== "."; d = posix.dirname(d)) dirs.add(d);
  const exists = (p) => set.has(p) || dirs.has(p);
  const size = (p) => {
    try {
      return statSync(join(repoRoot, p)).size;
    } catch {
      return -1;
    }
  };
  const read = (p) => {
    try {
      return readFileSync(join(repoRoot, p), "utf8");
    } catch {
      return "";
    }
  };
  const findings = [...leftOverFindings(files), ...emptyPlaceholderFindings(files, size)];
  const skipped = (p) => SKIP_PREFIXES.some((s) => p.startsWith(s));
  for (const p of files) {
    if (p.endsWith(".md") && !skipped(p)) findings.push(...deadLinkFindings(p, read(p), exists));
  }
  const corpus = files
    .filter(
      (p) => TEXT.test(p) && p !== "pnpm-lock.yaml" && !skipped(p) && size(p) <= MAX_TEXT_BYTES,
    )
    .map((p) => ({ path: p, text: read(p) }));
  findings.push(...unreferencedScriptFindings(files, corpus));
  return findings;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(report(await run({ root }), { argv: process.argv.slice(2) }));
}
