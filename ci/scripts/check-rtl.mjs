#!/usr/bin/env node
/*
 * RTL guard (docs/standards/console-conventions.md "RTL rules"). Every web surface ships in Arabic, so layout must be
 * written with logical directions: `ms-/me-/ps-/pe-`, `start-/end-`, `text-start/end`,
 * `rounded-s/e`, `border-s/e`, and `margin-inline-start` & co. in CSS and inline styles.
 *
 * This fails on a physical-direction Tailwind class (`ml-4`, `pr-2`, `left-0`, `right-3`,
 * `text-left`, `rounded-l-lg`, `border-r`, `float-left`, …) and on physical CSS / inline-style
 * properties (`margin-left`, `paddingRight`, `left:`, `text-align: right`, …).
 *
 * It also fails, in a hand-written stylesheet, the physical shorthand in disguise: a 4-value `padding`
 * whose right and left differ (`padding: 3px 10px 3px 8px`) stays put in Arabic, so the wide side lands
 * on the wrong edge. Write `padding-block` and `padding-inline: <start> <end>` instead. A symmetric
 * one (`8px 12px 8px 12px`) and the 1-, 2- and 3-value forms are direction-free. A generated file
 * (one that starts with the `GENERATED` banner) is rewritten by its generator, not by hand.
 *
 * Escape hatch — when the direction is genuinely physical (a pitch diagram, a chart's time
 * axis, a centring `left-1/2 -translate-x-1/2`), put a comment on the same line or the line
 * above:
 *
 *     // rtl-physical: pitch coordinates are physical — the goal does not move in Arabic
 *     {/* rtl-physical: centring only *\/}
 *     /* rtl-physical: … *\/            (CSS)
 *
 * A class under an explicit `rtl:` / `ltr:` variant is already direction-aware and passes.
 *
 * Also fails on (TASKLIST U.10, BL 3.6):
 *   - a physical side in a placement-like prop (`side="left"`, `placement="bottom right"`,
 *     `position="top-right"`, `align: "right"`) → use start / end, so a sidebar, popover, toast or
 *     table column lands on the reading side in Arabic;
 *   - a slide transform that is not a centring one (`translate-x-full`, `-translate-x-4`) without an
 *     `rtl:` counterpart;
 *   - a pointing icon (arrow / chevron / undo / redo / side-panel) that does not mirror, either
 *     rendered (`<ArrowRight />`) or handed over as a component reference (`icon: ArrowRight`).
 *
 *   node ../../ci/scripts/check-rtl.mjs <dir> [<dir> …]    (part of each member's `lint`)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const repo = resolve(new URL("../..", import.meta.url).pathname);
const dirs = process.argv.slice(2).map((d) => resolve(d));
if (!dirs.length) {
  console.error("usage: check-rtl.mjs <dir> [<dir> …]");
  process.exit(2);
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".open-next",
  ".turbo",
  ".wrangler",
  "build",
  "coverage",
  "public",
]);
const EXT = /\.(tsx|ts|jsx|mjs|js|css)$/;
const ALLOW = "rtl-physical:";

const size = String.raw`(?:\d+(?:\.\d+)?|px|auto|full|\d+\/\d+|\[[^\]\s]+\]|\([^)\s]+\))`;
const radius = String.raw`(?:none|xs|sm|md|lg|xl|2xl|3xl|4xl|full|\[[^\]\s]+\]|\([^)\s]+\))`;
const classRules = [
  [
    new RegExp(`^-?(?:ml|mr|pl|pr|scroll-ml|scroll-mr|scroll-pl|scroll-pr)-${size}$`),
    "ms-/me-/ps-/pe-",
  ],
  [new RegExp(`^-?(?:left|right)-${size}$`), "start-/end-"],
  [/^text-(?:left|right)$/, "text-start / text-end"],
  [new RegExp(`^rounded-(?:l|r|tl|tr|bl|br)(?:-${radius})?$`), "rounded-s/e/ss/se/es/ee"],
  [/^border-(?:l|r)(?:-[\w./[\]#%()-]+)?$/, "border-s / border-e"],
  [/^(?:float|clear)-(?:left|right)$/, "float-start / float-end"],
];

const cssRules = [
  [
    /(?:^|[\s;{])(?:margin|padding|border|scroll-margin|scroll-padding)-(?:left|right)(?:-[a-z]+)?\s*:/,
    "*-inline-start / *-inline-end",
  ],
  [/(?:^|[\s;{])(?:left|right)\s*:\s*[^;]+;/, "inset-inline-start / inset-inline-end"],
  [/text-align\s*:\s*(?:left|right)\b/, "text-align: start / end"],
  [/(?:^|[\s;{])float\s*:\s*(?:left|right)\b/, "float: inline-start / inline-end"],
];
/** The values of a CSS value list, keeping a function call (`var(--x)`, `calc(…)`) whole. */
const cssValues = (v) => v.match(/(?:[\w.-]*\((?:[^()]|\([^()]*\))*\)|[^\s]+)/g) ?? [];
const PADDING4 = /(?:^|[\s;{])padding\s*:\s*([^;{}]+?)\s*(?:!important\s*)?(?:;|$)/;
/** A 4-value `padding` whose right and left differ: physical, so it does not mirror. */
function asymmetricPadding(line) {
  const m = PADDING4.exec(line);
  if (!m) return null;
  const v = cssValues(m[1].trim());
  return v.length === 4 && v[1] !== v[3] ? `padding: ${m[1].trim()}` : null;
}
const isGenerated = (text) => /^\s*(\/\*|\/\/)\s*GENERATED\b/.test(text);

const styleRules = [
  [/\b(?:margin|padding)(?:Left|Right)\s*:/, "marginInlineStart / paddingInlineEnd …"],
  [/\bborder(?:Left|Right)\w*\s*:/, "borderInlineStart* / borderInlineEnd*"],
  [/\btextAlign\s*:\s*["'](?:left|right)["']/, 'textAlign: "start" / "end"'],
  // `left:` / `right:` only inside an inline `style={{ … }}` on one line — a bare `left:` key is
  // just as often a data field or a chart margin.
  [/style=\{\{[^}]*\b(?:left|right)\s*:/, "insetInlineStart / insetInlineEnd"],
];

// Placement-like props whose value names a physical side. `top`/`bottom`/`center` are fine.
const sideProp =
  /\b(?:side|placement|position|align|alignment|anchor)\s*(?:=\s*\{?|:\s*)["'`][a-z -]*\b(?:left|right)\b/;
// A slide that moves along the inline axis. Centring (`-translate-x-1/2`) is excluded.
const slideRe = /^-?translate-x-(?!1\/2$)[\w./[\]%()-]+$/;

const files = [];
const walk = (d) => {
  for (const name of readdirSync(d)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
    const p = join(d, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (EXT.test(name) && !/\.d\.ts$|\.test\.|\.spec\./.test(name)) files.push(p);
  }
};
for (const d of dirs) if (existsSync(d)) walk(d);

const problems = [];
for (const f of files) {
  if (f.endsWith("check-rtl.mjs")) continue;
  const text = readFileSync(f, "utf8");
  const lines = text.split("\n");
  const isCss = f.endsWith(".css");
  const handWritten = !isGenerated(text);
  lines.forEach((line, i) => {
    if (line.includes(ALLOW) || (i > 0 && lines[i - 1].includes(ALLOW))) return;
    const hits = [];
    for (const raw of line.split(/[\s"'`{}]+/)) {
      const tok = raw.replace(/[,;)]+$/, "");
      if (!tok || !/[a-z]/.test(tok)) continue;
      const parts = tok.split(":");
      const base = parts.pop().replace(/^!/, "").replace(/!$/, "");
      if (parts.some((v) => v === "rtl" || v === "ltr" || v.includes("dir="))) continue;
      for (const [re, fix] of classRules) if (re.test(base)) hits.push(`${tok} → ${fix}`);
      if (slideRe.test(base) && !/\brtl:[\w:-]*translate-x-/.test(line))
        hits.push(`${tok} → add the rtl: counterpart (rtl:translate-x-… reversed)`);
    }
    if (!isCss && sideProp.test(line)) {
      const m = sideProp.exec(line);
      hits.push(`${m[0].trim()} → start / end`);
    }
    for (const [re, fix] of isCss ? cssRules : styleRules) {
      const m = re.exec(line);
      if (m) hits.push(`${m[0].trim()} → ${fix}`);
    }
    const pad = isCss && handWritten ? asymmetricPadding(line) : null;
    if (pad) hits.push(`${pad} → padding-block + padding-inline: <start> <end>`);
    for (const h of hits) problems.push(`${relative(repo, f)}:${i + 1}  ${h}`);
  });
}

// Directional icons: an arrow or chevron that means next/back/forward/open must mirror in
// RTL (`rtl:-scale-x-100`, `rtl:rotate-180`, or chosen by direction). A rotated one (pointing
// up/down), one whose className is a same-file constant that carries an `rtl:` variant, and one
// under a `rtl-physical:` or `rtl-mirrored: <where>` comment (a parent flips it) pass.
const DIRECTIONAL =
  "ArrowLeft|ArrowRight|ChevronLeft|ChevronRight|ChevronsLeft|ChevronsRight|ArrowRightFromSquare|ArrowRightToSquare|ArrowLeftFromSquare|ArrowUpRightFromSquare|ArrowUturnCcwLeft|ArrowUturnCwRight|ArrowRotateLeft|ArrowRotateRight|ArrowLeftToLine|ArrowRightToLine|LayoutSideContentLeft|LayoutSideContentRight|CaretLeft|CaretRight";
const ICONS = new RegExp(`<(${DIRECTIONAL})\\b[^>]*?\\/?>`, "gs");
// `icon: ArrowRight` / `icon={ChevronRight}` — the component is passed on, so the mirroring has to
// happen where it is rendered; say where with `rtl-mirrored: <where>`.
const ICON_REF = new RegExp(
  `\\b(?:icon|startIcon|endIcon|leadingIcon|trailingIcon)\\s*(?:=\\{|:)\\s*(${DIRECTIONAL})\\b`,
);
for (const f of files) {
  if (!/\.(tsx|jsx)$/.test(f)) continue;
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(ICONS)) {
    const el = m[0];
    if (/\brtl:|rotate-90|rotate-270|-rotate-90/.test(el)) continue;
    const consts = [...el.matchAll(/className=\{(?:cn\()?\s*(\w+)/g)].map((c) => c[1]);
    if (consts.some((c) => new RegExp(`const ${c}\\s*=[^;]*\\brtl:`).test(text))) continue;
    const line = text.slice(0, m.index).split("\n").length;
    const lines = text.split("\n");
    const near = lines.slice(Math.max(0, line - 2), line + el.split("\n").length - 1).join("\n");
    if (near.includes(ALLOW) || near.includes("rtl-mirrored:")) continue;
    problems.push(`${relative(repo, f)}:${line}  <${m[1]}> does not mirror → add rtl:-scale-x-100`);
  }
}

for (const f of files) {
  if (!/\.(tsx|jsx|ts)$/.test(f)) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    const m = ICON_REF.exec(line);
    if (!m) return;
    if (line.includes(ALLOW) || line.includes("rtl-mirrored:")) return;
    if (i > 0 && (lines[i - 1].includes(ALLOW) || lines[i - 1].includes("rtl-mirrored:"))) return;
    problems.push(
      `${relative(repo, f)}:${i + 1}  icon ${m[1]} is passed by reference → mirror it where it renders (rtl:-scale-x-100) and mark this line "rtl-mirrored: <where>"`,
    );
  });
}

if (problems.length) {
  console.error(`check-rtl: ${problems.length} physical-direction style(s):\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(
    `\nUse the logical equivalent, or mark a genuinely physical one with a "${ALLOW} <reason>" comment on the same or previous line. See docs/standards/console-conventions.md → RTL rules.`,
  );
  process.exit(1);
}
console.log(`check-rtl: ok (${files.length} files)`);
