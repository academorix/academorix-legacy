#!/usr/bin/env node
/*
 * One rich text editor in the console (apps/academorix/docs/src/internal/standards/ui.md 5g.6; CTO ruling 28 Nov 2026 on
 * FIG-88; ACA-2643 cut #4): the platform RichTextEditor (`src/components/platform/rich-text`) is
 * the only editor, so no console source, build file or Vite config imports an editor library.
 * TipTap and ProseMirror alone were about 124 KiB gzip of the website route (bundle diet plan,
 * 28 Nov). The list is data: add a library here, never an exception in a file. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** What the console never imports, and why. */
export const FORBIDDEN_IN_CONSOLE = [
  {
    pattern: /^@tiptap\//,
    why: "TipTap: the platform RichTextEditor is the one editor (ui.md 5g.6)",
  },
  { pattern: /^prosemirror-/, why: "ProseMirror: TipTap's engine, the same rule" },
  {
    pattern: /^@heroui-pro\/react\/rich-text-editor$/,
    why: "HeroUI Pro's rich-text-editor is built on TipTap; the platform RichTextEditor replaces it",
  },
  {
    pattern:
      /^(lexical|@lexical\/|slate|slate-react|quill|react-quill|draft-js|@ckeditor\/|@editorjs\/)/,
    why: "another editor library: the platform RichTextEditor is the one editor (ui.md 5g.6)",
  },
];

const consoleDir = fileURLToPath(new URL("../..", import.meta.url));
const SOURCE = /\.(?:[cm]?[jt]sx?|css)$/;
const SKIP = new Set(["node_modules", "dist", ".turbo"]);

/** Every source file under a folder, tests included (a test may not pull an editor in either). */
function filesUnder(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(path));
    else if (SOURCE.test(entry.name)) out.push(path);
  }
  return out;
}

const SPECIFIER = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\bimport\s+["']([^"']+)["']/g,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  /@import\s+(?:url\()?["']([^"']+)["']/g,
];

/** The module names a file imports: static, side-effect, dynamic, require and CSS imports. */
export function specifiers(source) {
  const out = new Set();
  for (const re of SPECIFIER) for (const m of source.matchAll(re)) out.add(m[1]);
  return [...out];
}

/** The forbidden imports in one file's text, with the reason for each. */
export function forbiddenIn(source) {
  return specifiers(source).flatMap((name) =>
    FORBIDDEN_IN_CONSOLE.filter((f) => f.pattern.test(name)).map((f) => ({ name, why: f.why })),
  );
}

test("the scanner sees every kind of import", () => {
  const sample = [
    'import { Editor } from "@tiptap/core";',
    'import "@tiptap/extension-link";',
    'export { Node } from "prosemirror-model";',
    'const view = await import("prosemirror-view");',
    'const q = require("quill");',
    '@import "@tiptap/react/style.css";',
    'import { RichTextEditor } from "@heroui-pro/react/rich-text-editor";',
    'import { RichTextEditor } from "@/components/platform/rich-text";',
    'import { Sheet } from "@heroui-pro/react/sheet";',
  ].join("\n");
  assert.deepEqual(
    forbiddenIn(sample)
      .map((f) => f.name)
      .sort(),
    [
      "@heroui-pro/react/rich-text-editor",
      "@tiptap/core",
      "@tiptap/extension-link",
      "@tiptap/react/style.css",
      "prosemirror-model",
      "prosemirror-view",
      "quill",
    ],
  );
});

test("no console source, build file or Vite config imports an editor library", () => {
  const files = [
    ...filesUnder(join(consoleDir, "src")),
    ...filesUnder(join(consoleDir, "build")),
    ...readdirSync(consoleDir)
      .filter((f) => /^vite\.config\.[cm]?[jt]s$/.test(f))
      .map((f) => join(consoleDir, f)),
  ];
  assert.ok(files.length > 100, `read ${files.length} files`);
  const found = files.flatMap((file) =>
    forbiddenIn(readFileSync(file, "utf8")).map(
      (f) => `${relative(consoleDir, file)}: ${f.name} (${f.why})`,
    ),
  );
  assert.deepEqual(found, []);
});

test("the news post is written in the platform rich text editor", () => {
  const src = readFileSync(join(consoleDir, "src/components/website/news-rich-text.tsx"), "utf8");
  assert.ok(specifiers(src).includes("@/components/platform/rich-text"));
});

/**
 * Still listed in `package.json`, imported by nothing (the test above). They leave with the next
 * lockfile update made with the registry reachable: an offline install cannot re-check a changed
 * lockfile against the release-age policy, and `@stackra/ui` resolves five of them as optional
 * peers, so its lockfile entry changes with them.
 */
const LISTED_UNTIL_LOCKFILE_UPDATE = [
  "@tiptap/core",
  "@tiptap/extension-link",
  "@tiptap/extension-underline",
  "@tiptap/extensions",
  "@tiptap/pm",
  "@tiptap/react",
  "@tiptap/starter-kit",
  "@tiptap/suggestion",
];

test("no new editor library joins the console's dependencies", () => {
  const pkg = JSON.parse(readFileSync(join(consoleDir, "package.json"), "utf8"));
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const editors = names.filter((n) => FORBIDDEN_IN_CONSOLE.some((f) => f.pattern.test(n)));
  assert.deepEqual(
    editors.filter((n) => !LISTED_UNTIL_LOCKFILE_UPDATE.includes(n)),
    [],
  );
});
