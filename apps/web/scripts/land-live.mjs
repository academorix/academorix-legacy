#!/usr/bin/env node
/**
 * Turns the product frames captured with land-shot.mjs into LIVE HTML for the site (owner rule of
 * 15 Nov, PAGE-TYPES.md section 7: "Frames are real components (HTML), never a picture of a
 * screen"). Every `grab` appends a line to `scripts/land-shots-src/manifest.jsonl`; this tool
 * re-opens each board, finds the same element, and writes:
 *
 *   lib/marketing/live-shots/generated/<area>/<name>.ts   the screen's markup + its size (one module per
 *                                               shot; in a `generated` folder, which the illustration guard skips:
 *                                               the markup is captured product screens, not hand-written drawings)
 *   lib/marketing/live-shots/index.ts           "<area>/<name>" -> lazy import of that module
 *   styles/land/live-shots.css                  the canvas rules those screens use, scoped to `.axl`
 *   public/shots/_blob/<id>.<ext>               the pictures the screens show (canvas `/_blob/<id>`)
 *
 * components/land/kit/live-shot.tsx renders a shot. Everything here is generated: run it again
 * after any grab (it always rebuilds every shot of the manifest, the stylesheet is their union).
 *
 *   mise exec -- node apps/web/scripts/land-live.mjs build
 *   mise exec -- node apps/web/scripts/land-live.mjs add <Board> <index> <area>/<name>
 *   mise exec -- node apps/web/scripts/land-live.mjs add <Board> --selector "<css>" [--nth n] [--frame kind] [--hide "<css>"] <area>/<name>
 *       records a manifest line by hand (for a shot grabbed before the manifest existed), with the
 *       same data `grab` writes; LAND_CANVAS names the canvas folder as for land-shot.mjs.
 *
 * Pictures come from LAND_BLOBS (one folder or several joined with ":"), `<canvas>/../blobs`, and
 * the photo library map `<canvas>/../assets-landing.json`. A shot whose picture has no local file
 * is reported and left out (the site keeps showing its picture).
 *
 * How the screen is kept identical to the board, and isolated from the site:
 * - The board's `.ax` root becomes `.axl` (the site has its own `.ax`, in styles/land/apps.css).
 * - The ancestors between the board root and the frame are kept as `display: contents` elements,
 *   so the board's descendant selectors and inherited values (colour, font, custom properties)
 *   still reach the screen, while their boxes (heights, margins, bands) are gone.
 * - Only the rules whose selector (pseudo-classes, pseudo-elements and the theme classes removed)
 *   matches the frame, something inside it, the root, or an ancestor (inherited values only) are
 *   kept. Rules that only apply on hover, focus or press are dropped: the screen is inert.
 * - No card carries a sheen (owner, 28 Nov 2026: no sheen, glare or white glow on any player card;
 *   CTO landing round 6): the band of light a board lays over a holo card (`SHEEN_LAYERS`: the
 *   coaching and app cards' `.mc-hcsh` / `.ma-hcsh`, the home hero card's `.shine`) is left out
 *   of the markup, and a rule whose subject is one is left out of the stylesheet, so no live shot
 *   paints one, moving or still, at any motion setting.
 * - A rule of one board or land.css version that would also match a screen of another board is
 *   scoped to its own boards (`.axl:where(.lvs<n>)`, no added specificity).
 * - Viewport media queries are decided at the board's width (1440) and unwrapped or dropped, so
 *   a narrow phone viewport never restyles a desktop screen.
 * - `.ax.dark` / `.ax .dark` become `.axl:where(.dark, .dark *):not(.light)`: a frame is dark when
 *   it is marked dark or when the site (or the band it sits in) is dark, unless it is marked light.
 * - Headings are demoted: an h1 … h6 of the board becomes a `div` with the same classes and
 *   attributes plus `data-axl-h="h<n>"`, so a frame never adds a heading (or a second h1) to the
 *   page's outline. A rule that names the heading's tag gets `div:where([data-axl-h="h<n>"])` in
 *   its place (the same specificity as the tag), and the browser's own heading look (size, weight,
 *   margins) is restated for those divs at zero specificity, so the screen looks the same.
 * - Elements a grab hid with `--hide` (the manifest's `hide`) are hidden here too; the ones it
 *   dropped with `--drop` (`drop`) are left out of the markup and the measured size; the inline
 *   styles it set with `--set` (`set`: a window's zoom, offset or size) are written the same way.
 * - Keyframes are renamed `axl-<name>`. @font-face is left out: the site serves the same families
 *   (styles/fonts.css). Boards that ask Google Fonts get the site's own @fontsource files instead,
 *   so nothing is requested from outside while the boards are measured.
 * - The stylesheet is NOT in a cascade layer: the site's `.dark` tokens (theming theme.css) are
 *   unlayered, and Tailwind utilities / HeroUI component classes share names with canvas classes
 *   (`grid`, `border`, `chip` …); unlayered rules scoped under `.axl` win over all of them.
 *
 * Box shots (25 Nov): the build box has the newer site canvas but not every board the manifest
 * names, so a full build there would drop the shots it cannot reach. A shot re-grabbed on the box is
 * recorded in `scripts/land-shots-src/manifest-box.jsonl` (`land-shot.mjs grab --box …`) and built
 * with `build --box`, which writes only those modules and their own stylesheet
 * (`styles/land/live-shots-box.css`, every rule under `.axl.axb`, scopes `lvb<n>`, keyframes `axb-*`):
 * nothing of a main shot changes, and no main rule is written for them. The full build skips the
 * box targets and keeps their modules and pictures. `scripts/land-shots-src/photo-map.json` maps
 * photo library ids (`img-NNN` -> canvas blob address) for canvases with no `assets-landing.json`.
 *
 *   mise exec -- node apps/web/scripts/land-live.mjs build --box
 *
 * Rebuilt boards (25 Nov): a board the box does not have can be rebuilt from its generated shots
 * into `scripts/land-shots-src/boards/<Board>.dc.html` (`land-shot.mjs rebuild <Board>`); a grab
 * from it records that folder repo-relative as its canvas. Such a folder has no brand.css /
 * land.css: they are read (and served to the board page) from LAND_SITE_CANVAS, else LAND_CANVAS,
 * else the box's site canvas. Pictures are also looked up in public/shots/_blob, and the full build
 * keeps the files a rebuilt board names.
 *
 * Run from the repository root. Needs the Playwright browsers the e2e tests use.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { hueSafeMixes } from "./hue-safe-mix.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(WEB, "../..");
const DEFAULT_CANVAS =
  "/Users/akouta/Projects/figentra/academorix-landing-design/canvas-v21-4/project";
const SRC_DIR = join(WEB, "scripts", "land-shots-src");
const MANIFEST_MAIN = join(SRC_DIR, "manifest.jsonl");
/** Shots re-grabbed from the canvas on the build box (see "Box shots" in the header). */
const MANIFEST_BOX = join(SRC_DIR, "manifest-box.jsonl");
/** Photo library ids the canvas folders on the box have no `assets-landing.json` for. */
const PHOTO_MAP = join(SRC_DIR, "photo-map.json");
const OUT_MODULES = join(WEB, "lib", "marketing", "live-shots");
const OUT_GENERATED = join(OUT_MODULES, "generated");
const OUT_CSS_MAIN = join(WEB, "styles", "land", "live-shots.css");
const OUT_CSS_BOX = join(WEB, "styles", "land", "live-shots-box.css");
const OUT_BLOBS = join(WEB, "public", "shots", "_blob");
/** Boards rebuilt from their generated shots (land-board-rebuild.mjs). */
const REBUILT = join(SRC_DIR, "boards");
/** A canvas folder named relative to the repository (a rebuilt board's) or absolute. */
const canvasPath = (c) => (isAbsolute(c) ? c : resolve(REPO, c));
/** Where a canvas folder with no brand.css / land.css of its own (the rebuilt boards) takes them. */
const SITE_CANVAS = [
  process.env.LAND_SITE_CANVAS,
  process.env.LAND_CANVAS,
  "/work/reference/design/academorix-canvases/academorix-site-canvas/project",
]
  .filter(Boolean)
  .map(canvasPath)
  .find((c) => existsSync(join(c, "land.css")));

const [cmd = "build", ...rest] = process.argv.slice(2);
const BOX = rest.includes("--box");
const MANIFEST = BOX ? MANIFEST_BOX : MANIFEST_MAIN;
const OUT_CSS = BOX ? OUT_CSS_BOX : OUT_CSS_MAIN;
// A box shot's root is `.axl.axb`: its rules never reach a main shot, and it keeps `.axl` for the kit's rules.
const SCOPE = BOX ? "axl.axb" : "axl";
const KF_PREFIX = BOX ? "axb" : "axl";
const SCOPE_ID = BOX ? "lvb" : "lvs";
const opt = (k, d) => {
  const i = rest.indexOf(k);
  return i >= 0 ? rest[i + 1] : d;
};
const positional = rest.filter(
  (a, i) => !a.startsWith("--") && (!rest[i - 1]?.startsWith("--") || rest[i - 1] === "--box"),
);

if (cmd === "add") {
  const [boardArg, ...more] = positional;
  const target = more.at(-1);
  const selector = opt("--selector", "");
  if (
    !boardArg ||
    !target ||
    !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(target) ||
    (!selector && more.length < 2)
  ) {
    console.error(
      "usage: land-live.mjs add <Board> <index>|--selector <css> [--nth n] [--frame kind] <area>/<name>",
    );
    process.exit(2);
  }
  const line = {
    target,
    board: boardArg.replace(/\.dc\.html$/, ""),
    canvas: process.env.LAND_CANVAS ?? DEFAULT_CANVAS,
    index: selector ? target : more[0],
    selector,
    nth: opt("--nth", "0"),
    kind: opt("--frame", selector ? "stage" : null),
    ...(opt("--hide", "") ? { hide: opt("--hide", "") } : {}),
    ...(opt("--drop", "") ? { drop: opt("--drop", "") } : {}),
    ...(opt("--set", "") ? { set: opt("--set", "") } : {}),
  };
  mkdirSync(SRC_DIR, { recursive: true });
  appendFileSync(MANIFEST, JSON.stringify(line) + "\n");
  console.log(`added ${JSON.stringify(line)}`);
  process.exit(0);
}
if (cmd !== "build") {
  console.error("usage: land-live.mjs build | add …  (see the file header)");
  process.exit(2);
}

const require = createRequire(join(REPO, "tests/e2e/package.json"));
const { chromium } = require("@playwright/test");
const webRequire = createRequire(join(WEB, "package.json"));
const postcss = webRequire("postcss");
// sharp comes with Next (its image optimiser), not as a dependency of this app.
const sharp = createRequire(webRequire.resolve("next/package.json"))("sharp");

/* ── manifest: the last line per target wins ─────────────────────────────────────────────── */
if (!existsSync(MANIFEST)) {
  console.error(`no manifest at ${MANIFEST}: grab a frame with land-shot.mjs first`);
  process.exit(1);
}
const readManifest = (file) => {
  const out = new Map();
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      out.delete(e.target);
      out.set(e.target, e);
    } catch {
      console.error(`land-live: unreadable manifest line skipped: ${line.slice(0, 120)}`);
    }
  }
  return out;
};
const entries = readManifest(MANIFEST);
/** Targets the box build owns: the full build neither captures them nor removes their files. */
const boxTargets = new Set(readManifest(MANIFEST_BOX).keys());
if (!BOX) for (const t of boxTargets) entries.delete(t);
const problems = [];
const warn = (msg) => {
  problems.push(msg);
  console.error(`land-live: ${msg}`);
};
const shots = [];
for (const e of entries.values()) {
  e.canvas = canvasPath(e.canvas);
  let file = join(e.canvas, `${e.board}.dc.html`);
  if (!existsSync(file)) {
    // A capture made from a temporary copy of the canvas (since deleted): take the same board from
    // the lasting canvas folders, newest first.
    const root = resolve(DEFAULT_CANVAS, "..", "..");
    // "<Stem>Full" was a temporary stitched copy of a page's parts: every part holds the whole
    // page's markup, so part 1 has the same frames in the same order.
    const names = [e.board, e.board.replace(/Full$/, "P1"), e.board.replace(/Full$/, "")];
    search: for (const v of [
      "canvas-v21-3",
      "canvas-v21-2",
      "canvas-v21-1",
      "canvas-v20",
      "canvas-v19",
    ]) {
      const alt = join(root, v, "project");
      for (const name of names)
        if (existsSync(join(alt, `${name}.dc.html`))) {
          e.canvas = alt;
          e.board = name;
          file = join(alt, `${name}.dc.html`);
          break search;
        }
    }
  }
  if (!existsSync(file)) {
    warn(`${e.target}: board ${file} is not there; left as a picture`);
    continue;
  }
  shots.push(e);
}

/* ── selectors ──────────────────────────────────────────────────────────────────────────── */
/** Splits on `sep` outside (), [] and strings. */
function splitTop(str, sep = ",") {
  const out = [];
  let depth = 0;
  let q = null;
  let cur = "";
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (q) {
      cur += c;
      if (c === "\\") cur += str[++i] ?? "";
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'") q = c;
    else if (c === "\\") {
      cur += c + (str[++i] ?? "");
      continue;
    } else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (c === sep && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** A complex selector as compounds and the combinators before them (the first has none). */
function parseComplex(sel) {
  const parts = [];
  const combs = [];
  let depth = 0;
  let q = null;
  let cur = "";
  let pending = null;
  const flush = () => {
    if (!cur.trim()) return;
    parts.push(cur.trim());
    combs.push(parts.length === 1 ? null : (pending ?? " "));
    pending = null;
    cur = "";
  };
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (q) {
      cur += c;
      if (c === "\\") cur += sel[++i] ?? "";
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'") q = c;
    else if (c === "\\") {
      cur += c + (sel[++i] ?? "");
      continue;
    } else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (depth === 0 && /[\s>+~]/.test(c)) {
      flush();
      if (!/\s/.test(c)) pending = c;
      continue;
    }
    cur += c;
  }
  flush();
  return { parts, combs };
}
const joinComplex = (parts, combs) =>
  parts.map((p, i) => (i === 0 ? p : combs[i] === " " ? ` ${p}` : ` ${combs[i]} ${p}`)).join("");

/** The simple selectors of a compound: `.a`, `#b`, `[c]`, `:d(…)`, `::e`, a type or `*`. */
function simpleTokens(cmp) {
  const out = [];
  let i = 0;
  while (i < cmp.length) {
    let j = i + 1;
    const c = cmp[i];
    if (c === "[") {
      let q = null;
      while (j < cmp.length) {
        const d = cmp[j];
        if (q) {
          if (d === "\\") j++;
          else if (d === q) q = null;
        } else if (d === '"' || d === "'") q = d;
        else if (d === "]") {
          j++;
          break;
        }
        j++;
      }
    } else if (c === ":") {
      if (cmp[j] === ":") j++;
      while (j < cmp.length && /[\w-]/.test(cmp[j])) j++;
      if (cmp[j] === "(") {
        let depth = 0;
        let q = null;
        for (; j < cmp.length; j++) {
          const d = cmp[j];
          if (q) {
            if (d === "\\") j++;
            else if (d === q) q = null;
          } else if (d === '"' || d === "'") q = d;
          else if (d === "(") depth++;
          else if (d === ")" && --depth === 0) {
            j++;
            break;
          }
        }
      }
    } else if (c === "*") {
      // a lone universal selector
    } else {
      while (j < cmp.length) {
        if (cmp[j] === "\\") j += 2;
        else if (/[\w-| -￿]/.test(cmp[j])) j++;
        else break;
      }
    }
    out.push(cmp.slice(i, j));
    i = j;
  }
  return out;
}

/** Pseudo-classes whose answer is in the markup itself: kept when testing a match. */
const STATIC_PSEUDO = new Set(
  "first-child last-child only-child nth-child nth-last-child nth-of-type nth-last-of-type first-of-type last-of-type only-of-type empty root checked disabled enabled required optional read-only read-write placeholder-shown default indeterminate lang dir scope defined".split(
    " ",
  ),
);
const THEME_CLASS = /^\.(dark|light)$/;

/** Removes states, pseudo-elements and the theme classes; `changed` when anything went. */
function stripCompound(cmp) {
  let changed = false;
  const kept = [];
  for (const t of simpleTokens(cmp)) {
    if (THEME_CLASS.test(t)) {
      changed = true;
      continue;
    }
    if (!t.startsWith(":")) {
      kept.push(t);
      continue;
    }
    if (t.startsWith("::")) {
      changed = true;
      continue;
    }
    const m = /^:([\w-]+)(?:\((.*)\))?$/s.exec(t);
    const name = m?.[1]?.toLowerCase() ?? "";
    const args = m?.[2];
    if (["is", "where", "matches", "-webkit-any"].includes(name) && args !== undefined) {
      const inner = splitTop(args).map((s) => stripComplex(s));
      if (inner.some((x) => x.changed)) changed = true;
      kept.push(`:is(${inner.map((x) => x.text || "*").join(",")})`);
    } else if ((name === "not" || name === "has") && args !== undefined) {
      const inner = splitTop(args).map((s) => stripComplex(s));
      if (inner.some((x) => x.changed)) changed = true;
      else kept.push(t);
    } else if (STATIC_PSEUDO.has(name)) kept.push(t);
    else changed = true;
  }
  return { text: kept.join(""), changed };
}

/** A selector to test with `Element.matches` (looser than the rule, never stricter). */
function stripComplex(sel) {
  const { parts, combs } = parseComplex(sel);
  let changed = false;
  const p = [];
  const c = [];
  for (let i = 0; i < parts.length; i++) {
    const s = stripCompound(parts[i]);
    if (s.changed) changed = true;
    p.push(s.text);
    c.push(combs[i]);
  }
  return { text: assemble(p, c), changed };
}

/** Joins compounds, dropping empty ones (descendant chains) or making them `*` (siblings, subject). */
function assemble(parts, combs) {
  const p = [...parts];
  const c = [...combs];
  for (let i = 0; i < p.length; i++) {
    if (p[i]) continue;
    const last = i === p.length - 1;
    const before = c[i];
    const after = c[i + 1];
    if (last) {
      if (i === 0 || before === "+" || before === "~") p[i] = "*";
      else {
        p.splice(i, 1);
        c.splice(i, 1);
        i--;
      }
    } else if (
      (before == null || before === " " || before === ">") &&
      (after === " " || after === ">")
    ) {
      p.splice(i, 1);
      c.splice(i, 1);
      c[i] = i === 0 ? null : " ";
      i--;
    } else p[i] = "*";
  }
  if (!p.length) return "*";
  return joinComplex(p, c);
}

/** True for a selector that applies only while the pointer or focus is on the element. */
function isInteractionOnly(sel) {
  let s = sel;
  // drop :not(…) groups (a state inside a negation is not a requirement)
  for (let k = 0; k < 20 && /:not\(/.test(s); k++) {
    const i = s.search(/:not\(/);
    let depth = 0;
    let j = i + 4;
    for (; j < s.length; j++) {
      if (s[j] === "(") depth++;
      else if (s[j] === ")" && --depth === 0) break;
    }
    s = s.slice(0, i) + s.slice(j + 1);
  }
  return /:(hover|focus|focus-visible|focus-within|active)(?![\w-])/.test(s);
}

const AX = /\.ax(?![\w-])/g;
const DARK_ROOT = `:where(.dark,.dark *):not(.light)`;

/**
 * The output forms of one complex selector (with a `{S}` slot for a board scope) and its test.
 * Variant A keeps the selector (renamed to the scope root); variant B is the same rule reached
 * through a dark root: a frame marked dark, or one sitting on a dark page or band.
 */
function planSelector(raw) {
  let { parts, combs } = parseComplex(raw);
  let rootIdx = parts.findIndex((p) => simpleTokens(p).includes(".ax"));
  if (rootIdx < 0) {
    parts = [".ax", ...parts];
    combs = [null, " ", ...combs.slice(1)];
    rootIdx = 0;
  }
  let rootDark = false;
  const prefix = [];
  for (let i = 0; i < rootIdx; i++) {
    if (parts[i] === ".dark") rootDark = true;
    else prefix.push(i);
  }
  if (prefix.length) warn(`selector with a context outside the board root kept as is: ${raw}`);
  const rootTokens = simpleTokens(parts[rootIdx]).filter((t) => {
    if (t === ".ax") return false;
    if (t === ".dark") {
      rootDark = true;
      return false;
    }
    return true;
  });
  const later = parts.slice(rootIdx + 1);
  const laterCombs = combs.slice(rootIdx + 1);
  const laterDark = later.some((p) => simpleTokens(p).includes(".dark"));
  const pre = prefix.map((i) => parts[i]);
  const preCombs = prefix.map((i) => combs[i]);
  const renamed = (s) => s.replace(AX, `.${SCOPE}`);
  const build = (root, laterParts) => {
    const p = [...pre, root, ...laterParts.map(renamed)];
    const c = [...preCombs, pre.length ? (combs[rootIdx] ?? " ") : null, ...laterCombs];
    return assemble(p, c);
  };
  const out = [];
  if (!rootDark) out.push(build(`.${SCOPE}{S}${rootTokens.map(renamed).join("")}`, later));
  if (rootDark || laterDark)
    out.push(
      build(
        `.${SCOPE}{S}${DARK_ROOT}${rootTokens.map(renamed).join("")}`,
        later.map((p) =>
          simpleTokens(p)
            .filter((t) => t !== ".dark")
            .join(""),
        ),
      ),
    );
  const testParts = [...pre, [".ax", ...rootTokens].join(""), ...later];
  const testCombs = [...preCombs, pre.length ? (combs[rootIdx] ?? " ") : null, ...laterCombs];
  const test = stripComplex(assemble(testParts, testCombs)).text;
  // the test runs on the board (real headings); the output matches the demoted copies
  return { out: out.map(demoteHeadingTags), test };
}

/* ── headings: the copy has none (see the header) ───────────────────────────────────────── */
const HEADING_TAG = /^h[1-6]$/i;
const headingStandIn = (tag) => `div:where([data-axl-h="${tag.toLowerCase()}"])`;
/** A selector with every `h1` … `h6` type selector (also inside :is / :where / :not / :has) replaced. */
function demoteHeadingTags(sel) {
  if (!/(^|[^\w-])h[1-6](?![\w-])/i.test(sel)) return sel;
  return splitTop(sel)
    .map((complex) => {
      const { parts, combs } = parseComplex(complex);
      const out = parts.map((cmp) =>
        simpleTokens(cmp)
          .map((t) => {
            if (HEADING_TAG.test(t)) return headingStandIn(t);
            const m = /^(:{1,2}[\w-]+)\((.*)\)$/s.exec(t);
            if (m && /^:(is|where|not|has|matches|-webkit-any)$/i.test(m[1]))
              return `${m[1]}(${demoteHeadingTags(m[2])})`;
            return t;
          })
          .join(""),
      );
      return joinComplex(out, combs);
    })
    .join(",");
}
/** The browser's own heading styles, for the demoted copies (zero specificity: every canvas rule wins). */
const HEADING_UA = [
  ["h1", "2em", "0.67em"],
  ["h2", "1.5em", "0.83em"],
  ["h3", "1.17em", "1em"],
  ["h4", "1em", "1.33em"],
  ["h5", "0.83em", "1.67em"],
  ["h6", "0.67em", "2.33em"],
]
  .map(
    ([h, size, margin]) =>
      `:where(.${SCOPE} [data-axl-h="${h}"]){display:block;font-size:${size};font-weight:bold;margin-block:${margin};margin-inline:0}`,
  )
  .join("\n");

/* ── stylesheets ────────────────────────────────────────────────────────────────────────── */
/** Properties a `display: contents` ancestor still hands down. */
const INHERITED = new Set(
  `color font font-family font-size font-style font-weight font-variant font-stretch font-feature-settings font-variation-settings font-kerning font-optical-sizing font-size-adjust font-synthesis font-variant-numeric font-variant-ligatures font-variant-caps font-variant-east-asian font-variant-alternates font-variant-position line-height letter-spacing word-spacing text-align text-align-last text-indent text-transform text-shadow text-wrap text-wrap-mode text-wrap-style text-rendering text-underline-offset text-underline-position text-decoration-skip-ink text-emphasis text-emphasis-color text-emphasis-style text-emphasis-position text-orientation text-size-adjust -webkit-text-size-adjust white-space white-space-collapse word-break overflow-wrap word-wrap hyphens line-break tab-size direction writing-mode visibility cursor pointer-events list-style list-style-type list-style-position list-style-image quotes caption-side border-collapse border-spacing empty-cells orphans widows color-scheme accent-color caret-color paint-order fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-miterlimit clip-rule marker marker-start marker-mid marker-end shape-rendering image-rendering -webkit-font-smoothing -moz-osx-font-smoothing -webkit-text-fill-color -webkit-text-stroke -webkit-text-stroke-color -webkit-text-stroke-width ruby-position user-select -webkit-user-select`.split(
    /\s+/,
  ),
);
const VIEWPORT_MEDIA = /\b(width|height|aspect-ratio|orientation|resolution)\b/;
/** Properties that name (or shape) a scroll or view timeline its descendants play on. */
const TIMELINE_NAMES = /^(view|scroll)-timeline(-name|-axis|-inset)?$/;

let order = 0;
/** key -> { ctx, selectors: [{ raw, out, test }], decls, sources:Set, order } */
const rules = new Map();
const keyframes = new Map();
const tests = new Map(); // test selector -> index
const testList = [];
const testIndex = (t) => {
  if (!tests.has(t)) {
    tests.set(t, testList.length);
    testList.push(t);
  }
  return tests.get(t);
};
const viewportQueries = new Set();
const plans = new Map();

function addSheet(text, source) {
  let root;
  try {
    root = postcss.parse(text);
  } catch (err) {
    warn(`${source}: CSS does not parse (${err.message}); skipped`);
    return;
  }
  const walk = (nodes, ctx) => {
    for (const n of nodes ?? []) {
      if (n.type === "rule") {
        if (n.nodes?.some((x) => x.type === "rule"))
          warn(`${source}: nested rule under ${n.selector} not supported; inner rules skipped`);
        const decls = n.nodes
          .filter((d) => d.type === "decl")
          .map((d) => ({ prop: d.prop, value: d.value, important: d.important }));
        if (!decls.length) continue;
        const body = decls
          .map((d) => `${d.prop}:${d.value}${d.important ? "!important" : ""}`)
          .join(";");
        const sel = n.selector.replace(/\s+/g, " ").trim();
        const ctxKey = ctx.map((a) => `@${a.name} ${a.params}`).join(" ");
        const key = `${ctxKey}|${sel}{${body}`;
        let r = rules.get(key);
        if (!r) {
          r = {
            ctx,
            decls,
            body,
            sources: new Set(),
            order: order++,
            selectors: splitTop(sel).map((raw) => {
              if (!plans.has(raw)) {
                const plan = planSelector(raw);
                plans.set(raw, {
                  ...plan,
                  t: testIndex(plan.test),
                  interaction: isInteractionOnly(raw),
                });
              }
              return { raw, ...plans.get(raw) };
            }),
          };
          rules.set(key, r);
        }
        r.sources.add(source);
      } else if (n.type === "atrule") {
        const name = n.name.toLowerCase();
        if (["media", "supports", "layer", "container"].includes(name) && n.nodes) {
          if (name === "media" && VIEWPORT_MEDIA.test(n.params)) viewportQueries.add(n.params);
          walk(n.nodes, [...ctx, { name, params: n.params.replace(/\s+/g, " ").trim() }]);
        } else if (name.endsWith("keyframes")) {
          const prev = keyframes.get(n.params);
          const kfText = n.nodes
            .map((x) => x.toString())
            .join("")
            .replace(/\s+/g, " ");
          if (prev && prev !== kfText)
            warn(`@keyframes ${n.params} differs between sources; the first is used`);
          if (!prev) keyframes.set(n.params, kfText);
        } else if (name === "font-face" || name === "import" || name === "charset") {
          // fonts come from the site; imports are not followed
        } else warn(`${source}: @${name} ${n.params} not carried over`);
      }
    }
  };
  walk(root.nodes, []);
}

// Source order mirrors a board's cascade: brand.css, then land.css, then the boards' own blocks.
const canvases = [...new Set(shots.map((s) => s.canvas))];
const boardsOf = new Map();
for (const s of shots) {
  const k = `${s.canvas}/${s.board}`;
  if (!boardsOf.has(k)) boardsOf.set(k, { canvas: s.canvas, board: s.board, shots: [] });
  boardsOf.get(k).shots.push(s);
}
/** A canvas's own brand.css / land.css, else the site canvas's (a rebuilt board's folder has none). */
const sheetPath = (canvas, file) => {
  const own = join(canvas, file);
  if (existsSync(own)) return own;
  return SITE_CANVAS && existsSync(join(SITE_CANVAS, file)) ? join(SITE_CANVAS, file) : own;
};
const sheetId = (canvas, file) => {
  const p = sheetPath(canvas, file);
  return existsSync(p) ? `${file}#${readFileSync(p, "utf8").length.toString(36)}` : null;
};
const sheetsRead = new Set();
for (const file of ["brand.css", "land.css"])
  for (const c of canvases) {
    const p = sheetPath(c, file);
    if (sheetsRead.has(p)) continue;
    sheetsRead.add(p);
    if (existsSync(p)) addSheet(readFileSync(p, "utf8"), sheetId(c, file));
    else warn(`${c} has no ${file}`);
  }
for (const { canvas, board } of boardsOf.values()) {
  // comments left out: a rebuilt board's header names its style element in words
  const html = readFileSync(join(canvas, `${board}.dc.html`), "utf8").replace(
    /<!--[\s\S]*?-->/g,
    "",
  );
  const blocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  addSheet(blocks.join("\n"), `${canvas}/${board}`);
}
const shotSources = (s) =>
  new Set([
    sheetId(s.canvas, "brand.css"),
    sheetId(s.canvas, "land.css"),
    `${s.canvas}/${s.board}`,
  ]);

/* ── pictures ───────────────────────────────────────────────────────────────────────────── */
// The design folder holds every canvas version side by side (canvas-v18 … canvas-v21-3) with their
// blob stores and photo maps: a board of one version often shows a picture stored with another.
const designRoots = [...new Set([...canvases, DEFAULT_CANVAS].map((c) => resolve(c, "..", "..")))];
const siblings = (name) =>
  designRoots.flatMap((root) =>
    existsSync(root)
      ? readdirSync(root)
          .sort()
          .reverse()
          .map((d) => join(root, d, name))
      : [],
  );
const blobDirs = [
  ...(process.env.LAND_BLOBS ?? "").split(":").filter(Boolean),
  ...canvases.map((c) => resolve(c, "..", "blobs")),
  ...siblings("blobs"),
  // the site's own copies, last: a rebuilt board names its pictures by the ids they were copied under
  OUT_BLOBS,
];
const blobFile = new Map();
const libraryBlob = new Map(); // id -> site path of the photo library copy
const libraries = [
  PHOTO_MAP,
  ...canvases.map((c) => resolve(c, "..", "assets-landing.json")),
  ...siblings("assets-landing.json"),
];
for (const libFile of [...new Set(libraries)].reverse()) {
  try {
    const lib = JSON.parse(readFileSync(libFile, "utf8"));
    for (const [img, addr] of Object.entries(lib)) {
      const id = String(addr).split("/").pop();
      const file = join(WEB, "public", "photos", `${img}.webp`);
      blobFile.set(id, file);
      libraryBlob.set(id, `/photos/${img}.webp`);
    }
  } catch {
    // no photo map there
  }
}
for (const d of [...new Set(blobDirs)].reverse())
  if (existsSync(d))
    for (const name of readdirSync(d))
      blobFile.set(name.replace(/\.[a-z0-9]+$/i, ""), join(d, name));

/* ── fonts: the site's own files answer the boards' Google Fonts link ───────────────────── */
const LOCAL_FONT = "https://fonts.gstatic.com/__local/";
let fontCss = "";
for (const m of readFileSync(join(WEB, "styles", "fonts.css"), "utf8").matchAll(
  /@import "([^"]+)"/g,
)) {
  const file = webRequire.resolve(m[1]);
  const pkgDir = dirname(file);
  fontCss += readFileSync(file, "utf8").replace(
    /url\(\.\/files\/([^)]+)\)/g,
    (_, f) => `url(${LOCAL_FONT}${encodeURIComponent(join(pkgDir, "files", f))})`,
  );
}

/* ── the boards ─────────────────────────────────────────────────────────────────────────── */
/**
 * A grab's `set` ("<selector>{prop:value;…}" blocks): declarations written on the matching
 * elements as important inline styles, so the captured markup carries them; `undoSet` puts the
 * board back for its next shot. Kept in step with land-shot.mjs.
 */
function applySet(text) {
  window.__lvSet = [];
  for (const [, sel, body] of text.matchAll(/([^{}]+)\{([^}]*)\}/g))
    for (const e of document.querySelectorAll(sel.trim()))
      for (const decl of body.split(";")) {
        const i = decl.indexOf(":");
        if (i < 0) continue;
        const prop = decl.slice(0, i).trim();
        window.__lvSet.push([
          e,
          prop,
          e.style.getPropertyValue(prop),
          e.style.getPropertyPriority(prop),
        ]);
        e.style.setProperty(prop, decl.slice(i + 1).trim(), "important");
      }
}
function undoSet() {
  for (const [e, prop, value, prio] of (window.__lvSet ?? []).reverse())
    e.style.setProperty(prop, value, prio);
  window.__lvSet = [];
}
/** Kept in step with land-shot.mjs (DEVICES, STAGES, frames()): the same index finds the same frame. */
const DEVICES = [
  [".fr-browser .fr-view, .ld-browser .ld-screen", "browser"],
  [".fr-window .fr-view", "window"],
  [".fr-iphone .fr-screen, .ld-shot .device, .device", "phone"],
  [".fr-android .fr-screen", "android"],
  [".fr-ipad .fr-screen", "tablet"],
];
const STAGES = ".fr-stage, .ld-shot > .ld-detail, .ld-detail";
/** Hardware the site's frames draw themselves: hidden as in the pictures. */
const HIDE_VISIBILITY = ".ld-corner,.fr-corner";
/** A device's own hardware: hidden in a device frame (the site draws it), kept in a stage (a phone drawn whole). */
const HIDE_HARDWARE = ".fr-island,.fr-sbar,.fr-homeind,.fr-btns";
const HIDE_DISPLAY = ".device>.ld-sbar";
/** A card's band of light (no sheen on any tier, see the header): out of the markup and the stylesheet. */
const SHEEN_LAYERS = ".mc-hcsh,.ma-hcsh,.hhb-card .shine";
/** A selector whose subject is a sheen layer (with its own pseudo-element or state); a `:not()` mention is not. */
const SHEEN_SUBJECT =
  /(?:\.m[ac]-hcsh|\.hhb-card[^\s>+~]*\s+\.shine)(?![\w-])(?:[:.[][^\s>+~()]*)*$/;

const browser = await chromium.launch();
const results = [];
const mediaDecision = new Map();
for (const { canvas, board, shots: boardShots } of boardsOf.values()) {
  const url = `file://${canvas}/${board}.dc.html`;
  const probe = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await probe.route(/^https?:/, (r) => r.abort());
  await probe.goto(url);
  // the board's root; a rebuilt board has one per shot, stacked: the size of them all
  const size = await probe.evaluate(() => {
    const boxes = [...document.querySelectorAll(".ax")].map((e) => e.getBoundingClientRect());
    if (!boxes.length) return null;
    const top = Math.min(...boxes.map((b) => b.top));
    return {
      w: Math.ceil(Math.max(...boxes.map((b) => b.width))),
      h: Math.ceil(Math.max(...boxes.map((b) => b.bottom)) - top),
    };
  });
  await probe.close();
  if (!size) {
    for (const s of boardShots) warn(`${s.target}: ${board} has no .ax root; left as a picture`);
    continue;
  }
  const page = await browser.newPage({
    viewport: { width: size.w, height: Math.min(size.h, 1200) },
  });
  const missing = new Set();
  // a rebuilt board: the canvas stylesheets from the site canvas, photo library copies from the site
  if (canvas === REBUILT) {
    for (const sheet of ["brand.css", "land.css"])
      await page.route(`file://${REBUILT}/${sheet}`, (route) =>
        route.fulfill({ path: sheetPath(canvas, sheet) }),
      );
    await page.route(/^file:\/\/\/photos\//, (route) =>
      route.fulfill({ path: join(WEB, "public", new URL(route.request().url()).pathname) }),
    );
  }
  await page.route(/^https?:|\/_blob\//, (route) => {
    const u = route.request().url();
    if (u.startsWith("https://fonts.googleapis.com/"))
      return route.fulfill({ contentType: "text/css", body: fontCss });
    if (u.startsWith(LOCAL_FONT))
      return route.fulfill({ path: decodeURIComponent(u.slice(LOCAL_FONT.length)) });
    const blob = /\/_blob\/([a-f0-9]+)/.exec(u)?.[1];
    if (blob) {
      const f = blobFile.get(blob);
      if (f && existsSync(f)) return route.fulfill({ path: f });
      missing.add(blob);
    }
    return route.abort();
  });
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  const media = await page.evaluate(
    (qs) => qs.map((q) => [q, matchMedia(q).matches]),
    [...viewportQueries],
  );
  // a viewport query is answered at this board's own width (desktop boards 1440, phone boards 390)
  for (const [q, m] of media) {
    if (!mediaDecision.has(q)) mediaDecision.set(q, new Set());
    if (m) mediaDecision.get(q).add(`${canvas}/${board}`);
  }
  // number the frames exactly as land-shot.mjs does
  await page.evaluate(
    ({ devices, stages }) => {
      const found = [];
      for (const [sel, kind] of devices)
        for (const el of document.querySelectorAll(sel)) found.push({ el, kind });
      const deviceEls = found.map((f) => f.el);
      for (const el of document.querySelectorAll(stages))
        if (!deviceEls.some((d) => el.contains(d))) found.push({ el, kind: "stage" });
      found
        .filter((f) => !found.some((o) => o.el !== f.el && o.el.contains(f.el)))
        .sort((a, b) =>
          a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
        )
        .forEach(({ el }, i) => el.setAttribute("data-land-shot", String(i)));
    },
    { devices: DEVICES, stages: STAGES },
  );
  for (const s of boardShots) {
    const prefix = `lv-${s.target.replace("/", "-")}-`;
    // `set`: the re-framing of a board window (its zoom, offset, size, or a colour), as inline styles
    if (s.set) await page.evaluate(applySet, s.set);
    // `drop`: parts left out of a deliberately framed panel; the panel closes up around them
    // (display none while measured and captured, put back for the board's next shot)
    if (s.drop)
      await page.evaluate((sel) => {
        for (const e of document.querySelectorAll(sel)) {
          e.dataset.lvDrop = e.style.getPropertyValue("display");
          e.style.setProperty("display", "none", "important");
        }
      }, s.drop);
    const res = await page.evaluate(extract, {
      selector: s.selector,
      nth: Number(s.nth ?? 0),
      index: s.selector ? null : String(s.index),
      tests: testList,
      prefix,
      hideVisibility: [
        HIDE_VISIBILITY,
        ...(s.kind === "stage" ? [] : [HIDE_HARDWARE]),
        ...(s.hide ? [s.hide] : []),
      ].join(","),
      hideDisplay: [HIDE_DISPLAY, SHEEN_LAYERS, ...(s.drop ? ["[data-lv-drop]"] : [])].join(","),
      inherited: [...INHERITED],
    });
    if (s.drop)
      await page.evaluate((sel) => {
        for (const e of document.querySelectorAll(sel)) {
          e.style.setProperty("display", e.dataset.lvDrop ?? "");
          delete e.dataset.lvDrop;
        }
      }, s.drop);
    if (s.set) await page.evaluate(undoSet);
    if (res.error) {
      warn(`${s.target}: ${res.error}; left as a picture`);
      continue;
    }
    for (const w of res.warnings) warn(`${s.target}: ${w}`);
    results.push({ ...s, ...res, sources: shotSources(s) });
  }
  if (missing.size)
    console.error(`land-live: ${board}: no local file for ${[...missing].join(", ")}`);
  await page.close();
}
await browser.close();

/** Runs in the board page: the frame's markup, its size and which test selectors match it. */
function extract({
  selector,
  nth,
  index,
  tests: matchTests,
  prefix,
  hideVisibility,
  hideDisplay,
  inherited,
}) {
  const warnings = [];
  const el = selector
    ? document.querySelectorAll(selector)[nth]
    : document.querySelector(`[data-land-shot="${index}"]`);
  if (!el) return { error: selector ? `no element ${selector} #${nth}` : `no frame #${index}` };
  const axRoot = el.closest(".ax");
  if (!axRoot) return { error: "the frame is not inside a .ax root" };
  const INH = new Set(inherited);

  // theme: the nearest of .dark / .light around the frame
  const dk = el.closest(".dark");
  const lt = el.closest(".light");
  const theme =
    dk && (!lt || lt.contains(dk)) ? "dark" : dk && lt && dk.contains(lt) ? "light" : null;

  // size: the frame's own layout box, times its own scale (a phone screen is scaled with --fr-k)
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const keep = el.style.getPropertyValue("transform");
  const keepPrio = el.style.getPropertyPriority("transform");
  el.style.setProperty("transform", "none", "important");
  const r0 = el.getBoundingClientRect();
  el.style.setProperty("transform", keep, keepPrio);
  const m = cs.transform === "none" ? new DOMMatrix() : new DOMMatrix(cs.transform);
  if (Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6) warnings.push("the frame is rotated or skewed");
  const anc = el.offsetWidth ? r0.width / el.offsetWidth : 1;
  let layoutW = r0.width;
  let layoutH = r0.height;
  if (Math.abs(anc - 1) > 0.02) {
    warnings.push(
      `the frame sits in a scaled ancestor (${anc.toFixed(3)}); its layout size is used`,
    );
    layoutW = el.offsetWidth;
    layoutH = el.offsetHeight;
  }
  const dx = r.left - r0.left;
  const dy = r.top - r0.top;
  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)
    warnings.push(`the frame's own transform moves it by ${dx.toFixed(1)},${dy.toFixed(1)}`);
  const round = (n) => Math.round(n * 100) / 100;
  const viewW = round(layoutW * m.a);
  const viewH = round(layoutH * m.d);

  // which selectors match: the frame and everything in it (full rules), the board root (full),
  // the ancestors in between (inherited values only)
  const chain = [];
  if (el !== axRoot)
    for (let a = el.parentElement; a && a !== axRoot; a = a.parentElement) chain.push(a);
  const full = [];
  const chainOnly = [];
  const bad = [];
  matchTests.forEach((t, i) => {
    try {
      if (el.matches(t) || el.querySelector(t) || axRoot.matches(t)) full.push(i);
      else if (chain.some((a) => a.matches(t))) chainOnly.push(i);
    } catch {
      bad.push(i);
      full.push(i);
    }
  });

  // the copy
  const clone = el.cloneNode(true);
  const all = (root) => [root, ...root.querySelectorAll("*")];
  // A picture's size from its width / height attributes is lost to the site's base styles
  // (img { height: auto }) and to the reset of the generated stylesheet: keep the board's result.
  {
    const from = all(el);
    all(clone).forEach((c, i) => {
      if (c.localName === "img" && (c.hasAttribute("width") || c.hasAttribute("height"))) {
        const b = from[i].getBoundingClientRect();
        if (!c.style.width) c.style.setProperty("width", `${from[i].offsetWidth || b.width}px`);
        if (!c.style.height) c.style.setProperty("height", `${from[i].offsetHeight || b.height}px`);
      }
    });
  }
  for (const e of clone.querySelectorAll(
    "script,noscript,template,style,link,meta,iframe,object,embed",
  ))
    e.remove();
  for (const e of all(clone).filter((x) => x.matches(hideDisplay))) e.remove();
  for (const e of all(clone).filter((x) => x.matches(hideVisibility)))
    e.style.setProperty("visibility", "hidden");
  for (const e of all(clone)) {
    for (const a of Array.from(e.attributes)) {
      const n = a.name.toLowerCase();
      if (
        n.startsWith("on") ||
        ["data-land-shot", "contenteditable", "autofocus", "tabindex", "accesskey"].includes(n)
      )
        e.removeAttribute(a.name);
    }
    if (e.localName === "img") {
      e.setAttribute("loading", "lazy");
      e.setAttribute("decoding", "async");
    }
  }
  if (el === axRoot) clone.classList.remove("ax", "dark", "light");

  // ids: definitions used from outside the frame are copied in; every id gets the shot's prefix
  const URL_REF = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/g;
  const isHref = (n) => n === "href" || n === "xlink:href";
  const refsOf = (a) =>
    isHref(a.name)
      ? a.value.length > 1 && a.value.startsWith("#")
        ? [a.value.slice(1)]
        : []
      : [...a.value.matchAll(URL_REF)].map((x) => x[1]);
  const IDREFS = [
    "aria-labelledby",
    "aria-describedby",
    "aria-controls",
    "aria-owns",
    "for",
    "list",
  ];
  const defs = [];
  const own = () =>
    new Set([...all(clone), ...defs.flatMap(all)].filter((e) => e.id).map((e) => e.id));
  for (let pass = 0; pass < 5; pass++) {
    const have = own();
    const need = new Set();
    for (const e of [...all(clone), ...defs.flatMap(all)])
      for (const a of e.attributes) for (const id of refsOf(a)) if (!have.has(id)) need.add(id);
    if (!need.size) break;
    for (const id of need) {
      const src = document.getElementById(id);
      if (src) defs.push(src.cloneNode(true));
      else warnings.push(`#${id} is referenced but not defined on the board`);
    }
  }
  const ids = own();
  for (const e of [...all(clone), ...defs.flatMap(all)]) {
    if (e.id) e.id = prefix + e.id;
    for (const a of Array.from(e.attributes)) {
      let v = a.value;
      if (IDREFS.includes(a.name))
        v = v
          .split(/\s+/)
          .map((x) => (ids.has(x) ? prefix + x : x))
          .join(" ");
      else if (isHref(a.name)) {
        if (v.startsWith("#") && ids.has(v.slice(1))) v = `#${prefix}${v.slice(1)}`;
      } else v = v.replace(URL_REF, (whole, id) => (ids.has(id) ? `url(#${prefix}${id})` : whole));
      if (v !== a.value) e.setAttribute(a.name, v);
    }
  }
  const links = clone.querySelectorAll("a[href]").length;
  if (links) warnings.push(`${links} link(s) inside the frame keep their href`);

  // the frame at the root's top-left corner, at its board size
  const pos = cs.position;
  clone.style.setProperty("margin", "0", "important");
  clone.style.setProperty("width", `${round(layoutW)}px`, "important");
  clone.style.setProperty("height", `${round(layoutH)}px`, "important");
  clone.style.setProperty("max-width", "none", "important");
  clone.style.setProperty("max-height", "none", "important");
  if (pos === "absolute" || pos === "fixed") {
    clone.style.setProperty("position", "absolute", "important");
    for (const [k, v] of [
      ["top", "0"],
      ["left", "0"],
      ["right", "auto"],
      ["bottom", "auto"],
    ])
      clone.style.setProperty(k, v, "important");
  } else if (pos === "sticky") clone.style.setProperty("position", "relative", "important");

  // the ancestors, kept as display: contents (selectors and inherited values only)
  const keepStyle = (from) => {
    const out = [];
    for (let i = 0; i < from.style.length; i++) {
      const p = from.style[i];
      if (p.startsWith("--") || INH.has(p))
        out.push(
          `${p}:${from.style.getPropertyValue(p)}${from.style.getPropertyPriority(p) ? "!important" : ""}`,
        );
    }
    return out;
  };
  let inner = null;
  let outer = null;
  for (const a of [...chain].reverse()) {
    const html = a.namespaceURI === "http://www.w3.org/1999/xhtml";
    if (!html) warnings.push(`ancestor <${a.localName}> is not HTML; drawn as a div`);
    const w = document.createElement(html ? a.localName : "div");
    const cls = [...a.classList].filter((c) => c !== "dark" && c !== "light");
    if (cls.length) w.className = cls.join(" ");
    for (const at of a.attributes)
      if (
        ["lang", "dir"].includes(at.name) ||
        (at.name.startsWith("data-") && at.name !== "data-land-shot")
      )
        w.setAttribute(at.name, at.value);
    w.setAttribute("style", ["display:contents!important", ...keepStyle(a)].join(";"));
    if (inner) inner.append(w);
    else outer = w;
    inner = w;
  }
  const holder = document.createElement("div");
  (inner ?? holder).append(clone);
  if (defs.length) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
    const d = document.createElementNS(NS, "defs");
    d.append(...defs);
    svg.append(d);
    (inner ?? holder).append(svg);
  }
  if (outer) holder.append(outer);
  // headings become divs (same classes and attributes): a frame never adds to the page's outline
  for (const h of holder.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    const d = document.createElement("div");
    for (const at of h.attributes) d.setAttribute(at.name, at.value);
    d.setAttribute("data-axl-h", h.localName);
    d.append(...h.childNodes);
    h.replaceWith(d);
  }
  const rootClass = [...axRoot.classList].filter((c) => !["ax", "dark", "light"].includes(c));
  const rootStyle = {};
  for (const p of keepStyle(axRoot)) {
    const i = p.indexOf(":");
    rootStyle[p.slice(0, i)] = p.slice(i + 1);
  }
  return {
    html: holder.innerHTML,
    viewW,
    viewH,
    theme,
    dir: getComputedStyle(el).direction,
    rootClasses: rootClass,
    lang: axRoot.getAttribute("lang") || document.documentElement.lang || "en",
    rootStyle,
    full,
    chainOnly,
    bad: bad.map((i) => matchTests[i]),
    warnings,
  };
}

/* ── which rules each shot keeps ────────────────────────────────────────────────────────── */
const fullSets = results.map((r) => new Set(r.full));
const chainSets = results.map((r) => new Set(r.chainOnly));
for (const r of results)
  for (const b of r.bad) warn(`${r.target}: selector the browser cannot test, kept: ${b}`);
const scopeIds = new Map(); // source -> class
const scopeOf = (sources) => {
  const cls = [...sources].map((s) => {
    if (!scopeIds.has(s)) scopeIds.set(s, `${SCOPE_ID}${scopeIds.size}`);
    return `.${scopeIds.get(s)}`;
  });
  return `:where(${cls.join(",")})`;
};

const outRules = []; // { ctx, selectors, body, order }
const usedKeyframes = new Set();
const KF_PROPS = /^(-webkit-)?animation(-name)?$/;
for (const r of [...rules.values()].sort((a, b) => a.order - b.order)) {
  // a viewport query is decided at each board's width: the rule then holds for those boards only
  const ctx = [];
  let onBoards = null;
  for (const a of r.ctx) {
    if (a.name === "media" && VIEWPORT_MEDIA.test(a.params)) {
      const yes = mediaDecision.get(a.params) ?? new Set();
      onBoards = onBoards ? new Set([...onBoards].filter((b) => yes.has(b))) : yes;
    } else ctx.push(a);
  }
  if (onBoards && !onBoards.size) continue;
  const owners = results
    .map((s, i) =>
      [...r.sources].some((src) => s.sources.has(src)) &&
      (!onBoards || onBoards.has(`${s.canvas}/${s.board}`))
        ? i
        : -1,
    )
    .filter((i) => i >= 0);
  const others = results.map((_, i) => i).filter((i) => !owners.includes(i));
  const full = [];
  const chained = [];
  let contaminates = false;
  for (const s of r.selectors) {
    if (s.interaction || SHEEN_SUBJECT.test(s.raw)) continue;
    const ownFull = owners.some((i) => fullSets[i].has(s.t));
    const ownChain = !ownFull && owners.some((i) => chainSets[i].has(s.t));
    if (!ownFull && !ownChain) continue;
    if (others.some((i) => fullSets[i].has(s.t) || chainSets[i].has(s.t))) contaminates = true;
    (ownFull ? full : chained).push(s);
  }
  if (!full.length && !chained.length) continue;
  // scoped to its own sources (or, under a viewport query, to the boards where it held)
  const scope =
    onBoards && owners.length < results.length
      ? scopeOf(onBoards)
      : contaminates
        ? scopeOf(r.sources)
        : "";
  const fill = (list) => [
    ...new Set(list.flatMap((s) => s.out.map((o) => o.replace("{S}", scope)))),
  ];
  const emit = (sels, decls) => {
    if (!sels.length || !decls.length) return;
    for (const d of decls)
      if (KF_PROPS.test(d.prop))
        for (const name of keyframes.keys())
          if (new RegExp(`(^|[\\s,])${name}([\\s,]|$)`).test(d.value)) usedKeyframes.add(name);
    outRules.push({ ctx, selectors: sels, decls, order: r.order });
  };
  emit(fill(full), r.decls);
  emit(
    fill(chained),
    r.decls.filter((d) => d.prop.startsWith("--") || INHERITED.has(d.prop.toLowerCase())),
  );
  // A timeline an ancestor names (`.lm-sc{view-timeline:--fbf block}`) would be lost on its
  // display: contents copy, which has no box: the rows, chips and bars that play on it would then
  // stay on their first, hidden keyframe. The shot's root is a box around the same frame, so it names
  // the timeline instead (with the rule's own scope: no new scope class is handed out).
  if (chained.length)
    emit(
      [`.${SCOPE}${scope}`],
      r.decls.filter((d) => TIMELINE_NAMES.test(d.prop.toLowerCase())),
    );
}
// the scope classes each shot's root carries
for (const s of results) {
  s.rootClass = [
    ...(BOX ? ["axb"] : []),
    ...s.rootClasses,
    ...[...scopeIds.entries()]
      .filter(([src]) => s.sources.has(src) || src === `${s.canvas}/${s.board}`)
      .map(([, cls]) => cls),
  ].join(" ");
}

/* ── pictures: copy what the kept shots use ─────────────────────────────────────────────── */
const blobsUsed = new Map(); // id -> site url
const shotsOut = [];
for (const s of results) {
  const ids = [...new Set([...s.html.matchAll(/\/_blob\/([a-f0-9]+)/g)].map((m) => m[1]))];
  const lost = ids.filter((id) => !blobFile.get(id) || !existsSync(blobFile.get(id)));
  if (lost.length) {
    warn(`${s.target}: picture(s) ${lost.join(", ")} have no local file; left as a picture`);
    continue;
  }
  shotsOut.push(s);
  for (const id of ids) blobsUsed.set(id, null);
}
const cssBlobIds = new Set();
for (const r of outRules)
  for (const d of r.decls)
    for (const m of d.value.matchAll(/\/_blob\/([a-f0-9]+)/g)) cssBlobIds.add(m[1]);
for (const id of cssBlobIds) {
  if (blobFile.get(id) && existsSync(blobFile.get(id))) blobsUsed.set(id, null);
  else warn(`stylesheet picture /_blob/${id} has no local file`);
}
mkdirSync(OUT_BLOBS, { recursive: true });
const keepBlobFiles = new Set();
for (const id of blobsUsed.keys()) {
  if (libraryBlob.has(id) && existsSync(join(WEB, "public", libraryBlob.get(id)))) {
    blobsUsed.set(id, libraryBlob.get(id));
    continue;
  }
  const src = blobFile.get(id);
  let ext = extname(src).toLowerCase() || ".bin";
  if (ext === ".bin") {
    const meta = await sharp(src)
      .metadata()
      .catch(() => null);
    ext = meta?.format ? `.${meta.format === "jpeg" ? "jpg" : meta.format}` : ".bin";
  }
  const raster = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif"].includes(ext);
  const big = statSync(src).size > 100_000;
  let name;
  if (resolve(dirname(src)) === OUT_BLOBS) {
    // already the site's copy (a rebuilt board's picture): kept as it is
    name = src.slice(OUT_BLOBS.length + 1);
  } else if (raster && big) {
    name = `${id}.webp`;
    await sharp(src)
      .resize({ width: 1600, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(join(OUT_BLOBS, name));
  } else {
    name = `${id}${ext}`;
    copyFileSync(src, join(OUT_BLOBS, name));
  }
  keepBlobFiles.add(name);
  blobsUsed.set(id, `/shots/_blob/${name}`);
}
// The other build's pictures stay: the box build removes nothing, the full build keeps what the
// box shots and their stylesheet name.
if (!BOX) {
  for (const t of boxTargets) {
    const f = join(OUT_GENERATED, `${t}.ts`);
    if (existsSync(f))
      for (const m of readFileSync(f, "utf8").matchAll(/\/shots\/_blob\/([\w.-]+)/g))
        keepBlobFiles.add(m[1]);
  }
  if (existsSync(OUT_CSS_BOX))
    for (const m of readFileSync(OUT_CSS_BOX, "utf8").matchAll(/\/shots\/_blob\/([\w.-]+)/g))
      keepBlobFiles.add(m[1]);
  // the pictures of the rebuilt boards (named `/_blob/<id>`, the file is `<id>.<ext>`)
  if (existsSync(REBUILT)) {
    const ids = new Set();
    for (const f of readdirSync(REBUILT))
      if (f.endsWith(".dc.html"))
        for (const m of readFileSync(join(REBUILT, f), "utf8").matchAll(/\/_blob\/([a-f0-9]+)/g))
          ids.add(m[1]);
    for (const f of readdirSync(OUT_BLOBS))
      if (ids.has(f.replace(/\.[a-z0-9]+$/i, ""))) keepBlobFiles.add(f);
  }
  for (const f of readdirSync(OUT_BLOBS)) if (!keepBlobFiles.has(f)) rmSync(join(OUT_BLOBS, f));
}
/** Large inline pictures (data: URIs of 1 KB or more) become files too: the stylesheet loads on every page. */
const DATA_URI = /data:image\/(svg\+xml|png|jpeg|webp|gif)(;base64)?,([A-Za-z0-9+/=%._~!*'()-]+)/g;
const externalize = (text) =>
  text.replace(DATA_URI, (whole, type, b64, body) => {
    if (whole.length < 1024) return whole;
    const bytes = b64 ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body));
    const ext = type === "svg+xml" ? "svg" : type === "jpeg" ? "jpg" : type;
    const name = `d-${createHash("sha1").update(bytes).digest("hex").slice(0, 16)}.${ext}`;
    if (!keepBlobFiles.has(name)) writeFileSync(join(OUT_BLOBS, name), bytes);
    keepBlobFiles.add(name);
    return `/shots/_blob/${name}`;
  });
const rewriteBlobs = (text) =>
  externalize(text.replace(/\/_blob\/([a-f0-9]+)/g, (whole, id) => blobsUsed.get(id) ?? whole));

/* ── the stylesheet ─────────────────────────────────────────────────────────────────────── */
const SITE_FAMILIES = new Set([
  "barlow",
  "barlow condensed",
  "geist",
  "geist mono",
  "tajawal",
  "changa",
  "ibm plex sans arabic",
  "roboto",
  "roboto condensed",
]);
const GENERIC =
  /^(ui-[\w-]+|system-ui|sans-serif|serif|monospace|cursive|fantasy|inherit|initial|unset|-apple-system|blinkmacsystemfont|menlo|consolas|monaco|sfmono-regular|"sfmono-regular")$/i;
const unknownFonts = new Set();
const kfName = (name) => `${KF_PREFIX}-${name}`;
const declText = (d) => {
  let v = rewriteBlobs(d.value);
  if (KF_PROPS.test(d.prop))
    for (const name of usedKeyframes)
      v = v.replace(
        new RegExp(`(^|[\\s,])${name}(?=[\\s,]|$)`, "g"),
        (_, a) => `${a}${kfName(name)}`,
      );
  if (/^(font|font-family|--font-[\w-]+)$/.test(d.prop))
    for (const m of v.matchAll(/"([^"]+)"|'([^']+)'/g)) {
      const f = (m[1] ?? m[2]).toLowerCase();
      if (!SITE_FAMILIES.has(f) && !GENERIC.test(f)) unknownFonts.add(f);
    }
  return `${d.prop}:${v}${d.important ? "!important" : ""}`;
};
// The motion tokens have one source, the brand CSS (ACA-2385, kit/motion-tokens.ts): a board's own
// copy of them (the canvas's lab values) is never written again, so the frames move on the site's clock.
const MOTION_TOKEN =
  /^--(?:motion-(?:instant|quick|snap|sprint|sweep)|ease-(?:burst|drive|sweep|press))$/;
let css = "";
let open = [];
const ctxEq = (a, b) =>
  a.length === b.length && a.every((x, i) => x.name === b[i].name && x.params === b[i].params);
for (const rule of outRules) {
  const r = { ...rule, decls: rule.decls.filter((d) => !MOTION_TOKEN.test(d.prop)) };
  if (!r.decls.length) continue;
  if (!ctxEq(open, r.ctx)) {
    css += "}".repeat(open.length) + (open.length ? "\n" : "");
    for (const a of r.ctx) css += `@${a.name} ${a.params}{`;
    if (r.ctx.length) css += "\n";
    open = r.ctx;
  }
  css += `${r.selectors.join(",")}{${r.decls.map(declText).join(";")}}\n`;
}
css += "}".repeat(open.length);
for (const name of usedKeyframes) css += `\n@keyframes ${kfName(name)}{${keyframes.get(name)}}`;

// nothing may match outside the scope root: every selector must contain `.axl`
for (const r of outRules)
  for (const s of r.selectors)
    if (!s.includes(`.${SCOPE}`)) warn(`unscoped selector in the output: ${s}`);

// Custom properties the site's own theme sets on any .dark / .light element (unlayered): inside a
// frame they must keep the canvas values of the root, unless the canvas's theme blocks set them.
const siteThemeProps = new Set();
for (const f of [
  "packages/academorix/brand/tokens.css",
  "packages/figentra/theming/css/theme.css",
  "packages/academorix/brand/illustrations.css",
  "packages/academorix/brand/ai.css",
]) {
  const p = join(REPO, f);
  if (!existsSync(p)) continue;
  postcss.parse(readFileSync(p, "utf8")).walkRules((r) => {
    if (/\.(dark|light)\b|data-theme/.test(r.selector))
      r.walkDecls((d) => d.prop.startsWith("--") && siteThemeProps.add(d.prop));
  });
}
const rootProps = new Set(
  outRules
    .filter((r) => !r.ctx.length && r.selectors.some((x) => x === `.${SCOPE}`))
    .flatMap((r) => r.decls.filter((d) => d.prop.startsWith("--")).map((d) => d.prop)),
);
const keepRoot = [...siteThemeProps].filter((p) => rootProps.has(p));
// The board has no Tailwind preflight, no HeroUI component classes and no site rules: inside the
// scope every element starts again from the browser's own defaults (svg kept out: its geometry
// and paint come from presentation attributes, which a revert would drop), the root from initial
// values (nothing inherited from the page). Zero specificity: every canvas rule wins over it.
const reset = `:where(.${SCOPE}){all:initial}
:where(.${SCOPE} :not(svg,svg *)),:where(.${SCOPE} :not(svg,svg *))::before,:where(.${SCOPE} :not(svg,svg *))::after,:where(.${SCOPE} *)::placeholder,:where(.${SCOPE} *)::marker{all:revert}
:where(.${SCOPE} svg){vertical-align:baseline}
:where(.${SCOPE} svg,.${SCOPE} svg *){border:revert;outline:revert}
${HEADING_UA}
${keepRoot.length ? `.${SCOPE} .dark,.${SCOPE} .light{${keepRoot.map((p) => `${p}:inherit`).join(";")}}\n` : ""}`;
const header = `/* GENERATED by apps/web/scripts/land-live.mjs: do not edit by hand.
   Regenerate (from the repository root, after any land-shot grab):
     LAND_BLOBS=<canvas>/blobs mise exec -- node apps/web/scripts/land-live.mjs build${BOX ? " --box" : ""}
   The design canvas's console rules used by the live product frames (components/land/kit/live-shot),
   scoped under .${SCOPE} (the board's .ax). Not in a cascade layer on purpose: see the script's header. */
/* Tailwind must not read the generated markup as utility class names (\`grid\`, \`border\` …). */
@source not "../../lib/marketing/live-shots";
`;
// a mix of lab tokens in oklch loses its hue (a pink tint): oklab gives the same colour (hue-safe-mix.mjs)
writeFileSync(OUT_CSS, hueSafeMixes(`${header}${reset}${css}\n`));

/* ── the modules ────────────────────────────────────────────────────────────────────────── */
// The full build replaces every module but the box shots'; the box build replaces its own only.
const listGenerated = (dir = OUT_GENERATED, base = "") =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
        d.isDirectory()
          ? listGenerated(join(dir, d.name), `${base}${d.name}/`)
          : d.name.endsWith(".ts")
            ? [`${base}${d.name.slice(0, -3)}`]
            : [],
      )
    : [];
for (const t of listGenerated())
  if (BOX ? entries.has(t) : !boxTargets.has(t)) rmSync(join(OUT_GENERATED, `${t}.ts`));
mkdirSync(OUT_MODULES, { recursive: true });
const sizes = [];
for (const s of shotsOut) {
  const html = rewriteBlobs(s.html);
  sizes.push(Buffer.byteLength(html));
  const file = join(OUT_MODULES, "generated", `${s.target}.ts`);
  mkdirSync(dirname(file), { recursive: true });
  const data = {
    viewW: s.viewW,
    viewH: s.viewH,
    ...(s.theme ? { theme: s.theme } : {}),
    dir: s.dir,
    lang: s.lang,
    ...(s.rootClass ? { rootClass: s.rootClass } : {}),
    ...(Object.keys(s.rootStyle).length ? { rootStyle: s.rootStyle } : {}),
    html,
  };
  writeFileSync(
    file,
    `// GENERATED by apps/web/scripts/land-live.mjs from ${s.board} ${s.selector ? `${s.selector} #${s.nth}` : `frame #${s.index}`}: do not edit.
import type { LiveShotData } from "../../index";

const shot: LiveShotData = ${JSON.stringify(data, null, 2)};

export default shot;
`,
  );
}
const targets = listGenerated().sort();
const builtTargets = shotsOut.map((s) => s.target).sort();
writeFileSync(
  join(OUT_MODULES, "index.ts"),
  `// GENERATED by apps/web/scripts/land-live.mjs: do not edit. Regenerate with
//   mise exec -- node apps/web/scripts/land-live.mjs build
// The live product screens (canvas markup) by "<area>/<name>", loaded only when a page uses one.

/** One live screen: repo-owned markup generated from the design canvas, and its size in CSS px. */
export interface LiveShotData {
  /** The frame's width and height as the board draws it. */
  viewW: number;
  viewH: number;
  /** Captured on a dark band ("dark") or a light island in one ("light"); none: follows the site. */
  theme?: "light" | "dark";
  /** Direction and language of the screen (the console is English, left to right). */
  dir: "ltr" | "rtl";
  lang: string;
  /** Scope classes of the board's own rules (keep them on the root). */
  rootClass?: string;
  /** Custom properties the board set on its root. */
  rootStyle?: Record<string, string>;
  /** The markup inside the scope root (no scripts, no handlers, ids prefixed). */
  html: string;
}

export const LIVE_SHOTS: Readonly<Record<string, () => Promise<{ default: LiveShotData }>>> = {
${targets.map((t) => `  ${JSON.stringify(t)}: () => import(${JSON.stringify(`./generated/${t}`)}),`).join("\n")}
};
`,
);

// The generated modules and the stylesheet follow the repository's formatting (a later `pnpm format` changes nothing).
{
  const bin = join(REPO, "node_modules", ".bin", "oxfmt");
  const fmtConfig =
    [".oxfmtrc.jsonc", ".oxfmtrc.json"].map((f) => join(REPO, f)).find(existsSync) ??
    join(REPO, ".oxfmtrc.jsonc");
  const run = existsSync(bin)
    ? spawnSync(
        bin,
        ["-c", fmtConfig, ...[OUT_MODULES, OUT_CSS].map((p) => p.replace(`${REPO}/`, ""))],
        {
          cwd: REPO,
          encoding: "utf8",
        },
      )
    : null;
  if (!run || run.status !== 0)
    warn(`the generated modules were not formatted (${run?.stderr?.trim() || "no oxfmt"})`);
}

/* ── report ─────────────────────────────────────────────────────────────────────────────── */
const raw = Buffer.byteLength(readFileSync(OUT_CSS));
const gz = gzipSync(readFileSync(OUT_CSS)).length;
sizes.sort((a, b) => a - b);
console.log(
  [
    `live shots: ${shotsOut.length} of ${entries.size} manifest targets (${builtTargets.join(", ")})`,
    `stylesheet: ${OUT_CSS.replace(REPO + "/", "")} ${(raw / 1024).toFixed(1)} KB raw, ${(gz / 1024).toFixed(1)} KB gzip, ${outRules.length} rules, ${usedKeyframes.size} keyframes, ${scopeIds.size} board scopes`,
    sizes.length
      ? `markup per shot: median ${(sizes[sizes.length >> 1] / 1024).toFixed(1)} KB, largest ${(sizes.at(-1) / 1024).toFixed(1)} KB`
      : "",
    `pictures: ${blobsUsed.size} (${keepBlobFiles.size} copied to public/shots/_blob)`,
    unknownFonts.size
      ? `fonts the site does not serve: ${[...unknownFonts].join(", ")}`
      : "fonts: all served by the site",
    problems.length ? `${problems.length} warning(s) above` : "no warnings",
  ]
    .filter(Boolean)
    .join("\n"),
);
