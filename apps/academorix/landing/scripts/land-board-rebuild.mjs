#!/usr/bin/env node
/**
 * Rebuilds a design-canvas board that is missing on this machine from the live shots generated
 * from it, so its frames can be re-framed with the usual recipe (land-shot.mjs grab --box,
 * land-live.mjs build --box). Run through `land-shot.mjs rebuild …` or directly:
 *
 *   node apps/academorix/landing/scripts/land-board-rebuild.mjs <Board> [<Board> …] [--force]
 *   node apps/academorix/landing/scripts/land-board-rebuild.mjs --missing [--areas modules,tours-run,…] [--force]
 *       --missing: every board named by a generated module (of those areas) that no canvas folder
 *       on this machine holds (LAND_CANVASES, ":"-joined, default LAND_CANVAS + the box's site and
 *       landing canvases)
 *
 * Writes `scripts/land-shots-src/boards/<Board>.dc.html`, passed through the repository's oxfmt
 * with its configuration (`land-board-format.mjs`; a board oxfmt refuses is not written; boards
 * are on the ignore list, so they keep the canvas tool's format). An existing file is kept unless
 * --force: once frames are re-grabbed from it, their modules are cropped and a rebuild from them
 * would lose the rest of the panel.
 *
 * Every generated module (lib/marketing/live-shots/generated/**) names its board and frame in
 * line 1 and holds the whole element the frame looked at, with its ancestors kept as
 * `display: contents` boxes. The rebuild turns each into one `.ax` root of its own
 * (`#shot-<area>-<name>`, in the order the shots were first grabbed), undoing the build:
 * - the ancestors become real elements again (the added `display:contents!important` dropped,
 *   their classes, data attributes, custom properties and inherited inline values kept);
 * - demoted headings (`div[data-axl-h]`) are headings again, ids lose the shot's `lv-…-` prefix;
 * - parts the build hid (corners, device hardware, the manifest's `hide`) are shown again; parts
 *   a grab dropped (`drop`) are gone for good (none for the boards rebuilt on 25 Nov);
 * - pictures point at the canvas form again: `/_blob/<id>` (files in public/shots/_blob, which
 *   both scripts read; photo library pictures through photo-map.json), and the inline pictures
 *   the build moved to files (`d-<hash>`) are inline again;
 * - the frame keeps the size the board drew it at (its inline width / height): the screen inside
 *   is the board's own markup, so a `--selector` grab can still take any whole part of it;
 * - the board's theme (`dark` / `light` on the root), direction and root custom properties.
 * Its stylesheet: the canvas's brand.css and land.css (links, served from the site canvas: see
 * land-shot.mjs / land-live.mjs) and, in the board's own `<style>`, the rules the build kept for
 * those shots (live-shots.css / live-shots-box.css) turned back into canvas rules (`.axl` -> `.ax`,
 * the dark-root form -> `.ax.dark`, heading stand-ins -> h1 … h6, `axl-` keyframes renamed back),
 * each still scoped to the shots it served (`.ax:where(.rb<hash>-<n>)`, the scope classes on each
 * root), and only the ones that match the rebuilt markup. Those rules come last, so the board
 * looks as it did when it was grabbed; rules the newer site canvas adds can still change details.
 *
 * Run from the repository root. Needs the Playwright browsers the e2e tests use.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { boardPage, formatBoard } from "./land-board-format.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(WEB, "../../..");
const SRC_DIR = join(WEB, "scripts", "land-shots-src");
export const BOARDS_DIR = join(SRC_DIR, "boards");
const GENERATED = join(WEB, "src", "constants", "marketing", "live-shots", "generated");
const CSS_MAIN = join(WEB, "src", "styles", "land", "live-shots.css");
const CSS_BOX = join(WEB, "src", "styles", "land", "live-shots-box.css");
const BLOBS = join(WEB, "public", "shots", "_blob");
const BOX_CANVASES = [
  "/work/reference/design/academorix-canvases/academorix-site-canvas/project",
  "/work/reference/design/academorix-canvases/landing-canvas/project",
];

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const WITH_VALUE = new Set(["--areas"]);
const positional = args.filter((a, i) => !a.startsWith("--") && !WITH_VALUE.has(args[i - 1]));
const force = args.includes("--force");

/* ── the generated modules ──────────────────────────────────────────────────────────────── */
const listModules = (dir = GENERATED, base = "") =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
        d.isDirectory()
          ? listModules(join(dir, d.name), `${base}${d.name}/`)
          : d.name.endsWith(".ts")
            ? [{ target: `${base}${d.name.slice(0, -3)}`, file: join(dir, d.name) }]
            : [],
      )
    : [];
const HEAD =
  /^\/\/ GENERATED by apps\/landing\/scripts\/land-live\.mjs from (\S+) (.*) #(\d+): do not edit\./;
function readModule({ target, file }) {
  const text = readFileSync(file, "utf8");
  const head = HEAD.exec(text.slice(0, text.indexOf("\n")));
  if (!head) return null;
  const start = text.indexOf("const shot: LiveShotData = ");
  const end = text.lastIndexOf("export default shot;");
  if (start < 0 || end < 0) return null;
  const body = text
    .slice(start + "const shot: LiveShotData = ".length, end)
    .trim()
    .replace(/;$/, "");
  // our own generated file: an object literal of strings and numbers
  const data = Function(`"use strict"; return (${body});`)();
  return {
    target,
    board: head[1],
    selector: head[2] === "frame" ? "" : head[2],
    nth: head[3],
    data,
  };
}
const readManifest = (file) => {
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  const last = new Map();
  const first = new Map();
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const e = JSON.parse(line);
      last.set(e.target, e);
      if (!first.has(e.target)) first.set(e.target, i);
    } catch {
      // land-live reports unreadable lines
    }
  });
  return { last, first, count: lines.length };
};
const main = readManifest(join(SRC_DIR, "manifest.jsonl"));
const box = readManifest(join(SRC_DIR, "manifest-box.jsonl"));
/** Where a target was first grabbed: the order of the rebuilt sections (the board's order, near enough). */
const grabOrder = (t) =>
  main.first.has(t) ? main.first.get(t) : box.first.has(t) ? main.count + box.first.get(t) : 1e9;

const modules = listModules().map(readModule).filter(Boolean);

let boards = positional.map((b) => b.replace(/\.dc\.html$/, ""));
if (args.includes("--missing")) {
  const areas = opt("--areas", "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);
  const canvases = (
    process.env.LAND_CANVASES?.split(":") ?? [process.env.LAND_CANVAS, ...BOX_CANVASES]
  ).filter((c) => c && existsSync(c));
  const named = new Set(
    modules
      .filter((m) => !areas.length || areas.includes(m.target.split("/")[0]))
      .map((m) => m.board),
  );
  boards.push(
    ...[...named].filter((b) => !canvases.some((c) => existsSync(join(c, `${b}.dc.html`)))).sort(),
  );
}
boards = [...new Set(boards)];
if (!boards.length) {
  console.error(
    "usage: land-shot.mjs rebuild <Board> [<Board> …] [--force] | rebuild --missing [--areas a,b] [--force]",
  );
  process.exit(2);
}

/* ── pictures back to the canvas form ───────────────────────────────────────────────────── */
const photoBlob = new Map();
try {
  for (const [img, addr] of Object.entries(
    JSON.parse(readFileSync(join(SRC_DIR, "photo-map.json"), "utf8")),
  ))
    photoBlob.set(img, String(addr));
} catch {
  // no photo map
}
const MIME = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};
const warnings = [];
const unBlob = (text, where) =>
  text
    .replace(/\/shots\/_blob\/(d-[a-f0-9]+)\.([a-z0-9]+)/g, (whole, name, ext) => {
      const f = join(BLOBS, `${name}.${ext}`);
      if (!existsSync(f)) {
        warnings.push(`${where}: ${whole} has no file; left as is`);
        return whole;
      }
      return `data:${MIME[ext] ?? "application/octet-stream"};base64,${readFileSync(f).toString("base64")}`;
    })
    .replace(/\/shots\/_blob\/([a-f0-9]{16,})\.[a-z0-9]+/g, "/_blob/$1")
    .replace(/\/photos\/(img-\d+)\.webp/g, (whole, img) => {
      if (photoBlob.has(img)) return photoBlob.get(img);
      warnings.push(`${where}: ${whole} is not in photo-map.json; served from public/photos`);
      return whole;
    });

/* ── the stylesheet back to canvas rules ────────────────────────────────────────────────── */
const webRequire = createRequire(join(WEB, "package.json"));
const postcss = webRequire("postcss");
const sheets = {
  main: existsSync(CSS_MAIN) ? postcss.parse(readFileSync(CSS_MAIN, "utf8")) : null,
  box: existsSync(CSS_BOX) ? postcss.parse(readFileSync(CSS_BOX, "utf8")) : null,
};
/**
 * The rules of one generated stylesheet that served the given scope classes (and the unscoped
 * ones), as canvas rules. `scopes` maps a build scope class (lvs3 / lvb7) to the board's own.
 */
function recoverRules(kind, scopes) {
  const sheet = sheets[kind];
  if (!sheet) return [];
  const isBox = kind === "box";
  const rootRe = isBox ? /\.axl\.axb(?![\w-])/g : /\.axl(?![\w-])/g;
  const scopeRe = new RegExp(
    `^${isBox ? "\\.axl\\.axb" : "\\.axl"}:where\\(((?:\\s*\\.lv[sb]\\d+\\s*,?)+)\\)`,
  );
  const kfPrefix = isBox ? "axb-" : "axl-";
  const root = sheet.clone();
  root.walkAtRules((a) => {
    if (a.name === "source") a.remove();
    else if (/keyframes$/i.test(a.name) && a.params.startsWith(kfPrefix))
      a.params = a.params.slice(kfPrefix.length);
  });
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
    const out = [];
    for (const raw of rule.selectors) {
      let sel = raw.trim();
      // the build's reset and theme guard: not canvas rules
      if (sel.startsWith(":where(") || /^\.axl(\.axb)? \.(dark|light)$/.test(sel)) continue;
      // a box stylesheet's rule outside .axb (none expected) or a main rule in a box sheet
      if (isBox && !sel.startsWith(".axl.axb")) continue;
      const m = scopeRe.exec(sel);
      if (m) {
        const own = m[1]
          .split(",")
          .map((c) => c.trim().slice(1))
          .filter((c) => scopes.has(c));
        if (!own.length) continue;
        sel = `.axl:where(${own.map((c) => `.${scopes.get(c)}`).join(", ")})${sel.slice(m[0].length)}`;
      }
      sel = sel
        .replace(/:where\(\.dark,\s*\.dark \*\):not\(\.light\)/g, ".dark")
        .replace(rootRe, ".ax")
        .replace(/\.axl(?![\w-])/g, ".ax")
        .replace(/div:where\(\[data-axl-h="(h[1-6])"\]\)/g, "$1");
      out.push(sel);
    }
    if (!out.length) {
      rule.remove();
      return;
    }
    rule.selectors = out;
    rule.walkDecls((d) => {
      d.value = unBlob(d.value, "stylesheet");
      if (/^(-webkit-)?animation(-name)?$/.test(d.prop))
        d.value = d.value.replace(new RegExp(`(^|[\\s,])${kfPrefix}`, "g"), "$1");
    });
  });
  return root;
}

/* ── the rebuild ────────────────────────────────────────────────────────────────────────── */
const require = createRequire(join(REPO, "apps/e2e/package.json"));
const { chromium } = require("@playwright/test");
const browser = await chromium.launch();
mkdirSync(BOARDS_DIR, { recursive: true });
const HIDE_ALWAYS = ".ld-corner,.fr-corner";
const HIDE_HARDWARE = ".fr-island,.fr-sbar,.fr-homeind,.fr-btns";
let failed = false;

for (const board of boards) {
  const out = join(BOARDS_DIR, `${board}.dc.html`);
  if (existsSync(out) && !force) {
    console.log(`${board}: ${out.replace(`${REPO}/`, "")} is there (kept; --force rebuilds it)`);
    continue;
  }
  const shots = modules
    .filter((m) => m.board === board)
    .sort((a, b) => grabOrder(a.target) - grabOrder(b.target) || a.target.localeCompare(b.target));
  // the shots of one selector keep their slots but go in board order (.lm-fr #0, #1, #2 …)
  for (const sel of new Set(shots.map((s) => s.selector))) {
    const slots = shots.flatMap((s, i) => (s.selector === sel ? [i] : []));
    const inOrder = slots.map((i) => shots[i]).sort((a, b) => Number(a.nth) - Number(b.nth));
    slots.forEach((slot, k) => {
      shots[slot] = inOrder[k];
    });
  }
  if (!shots.length) {
    console.error(`${board}: no generated module names this board`);
    failed = true;
    continue;
  }
  const tag = `rb${createHash("sha1").update(board).digest("hex").slice(0, 4)}`;
  const scopes = { main: new Map(), box: new Map() };
  const sections = shots.map((s) => {
    const kind = box.last.has(s.target) ? "box" : "main";
    const entry = (kind === "box" ? box : main).last.get(s.target) ?? {};
    const classes = (s.data.rootClass ?? "").split(/\s+/).filter(Boolean);
    const own = [];
    const rootClasses = [];
    for (const c of classes) {
      if (/^lv[sb]\d+$/.test(c)) {
        const map = scopes[kind];
        if (!map.has(c)) map.set(c, `${tag}-${kind === "box" ? "b" : ""}${map.size + 1}`);
        own.push(map.get(c));
      } else if (c !== "axb") rootClasses.push(c);
    }
    const prefix = `lv-${s.target.replace("/", "-")}-`;
    const phone = rootClasses.includes("ld-phone") || /Phone/.test(board);
    return {
      target: s.target,
      id: `shot-${s.target.replace(/\//g, "-")}`,
      from: s.selector ? `${s.selector} #${s.nth}` : `frame #${s.nth}`,
      kind,
      html: unBlob(s.data.html.split(prefix).join(""), s.target),
      theme: s.data.theme ?? "",
      dir: s.data.dir,
      lang: s.data.lang,
      rootClasses: [...rootClasses, ...own],
      rootStyle: s.data.rootStyle ?? {},
      width: phone ? 390 : 1440,
      hide: [
        HIDE_ALWAYS,
        ...(entry.kind && entry.kind !== "stage" ? [HIDE_HARDWARE] : []),
        ...(entry.hide ? [entry.hide] : []),
      ].join(","),
      dropped: entry.drop ?? "",
    };
  });
  for (const s of sections)
    if (s.dropped)
      warnings.push(`${board} ${s.target}: the grab dropped ${s.dropped}; those parts are gone`);

  // the rules, still scoped to the shots they served
  const css = [];
  for (const kind of ["main", "box"])
    if (scopes[kind].size || sections.some((s) => s.kind === kind))
      css.push(recoverRules(kind, scopes[kind]));

  const page = await browser.newPage();
  await page.route(/.*/, (r) => r.abort());
  await page.setContent("<!doctype html><html><head></head><body></body></html>");
  // the markup: one .ax root per shot, the build undone (see the header)
  const body = await page.evaluate(
    ({ sections: items }) => {
      const CONTENTS = "display:contents!important";
      for (const s of items) {
        const root = document.createElement("div");
        root.className = ["ax", ...s.rootClasses, ...(s.theme ? [s.theme] : [])].join(" ");
        root.id = s.id;
        root.setAttribute("data-shot", s.target);
        root.setAttribute("data-shot-from", s.from);
        if (s.lang && s.lang !== "en") root.setAttribute("lang", s.lang);
        const tpl = document.createElement("template");
        tpl.innerHTML = s.html;
        let node = tpl.content.firstElementChild;
        while (node && (node.getAttribute("style") ?? "").startsWith(CONTENTS)) {
          const rest = node.getAttribute("style").slice(CONTENTS.length).replace(/^;/, "");
          if (rest) node.setAttribute("style", rest);
          else node.removeAttribute("style");
          node = node.firstElementChild;
        }
        const frame = node;
        if (!frame) continue;
        for (const h of tpl.content.querySelectorAll("[data-axl-h]")) {
          const el = document.createElement(h.getAttribute("data-axl-h"));
          for (const at of h.attributes)
            if (at.name !== "data-axl-h") el.setAttribute(at.name, at.value);
          el.append(...h.childNodes);
          h.replaceWith(el);
        }
        const all = (e) => [e, ...e.querySelectorAll("*")];
        let hidden = [];
        try {
          hidden = tpl.content.querySelectorAll(s.hide);
        } catch {
          // a manifest `hide` the browser cannot read: those parts stay hidden
        }
        for (const e of hidden)
          if (
            e.style.getPropertyValue("visibility") === "hidden" &&
            !e.style.getPropertyPriority("visibility")
          )
            e.style.removeProperty("visibility");
        for (const e of tpl.content.querySelectorAll("img[loading='lazy'][decoding='async']")) {
          e.removeAttribute("loading");
          e.removeAttribute("decoding");
        }
        if (
          s.dir === "rtl" &&
          !all(tpl.content.firstElementChild).some((e) => e.hasAttribute("dir"))
        )
          root.setAttribute("dir", "rtl");
        // the frame keeps its board size; an absolutely placed one needs the root to hold its height
        const height = parseFloat(frame.style.getPropertyValue("height")) || 0;
        const style = [
          ...Object.entries(s.rootStyle).map(([k, v]) => `${k}:${v}`),
          "position:relative",
          `width:${s.width}px`,
          `min-height:${Math.ceil(height)}px`,
          "margin:0 0 48px",
        ];
        root.setAttribute("style", style.join(";"));
        root.append(tpl.content);
        document.body.append(root);
      }
      return document.body.innerHTML;
    },
    { sections },
  );

  // keep only the rules that match the rebuilt markup (states and pseudo-elements set aside)
  const ruleList = [];
  for (const sheet of css)
    sheet.walkRules((r) => {
      if (r.parent?.type === "atrule" && /keyframes$/i.test(r.parent.name)) return;
      ruleList.push(r);
    });
  const keep = await page.evaluate(
    (selectorLists) => {
      const strip = (s) =>
        s
          .replace(
            /::?(before|after|placeholder|marker|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)(\([^)]*\))?/g,
            "",
          )
          .replace(
            /:(hover|focus-visible|focus-within|focus|active|visited|link|target)(?![\w-])/g,
            "",
          )
          .trim();
      return selectorLists.map((list) =>
        list.some((sel) => {
          try {
            return Boolean(document.querySelector(strip(sel) || "*"));
          } catch {
            return true;
          }
        }),
      );
    },
    ruleList.map((r) => r.selectors),
  );
  ruleList.forEach((r, i) => {
    if (!keep[i]) r.remove();
  });
  let styleText = "";
  for (const sheet of css) {
    const used = new Set();
    sheet.walkDecls(/^(-webkit-)?animation(-name)?$/, (d) => {
      for (const w of d.value.split(/[\s,]+/)) used.add(w);
    });
    sheet.walkAtRules((a) => {
      if (/keyframes$/i.test(a.name) && !used.has(a.params)) a.remove();
    });
    let changed = true;
    while (changed) {
      changed = false;
      sheet.walkAtRules((a) => {
        if (a.nodes && !a.nodes.length) {
          a.remove();
          changed = true;
        }
      });
    }
    sheet.raws.after = "\n";
    styleText += sheet.toString().trim() + "\n";
  }
  await page.close();

  const list = sections.map((s) => `     #${s.id}  ${s.target}  (was ${s.from})`).join("\n");
  // The board goes through oxfmt with the repository's configuration before it is written
  // (ACA-2504). `.oxfmtrc.jsonc` ignores `**/*.dc.html` (CTO rulings of 30 Nov and 2 Dec,
  // ACA-3144: boards are design files and keep the canvas tool's own format), so oxfmt hands
  // the page back as `boardPage` assembled it.
  let html;
  try {
    html = formatBoard(out, boardPage({ board, sections, styleText, body }));
  } catch (e) {
    console.error(`${board}: not written (${e.message})`);
    failed = true;
    continue;
  }
  writeFileSync(out, html);
  console.log(
    `${board}: ${sections.length} shot(s) -> ${out.replace(`${REPO}/`, "")} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB, ${keep.filter(Boolean).length} rules)\n${list}`,
  );
}
await browser.close();
for (const w of new Set(warnings)) console.error(`land-board-rebuild: ${w}`);
if (failed) process.exit(1);
