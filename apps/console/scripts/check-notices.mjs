#!/usr/bin/env node
/*
 * Notice rule (UX F2): a tip, a warning, an error line or an info strip on a screen is the one
 * `Notice` primitive (`@/components/platform`, kinds tip / info / success / warning / danger), never
 * a hand-made tinted box. This check fails on a `<p>` / `<div>` / `<section>` / `<ul>` / `<span>`
 * whose class list is a notice strip:
 *
 *   - a tinted surface (`bg-warning-soft`, `bg-danger/10`, `bg-accent-soft`, `bg-success-soft`, or
 *     `bg-surface-secondary`), and
 *   - a rounded corner or a bottom border, and
 *   - padding of a strip (`px-3 py-2`, `px-4 py-2`, `p-3`, `p-4` …), and
 *   - it is a paragraph, or carries `role="status" | "alert" | "note"`, or is a warning / danger tint.
 *
 * Cards, chips, avatars and pickers (a tint with no strip padding, or `rounded-full`) are not
 * flagged. A strip that cannot be a Notice (a live countdown, a tinted frame around a list) is
 * listed in `EXEMPT` with the reason; the list only ever shrinks.
 *
 *   node scripts/check-notices.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Files that may hold a hand-made strip, with the reason. */
export const EXEMPT = new Map([
  ["src/components/platform/notice.tsx", "the primitive itself"],
  [
    "src/components/impersonation-banner/impersonation-banner.tsx",
    "a live per-second countdown: inside a Notice live region it would be announced every second",
  ],
  [
    "src/components/dashboard/footbar/epts.tsx",
    "a progress state with a spinner (preparing a timeline), not a message",
  ],
]);

const OPEN =
  /<(p|div|section|ul|span|aside)\b((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*)>/g;
const TINT = /\bbg-(?:(?:warning|danger|success|accent)(?:-soft|\/\d+)|surface-secondary)\b/;
const STRIP_PAD =
  /(?:\bpx-[2-4]\b[^"`]*\bpy-(?:1\.5|2|3)\b|\bpy-(?:1\.5|2|3)\b[^"`]*\bpx-[2-4]\b|\bp-[34]\b)/;

/** Strips (`{ line, why }`) in one source file. */
export function findNoticeStrips(src) {
  const problems = [];
  for (const m of src.matchAll(OPEN)) {
    const [, tag, attrs] = m;
    const cls = [...attrs.matchAll(/class(?:Name)?=(?:"([^"]*)"|\{`([^`]*)`\})/g)]
      .map((c) => c[1] ?? c[2])
      .join(" ");
    // conditional class strings: look at every quoted literal inside the attribute
    const literals = [...attrs.matchAll(/"([^"]*)"/g)].map((c) => c[1]).join(" ");
    const all = `${cls} ${literals}`;
    if (!TINT.test(all) || !STRIP_PAD.test(all)) continue;
    const banner = /\bborder-b\b/.test(all) && /bg-(?:warning|danger|accent|success)/.test(all);
    if (
      !(banner || /\brounded(?:-(?:sm|md|lg|xl|2xl))?\b/.test(all)) ||
      /rounded-full|\bsize-\d/.test(all)
    )
      continue;
    if (/\b(?:grid|hover:|cursor-pointer|data-\[)/.test(all) && !/role=/.test(attrs)) continue;
    // a message bubble (the SMS preview) shows text as the recipient gets it: not a notice
    if (/\brounded-2xl\b/.test(all) && /\bwhitespace-pre-line\b/.test(all)) continue;
    const tinted = /bg-(?:warning|danger)/.test(all);
    const roled = /role=\{?"(?:status|alert|note)"/.test(attrs);
    if (tag !== "p" && !roled && !tinted) continue;
    if (/\bflex\b[^"]*\bitems-center\b[^"]*\bgap-3\b[^"]*\bborder\b/.test(all) && tag === "button")
      continue;
    problems.push({
      line: src.slice(0, m.index).split("\n").length,
      why: `hand-made ${tinted ? "warning/danger" : "info"} strip <${tag}>: use <Notice kind="…">`,
    });
  }
  return problems;
}

/**
 * The new frame keeps the content area free of banners (R1-10): they live in the strip host, the
 * Setup chip or the page info card (`notice-homes.ts`). Returns the banners `console-shell-v2.tsx`
 * still mounts above the content.
 */
export const FRAME_BANNERS = [
  "SandboxBanner",
  "PlanBanner",
  "VatBanner",
  "SetupBanner",
  "FactorBanner",
  "SampleBanner",
  "AcademyNotice",
  "AppBanner",
  "OpenInApp",
];
export function findFrameBanners(src) {
  return FRAME_BANNERS.filter((n) => new RegExp(`<${n}[\\s/>]`).test(src));
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".tsx") && !name.endsWith(".test.tsx")) out.push(p);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  let bad = 0;
  for (const file of walk(join(root, "src"))) {
    const rel = relative(root, file);
    if (EXEMPT.has(rel)) continue;
    for (const p of findNoticeStrips(readFileSync(file, "utf8"))) {
      console.error(`${rel}:${p.line}  ${p.why}`);
      bad++;
    }
  }
  const frame = "src/components/platform/shell/console-shell-v2.tsx";
  for (const n of findFrameBanners(readFileSync(join(root, frame), "utf8"))) {
    console.error(`${frame}  ${n} is mounted above the content: give it a home in notice-homes.ts`);
    bad++;
  }
  if (bad) {
    console.error(
      `\ncheck-notices: ${bad} hand-made notice strip(s). Use Notice from @/components/platform.`,
    );
    process.exit(1);
  }
  console.log("check-notices: ok");
}
