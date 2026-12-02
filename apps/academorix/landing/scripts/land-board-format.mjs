/**
 * The page and the formatting of a rebuilt design-canvas board (`land-board-rebuild.mjs`).
 *
 * The generator assembles the page with {@link boardPage} and writes only what {@link formatBoard}
 * returns: the page as the repository's oxfmt, with its own configuration, makes of it (ACA-2504),
 * so a later `pnpm format` changes nothing. `.oxfmtrc.jsonc` ignores `**\/*.dc.html` (CTO rulings
 * of 30 Nov and 2 Dec 2026, ACA-3144: boards are design files and keep the canvas tool's own
 * format), so oxfmt hands a board back as assembled; the test (`land-board-format.test.mjs`)
 * reads the ignore list and holds whichever the configuration says. Neither needs a browser.
 */
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root (this file is `apps/academorix/landing/scripts/land-board-format.mjs`). */
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

/** The repository's formatter and its configuration (the ones `pnpm format:check` runs). */
const OXFMT = join(REPO, "node_modules", ".bin", "oxfmt");
const OXFMT_CONFIG = join(REPO, ".oxfmtrc.jsonc");

/**
 * The unformatted page of one rebuilt board.
 *
 * @param input.board - the board's name, e.g. `LandModuleShopP3`
 * @param input.sections - the rebuilt shots in board order: root id, generated target, grabbed from
 * @param input.styleText - the rules the build kept for these shots, turned back into canvas rules
 * @param input.body - the `.ax` roots, one per shot
 * @returns the whole HTML document, before formatting
 */
export function boardPage({ board, sections, styleText, body }) {
  const list = sections.map((s) => `     #${s.id}  ${s.target}  (was ${s.from})`).join("\n");
  return `<!doctype html>
<!--
  REBUILT by apps/academorix/landing/scripts/land-board-rebuild.mjs from the live shots generated from ${board}
  (the board itself is not on this machine). Each shot is one .ax root, in the order it was first
  grabbed; grab a frame of it with a selector under its id, e.g.
    land-shot.mjs grab ${board} --box --selector "#${sections[0].id} ${sections[0].from.replace(/ #\d+$/, "")}" <area>/<name>
  (frame-index grabs work too: land-shot.mjs list ${board}). brand.css and land.css come from the
  site canvas (LAND_CANVAS); the style element below holds the rules the build kept for these shots.
  Do not edit by hand: rebuild with land-shot.mjs rebuild ${board} --force (before any re-grab only).
  Shots:
${list}
-->
<html lang="en">
<head>
<meta charset="utf-8">
<title>${board} (rebuilt from the generated shots)</title>
<link rel="stylesheet" href="./brand.css">
<link rel="stylesheet" href="./land.css">
<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:ital,wght@1,800;1,900&family=Geist:wght@500;600&family=Changa:wght@700;800&family=Tajawal:wght@400;500;700&display=swap" rel="stylesheet">
<style>
body{margin:0}
${styleText}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

/**
 * A board's text as the repository's oxfmt writes it (over stdin, so nothing touches the disk).
 *
 * @param file - where the board goes (absolute, or relative to the repository root): it picks the
 * parser and the ignore list, exactly as `oxfmt --check` on that path would
 * @param html - the page from {@link boardPage}
 * @returns the formatted text
 * @throws when oxfmt is missing or refuses the text: the generator then writes nothing
 */
export function formatBoard(file, html) {
  const path = relative(REPO, resolve(REPO, file));
  const run = spawnSync(OXFMT, ["-c", OXFMT_CONFIG, "--stdin-filepath", path], {
    cwd: REPO,
    input: html,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) throw new Error(`oxfmt could not run on ${path}: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`oxfmt refused ${path}: ${run.stderr || run.stdout}`);
  return run.stdout;
}
