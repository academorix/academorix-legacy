#!/usr/bin/env node
/*
 * Console bundle diet, round 2: the desktop app's own code is in the desktop build only. Which
 * builds are the desktop app's, the post-build gate that fails a web `dist` holding desktop code
 * (planted failures included), and the source guard: every import of a desktop-only module from
 * code the web console also runs sits behind `__DESKTOP__`.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DESKTOP_MARKERS,
  DESKTOP_ONLY_SOURCES,
  desktopBuild,
  desktopLeaks,
  desktopShell,
} from "../../src/build/desktop.plugin.ts";
import { checkWebDist } from "../no-desktop-in-web.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

/** A throwaway `dist` holding `files` ({ relative path: text }). */
function dist(files) {
  const dir = mkdtempSync(join(tmpdir(), "console-dist-"));
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
}

const quiet = () => {};

test("only a build Tauri's CLI runs, or the Electron app's build, is the desktop app's", () => {
  for (const platform of ["linux", "macos", "windows", " windows "])
    assert.equal(desktopBuild({ TAURI_ENV_PLATFORM: platform }), true, platform);
  for (const shell of ["electron", " Electron "])
    assert.equal(desktopBuild({ ACADEMORIX_DESKTOP_SHELL: shell }), true, shell);
  for (const env of [
    {},
    { TAURI_ENV_PLATFORM: "" },
    { TAURI_ENV_PLATFORM: "  " },
    { CI: "1" },
    { ACADEMORIX_DESKTOP_SHELL: "" },
    { ACADEMORIX_DESKTOP_SHELL: "tauri" },
    { ACADEMORIX_DESKTOP_SHELL: "web" },
  ])
    assert.equal(desktopBuild(env), false, JSON.stringify(env));
  assert.equal(desktopShell({ TAURI_ENV_PLATFORM: "linux" }), "tauri");
  assert.equal(desktopShell({ ACADEMORIX_DESKTOP_SHELL: "electron" }), "electron");
  assert.equal(desktopShell({}), null);
});

test("the Electron build has its own script, hashed by turbo, and leaves its marker", () => {
  const pkg = JSON.parse(read("../../package.json"));
  assert.equal(
    pkg.scripts["build:desktop:electron"],
    "ACADEMORIX_DESKTOP_SHELL=electron pnpm build && node scripts/desktop-shell-marker.mjs electron",
  );
  assert.match(read("../../turbo.jsonc"), /"ACADEMORIX_DESKTOP_SHELL"/);
  assert.ok(DESKTOP_ONLY_SOURCES.includes("src/lib/electron-shell.ts"));
  assert.ok(DESKTOP_MARKERS.includes("academorixDesktop"));
});

test("a clean web dist passes, and so does a desktop build holding desktop code", () => {
  const clean = dist({
    "assets/index.js": 'import("./sign-in.js");export const x="console.signIn.title";',
    "assets/index.js.map": JSON.stringify({
      sources: ["../../src/functions/desktop-env.function.ts"],
    }),
  });
  assert.equal(checkWebDist(clean, false, quiet), 0);
  const desktop = dist({ "assets/menu.js": 'invoke("auth_get_token")' });
  assert.equal(checkWebDist(desktop, true, quiet), 0);
});

test("every desktop marker in a web dist fails it", () => {
  for (const marker of DESKTOP_MARKERS) {
    const lines = [];
    const dir = dist({ "assets/chunk.js": `const a=${JSON.stringify(marker)};` });
    assert.equal(
      checkWebDist(dir, false, (l) => lines.push(l)),
      1,
      marker,
    );
    assert.ok(
      lines.some((l) => l.includes(marker)),
      marker,
    );
  }
});

test("a web source map that lists a desktop-only module fails it", () => {
  for (const only of DESKTOP_ONLY_SOURCES) {
    const source = `../../src/${only.replace(/^src\//, "")}${only.endsWith("/") ? "en.json" : ""}`;
    const dir = dist({ "assets/chunk.js.map": JSON.stringify({ sources: [source] }) });
    assert.equal(checkWebDist(dir, false, quiet), 1, only);
  }
  assert.deepEqual(
    desktopLeaks([{ path: "a.js.map", text: "not json" }]),
    [],
    "a file that is not a map is not read as one",
  );
});

test("a missing dist is an error, not a pass", () => {
  assert.equal(checkWebDist(join(tmpdir(), "no-such-console-dist"), false, quiet), 2);
});

test("vite.config.ts defines __DESKTOP__ from the desktop build, and the build runs the gate", () => {
  const config = read("../../vite.config.ts");
  assert.match(config, /__DESKTOP__:\s*JSON\.stringify\(desktopBuild\(process\.env\)\)/);
  const pkg = JSON.parse(read("../../package.json"));
  assert.match(pkg.scripts.build, /vite build && .*node scripts\/no-desktop-in-web\.mjs/);
  assert.equal(pkg.scripts["build:desktop"], "pnpm build");
  const tauri = JSON.parse(read("../../src-tauri/tauri.conf.json"));
  assert.equal(tauri.build.beforeBuildCommand, "pnpm build:desktop");
});

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const files = walk(SRC).map((f) => ({
  rel: `src/${relative(SRC, f).split(sep).join("/")}`,
  code: readFileSync(f, "utf8"),
}));
const desktopOnly = (rel) =>
  DESKTOP_ONLY_SOURCES.some((s) =>
    s.endsWith("/")
      ? rel.startsWith(s)
      : rel.replace(/\.(tsx?|json)$/, "") === s.replace(/\.tsx?$/, ""),
  );
/** Where an import specifier points, as a path under the app (`@/lib/x`, `./x`), or null for a package. */
const target = (fromRel, spec) => {
  if (spec.startsWith("@/")) return `src/${spec.slice(2)}`;
  if (spec.startsWith(".")) return posix.normalize(posix.join(posix.dirname(fromRel), spec));
  return null;
};
const shared = files.filter((f) => !desktopOnly(f.rel));
const imports = (f, re) =>
  [...f.code.matchAll(re)].filter((m) => {
    const to = target(f.rel, m[1]);
    return to !== null && desktopOnly(to);
  });
const DYNAMIC = /import\(\s*["']([^"']+)["']\s*\)/g;
const STATIC = /(?:^|\n)\s*import\s[^;]*?from\s*["']([^"']+)["']/g;

test("every dynamic import of desktop-only code sits behind __DESKTOP__", () => {
  let doors = 0;
  for (const f of shared)
    for (const m of imports(f, DYNAMIC)) {
      doors++;
      const before = f.code.slice(Math.max(0, m.index - 160), m.index);
      assert.match(before, /__DESKTOP__\s*\?/, `${f.rel}: ${m[0]} is not behind __DESKTOP__`);
    }
  assert.ok(
    doors >= 6,
    `the welcome, menu, sign-in, passkey note, preferences and shortcuts: ${doors}`,
  );
});

test("shared code that imports desktop-only code statically folds it behind __DESKTOP__", () => {
  const importers = shared.filter((f) => imports(f, STATIC).length > 0);
  assert.ok(importers.length > 0, "main.tsx, lib/live.ts and lib/console-session.tsx import it");
  for (const f of importers)
    assert.match(
      f.code,
      /__DESKTOP__/,
      `${f.rel} imports desktop-only code with no __DESKTOP__ guard`,
    );
});

test("__DESKTOP__ is only ever read, never set, by the app's sources", () => {
  for (const f of files)
    assert.doesNotMatch(f.code, /__DESKTOP__\s*=[^=]/, `${f.rel} assigns __DESKTOP__`);
});
