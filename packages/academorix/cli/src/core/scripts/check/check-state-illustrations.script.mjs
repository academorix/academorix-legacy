#!/usr/bin/env node
/*
 * Full-page states always carry a brand illustration (apps/academorix/docs/src/internal/standards/ui.md, owner 28 Nov 2026).
 *
 * A full-page state is drawn by the app's shared state page (heading, one line, actions) with a
 * drawing of the brand set. This guard, part of each app's `lint`, fails when:
 *
 *   1. a state page is used without its illustration: a `<StatePage>` (console, Ops) or
 *      `<MessageScreen>` (mobile) with no `illustration=` attribute (a spread does not prove one),
 *      or a Worker state page (`statePageHtml({…})`, academy sites) with no `art:`;
 *   2. a state page component can render without one: its definition declares the drawing optional
 *      (`illustration?:`) or no longer draws through the app's illustration renderer;
 *   3. a route-level state renders neither a state page nor an illustration: a Next `not-found`,
 *      `error`, `global-error` or `global-not-found` file under `app/`, an Expo `+not-found` route,
 *      an exported `ErrorBoundary`, a router `errorElement`. A component it renders counts when that
 *      component's own file draws (followed through local imports, four levels deep);
 *   4. an Expo app's root layout (`rootLayout`) exports no `ErrorBoundary`: a screen that throws with
 *      no route boundary below would show a blank or developer screen instead of a state page (the
 *      boundary's own drawing is then checked by 3).
 *
 * There is no allow-list: a state that cannot carry a drawing goes to the owner, never into an
 * exception here. The renderers are the brand set's own (`SpotIllustration`, `BrandIllustration`,
 * `Illustration`, `IllustrationPanel`, `illustrationSvg`), so a hand-drawn SVG never counts (and
 * `check-illustrations` refuses one anyway).
 *
 *   node ../../../bin/academorix.mjs check state-illustrations <console|operator|mobile|web|sites>
 *   import { stateProblems } from "./check-state-illustrations.script.mjs"     (the tests)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const repo = resolve(new URL("../../../../../../..", import.meta.url).pathname);

/**
 * Each app: its folder, what `@/` points at, the folders to read, the illustration renderers, the
 * state page components (with the drawing's prop and the file that defines them) and the Worker
 * calls that draw a state page (with the key that names the drawing).
 */
export const APPS = {
  console: {
    root: "apps/academorix/console",
    alias: "src",
    dirs: ["src"],
    renderers: ["SpotIllustration"],
    states: [
      // The component moved to the shared parts package (ACA-2653 R2); the console keeps a re-export.
      {
        name: "StatePage",
        prop: "illustration",
        def: "../../../packages/platform/web-ui/src/core/states/state-page.tsx",
      },
    ],
    calls: [],
  },
  venue: {
    root: "apps/academorix/venue",
    alias: "src",
    dirs: ["src"],
    renderers: ["SpotIllustration"],
    states: [
      {
        name: "StatePage",
        prop: "illustration",
        def: "../../../packages/platform/web-ui/src/core/states/state-page.tsx",
      },
    ],
    calls: [],
  },
  operator: {
    root: "apps/academorix/ops",
    alias: "src",
    dirs: ["src"],
    renderers: ["SpotIllustration"],
    states: [
      { name: "StatePage", prop: "illustration", def: "src/components/state-page/state-page.tsx" },
    ],
    calls: [],
  },
  mobile: {
    root: "apps/academorix/mobile",
    alias: "",
    dirs: ["src/app", "src/components"],
    renderers: ["Illustration", "IllustrationPanel"],
    states: [
      { name: "MessageScreen", prop: "illustration", def: "src/components/ui/message-screen.tsx" },
    ],
    calls: [],
    rootLayout: "src/app/_layout.tsx",
  },
  web: {
    root: "apps/academorix/landing",
    alias: "",
    dirs: ["src/app", "src/components"],
    renderers: ["BrandIllustration", "SpotIllustration"],
    states: [],
    calls: [],
  },
  sites: {
    root: "apps/sites/sites",
    alias: "",
    dirs: ["src"],
    renderers: ["Illustration"],
    states: [],
    calls: [{ name: "statePageHtml", key: "art", def: "src/functions/state-page.function.ts" }],
  },
};

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".expo",
  ".turbo",
  ".open-next",
  "build",
  "coverage",
  "generated",
]);
const EXT = /\.(tsx|ts|jsx|mjs|js)$/;
const EXEMPT_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$)|\.d\.ts$/;
const NEXT_STATE = /^(not-found|error|global-error|global-not-found)\.(tsx|jsx|ts|js)$/;
const EXPO_NOT_FOUND = /^\+not-found\.(tsx|jsx)$/;

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(p);
    } else if (EXT.test(name) && !EXEMPT_FILE.test(p)) yield p;
  }
}

/** Source without comments (strings kept), so a commented-out tag never counts. */
function code(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

/**
 * The opening tag starting at `at` (the `<`): its text up to the closing `>` or `/>`, braces and
 * strings skipped, so an arrow function's `=>` inside an attribute never ends it.
 */
function openingTag(src, at) {
  let depth = 0;
  let quote = null;
  for (let i = at + 1; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return src.slice(at, i + 1);
  }
  return src.slice(at);
}

/** The attribute text of every `<Name …>` in `src`. */
function elements(src, name) {
  const out = [];
  const re = new RegExp(`<${name}(?=[\\s/>])`, "g");
  for (let m = re.exec(src); m; m = re.exec(src)) out.push(openingTag(src, m.index));
  return out;
}

/** The text of every `name({ … })` call's argument in `src`. */
function calls(src, name) {
  const out = [];
  const re = new RegExp(`\\b${name}\\(`, "g");
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")") depth--;
    }
    out.push(src.slice(m.index + m[0].length, i - 1));
  }
  return out;
}

/** Component names rendered as JSX in `src`. */
function tags(src) {
  return new Set([...src.matchAll(/<([A-Z][\w]*)(?=[\s/>])/g)].map((m) => m[1]));
}

/** Local name → module specifier, from the file's imports. */
function imports(src) {
  const map = new Map();
  for (const m of src.matchAll(
    /import\s+(?:type\s+)?([\w$]+)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g,
  )) {
    if (m[1]) map.set(m[1], m[3]);
    for (const part of (m[2] ?? "").split(",")) {
      const p = part.trim().replace(/^type\s+/, "");
      if (!p) continue;
      const [, local] = p.split(/\s+as\s+/).length === 2 ? p.split(/\s+as\s+/) : [p, p];
      map.set(local.trim(), m[3]);
    }
  }
  return map;
}

/** The file a local specifier names, or null for a package. */
function resolveLocal(spec, from, app) {
  let base;
  if (spec.startsWith("@/")) base = join(app.abs, app.alias, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null;
  const stripped = base.replace(/\.(tsx|ts|jsx|js|mjs)$/, "");
  for (const c of [
    base,
    `${stripped}.tsx`,
    `${stripped}.ts`,
    `${stripped}.jsx`,
    `${stripped}.js`,
    join(base, "index.tsx"),
    join(base, "index.ts"),
  ])
    if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** True when rendering `name` (found in `from`) draws a brand illustration. */
function draws(name, from, app, depth, seen) {
  if (app.renderers.includes(name)) return true;
  if (app.states.some((s) => s.name === name)) return true;
  if (depth === 0) return false;
  const src = code(readFileSync(from, "utf8"));
  const spec = imports(src).get(name);
  const file = spec ? resolveLocal(spec, from, app) : null;
  if (!file || seen.has(file)) return false;
  seen.add(file);
  return bodyDraws(code(readFileSync(file, "utf8")), file, app, depth - 1, seen);
}

/** True when this source renders a drawing, a state page or a component that does. */
function bodyDraws(src, file, app, depth, seen = new Set()) {
  if (/\billustrationSvg\(/.test(src)) return true;
  if (app.calls.some((c) => new RegExp(`\\b${c.name}\\(`).test(src))) return true;
  for (const t of tags(src)) if (draws(t, file, app, depth, seen)) return true;
  return false;
}

/** The text of an exported `ErrorBoundary` (to the next top-level declaration), or null. */
function errorBoundary(src) {
  const m = /export\s+(?:function\s+ErrorBoundary\b|const\s+ErrorBoundary\b)/.exec(src);
  if (!m) return null;
  const rest = src.slice(m.index);
  const end = rest.slice(1).search(/\n(?:export\s|function\s|const\s|class\s)/);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

/**
 * The problems of one app (`config` is an entry of APPS with `abs`, the app's absolute folder):
 * `{ file, line, message }` each, repo-relative.
 */
export function stateProblems(config) {
  const app = { ...config, abs: config.abs ?? join(repo, config.root) };
  const out = [];
  const rel = (p) =>
    relative(app.repoRoot ?? repo, p)
      .split(sep)
      .join("/");
  const lineOf = (src, needle) => src.slice(0, Math.max(0, src.indexOf(needle))).split("\n").length;

  // 2. The state page components themselves: the drawing is required and drawn.
  for (const s of [...app.states, ...app.calls]) {
    const def = join(app.abs, s.def);
    if (!existsSync(def)) {
      out.push({ file: rel(def), line: 1, message: `${s.name} is not defined here any more` });
      continue;
    }
    const src = code(readFileSync(def, "utf8"));
    const key = s.prop ?? s.key;
    if (new RegExp(`\\b${key}\\?\\s*:`).test(src) || !new RegExp(`\\b${key}\\s*:`).test(src))
      out.push({
        file: rel(def),
        line: 1,
        message: `${s.name} must take \`${key}\` as a required prop: a full-page state always carries a brand illustration`,
      });
    const drawn = s.prop
      ? app.renderers.some((r) => new RegExp(`<${r}(?=[\\s/>])`).test(src))
      : /\bart\b/.test(src) && /\.art\b|\bart\[/.test(src);
    if (!drawn)
      out.push({
        file: rel(def),
        line: 1,
        message: `${s.name} no longer draws its illustration through ${app.renderers.join(" / ")}`,
      });
  }

  // 4. The root layout keeps the app's last boundary (its drawing is checked with the other files).
  if (app.rootLayout) {
    const layout = join(app.abs, app.rootLayout);
    if (!existsSync(layout))
      out.push({ file: rel(layout), line: 1, message: `the root layout is not here any more` });
    else if (errorBoundary(code(readFileSync(layout, "utf8"))) === null)
      out.push({
        file: rel(layout),
        line: 1,
        message: `the root layout exports no ErrorBoundary: a screen that throws must still show a state page with a brand illustration`,
      });
  }

  for (const dir of app.dirs)
    for (const file of walk(join(app.abs, dir))) {
      const raw = readFileSync(file, "utf8");
      const src = code(raw);
      // 1. Every use of a state page names its drawing.
      for (const s of app.states)
        for (const el of elements(src, s.name))
          if (!new RegExp(`\\s${s.prop}\\s*=`).test(el))
            out.push({
              file: rel(file),
              line: lineOf(src, el),
              message: `<${s.name}> without \`${s.prop}\`: a full-page state always carries a brand illustration`,
            });
      for (const c of app.calls)
        for (const arg of calls(src, c.name))
          if (!file.endsWith(c.def) && !new RegExp(`\\b${c.key}\\s*:`).test(arg))
            out.push({
              file: rel(file),
              line: lineOf(src, arg),
              message: `${c.name}() without \`${c.key}\`: a full-page state always carries a brand illustration`,
            });

      // 3. Route-level states.
      const name = basename(file);
      const isRoute =
        (NEXT_STATE.test(name) && rel(file).split("/").includes("app")) ||
        EXPO_NOT_FOUND.test(name);
      if (isRoute && !bodyDraws(src, file, app, 4))
        out.push({
          file: rel(file),
          line: 1,
          message: `this route-level state renders neither a state page nor a brand illustration`,
        });
      const boundary = errorBoundary(src);
      if (boundary !== null && !bodyDraws(boundary, file, app, 4))
        out.push({
          file: rel(file),
          line: lineOf(src, boundary),
          message: `ErrorBoundary renders neither a state page nor a brand illustration`,
        });
      for (const m of src.matchAll(/errorElement\s*[:=]\s*\{?\s*<([A-Z]\w*)/g))
        if (!draws(m[1], file, app, 4, new Set()))
          out.push({
            file: rel(file),
            line: src.slice(0, m.index).split("\n").length,
            message: `errorElement <${m[1]}> renders neither a state page nor a brand illustration`,
          });
    }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const name = process.argv[2];
  const config = APPS[name];
  if (!config) {
    console.error(`usage: check-state-illustrations.mjs <${Object.keys(APPS).join("|")}>`);
    process.exit(2);
  }
  const problems = stateProblems(config);
  if (problems.length) {
    for (const p of problems)
      console.error(`check-state-illustrations: ${p.file}:${p.line} ${p.message}`);
    console.error(
      "Full-page states always carry a brand illustration (apps/academorix/docs/src/internal/standards/ui.md): draw them with the app's state page and a drawing of the brand set. There is no allow-list; a state that cannot carry one goes to the owner.",
    );
    process.exit(1);
  }
  console.log(`check-state-illustrations: ok (${name})`);
}
