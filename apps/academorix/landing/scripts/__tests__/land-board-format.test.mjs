/**
 * The rebuilt design-canvas boards and oxfmt (ACA-2504; CTO rulings of 30 Nov and 2 Dec 2026,
 * ACA-3144: boards are design files, so `.oxfmtrc.jsonc` keeps its `**\/*.dc.html` ignore and the
 * boards keep the canvas tool's own format). The test reads the repository's ignore list and holds
 * whatever it says, so it never asks for a format the configuration switches off:
 *   1. the generator (`land-board-rebuild.mjs`) writes only what `formatBoard` returns;
 *   2. a board the generator writes is what `oxfmt` with the repository's configuration makes of
 *      it: the page as assembled while boards are ignored, a page that passes `oxfmt --check`
 *      otherwise;
 *   3. formatting changes only layout: the same page, with whitespace and equivalent CSS spellings
 *      (`.9` / `0.9`, a last `;`, `<img>` / `<img />`) set aside;
 *   4. every committed board passes `oxfmt --check`, or oxfmt confirms it is ignored (so
 *      `pnpm format` never rewrites one);
 *   5. the only ignore entry that covers a board is the ruled `**\/*.dc.html`.
 * The generator itself needs a browser; nothing here does.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";
import { test } from "node:test";
import { boardPage, formatBoard, REPO } from "../land-board-format.mjs";

const BOARDS = "apps/academorix/landing/scripts/land-shots-src/boards";
const OXFMT = join(REPO, "node_modules", ".bin", "oxfmt");
const CONFIG = join(REPO, ".oxfmtrc.jsonc");

/** The ignore patterns of `.oxfmtrc.jsonc` (comments and trailing commas set aside). */
const IGNORES = (() => {
  const text = readFileSync(CONFIG, "utf8").replace(/^\s*\/\/.*$/gm, "");
  return JSON.parse(text.replace(/,(\s*[}\]])/g, "$1")).ignorePatterns ?? [];
})();

/** The ignore entries that cover a path (repository-relative). */
const covering = (path) => IGNORES.filter((p) => matchesGlob(path, p));

/** The ignore entry the CTO ruled for the boards (30 Nov, kept on 2 Dec, ACA-3144). */
const BOARD_IGNORE = "**/*.dc.html";

/** Whether the configuration leaves the boards to the canvas tool (true while the ruling stands). */
const BOARDS_IGNORED = covering(`${BOARDS}/LandModuleShopP3.dc.html`).length > 0;

/** oxfmt's answer when every file it was given is on the ignore list. */
const ALL_IGNORED = /Expected at least one target file/;

/** `oxfmt --check` with the repository's configuration on the given files. */
const check = (files, cwd = REPO) =>
  spawnSync(OXFMT, ["-c", CONFIG, "--check", ...files], { cwd, encoding: "utf8" });

/** A page the way the generator assembles one: unformatted head, rules and markup. */
const SAMPLE = boardPage({
  board: "LandSampleP1",
  sections: [
    { id: "shot-tours-run-a", target: "tours-run/a", from: ".lm-fr #0" },
    { id: "shot-tours-run-b", target: "tours-run/b", from: ".mp-case-pic #1" },
  ],
  styleText: ".ax{--volt:oklch(0.92 0.209 130);opacity:.9}\n.ax.dark .card{color:#635BFF}\n",
  body: '<div class="ax" id="shot-tours-run-a" style="--fr-k:0.94;"><img src="/_blob/abc" alt=""><b>Noor</b> <span>21 athletes</span></div>\n<div class="ax" id="shot-tours-run-b"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2"></path></svg></div>',
});

/** The page with layout set aside: whitespace, `/>`, a last `;`, leading and trailing zeros, hex case. */
const content = (html) =>
  html
    .replace(/\s+/g, "")
    .replace(/\/>/g, ">")
    .replace(/;([}"])/g, "$1")
    .replace(/([^\w.-])\.(\d)/g, "$10.$2")
    .replace(/#([0-9a-f]{3,8})\b/gi, (_, h) => `#${h.toLowerCase()}`);

test("the generator writes only formatted boards", () => {
  const src = readFileSync(
    join(REPO, "apps/academorix/landing/scripts/land-board-rebuild.mjs"),
    "utf8",
  );
  assert.match(src, /import \{ boardPage, formatBoard \} from "\.\/land-board-format\.mjs";/);
  const writes = [...src.matchAll(/writeFileSync\(([^,)]+)/g)].map((m) => m[1].trim());
  assert.deepEqual(writes, ["out"], "the generator writes one file per board, and nothing else");
  assert.match(
    src,
    /html = formatBoard\(out, boardPage\(\{ board, sections, styleText, body \}\)\);[\s\S]*writeFileSync\(out, html\);/,
    "what is written is formatBoard's output",
  );
  assert.doesNotMatch(src, /<title>\$\{board\}/, "the board's page is assembled by boardPage only");
});

test("a board the generator writes is what oxfmt makes of it with the repository's configuration", () => {
  const formatted = formatBoard(`${BOARDS}/LandSampleP1.dc.html`, SAMPLE);
  if (BOARDS_IGNORED) {
    // Ignored: oxfmt hands the page back as boardPage assembled it (the canvas tool's format).
    assert.equal(formatted, SAMPLE, "an ignored board is written as assembled");
    return;
  }
  assert.notEqual(formatted, SAMPLE, "the sample starts unformatted, so the pass is real");
  const dir = mkdtempSync(join(tmpdir(), "land-board-format-"));
  try {
    const file = join(dir, "LandSampleP1.dc.html");
    writeFileSync(file, formatted);
    const run = check([file], dir);
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(formatBoard(`${BOARDS}/LandSampleP1.dc.html`, formatted), formatted, "stable");
});

test("formatting changes the layout only, never the board", () => {
  const formatted = formatBoard(`${BOARDS}/LandSampleP1.dc.html`, SAMPLE);
  assert.equal(content(formatted), content(SAMPLE));
  for (const kept of [
    "REBUILT by apps/academorix/landing/scripts/land-board-rebuild.mjs",
    "#shot-tours-run-a",
  ])
    assert.ok(formatted.includes(kept), `${kept} is kept`);
});

test("every committed board passes oxfmt --check, or oxfmt confirms it is ignored", () => {
  const boards = readdirSync(join(REPO, BOARDS))
    .filter((n) => n.endsWith(".dc.html"))
    .map((n) => `${BOARDS}/${n}`);
  assert.ok(boards.length >= 20, `only ${boards.length} boards found`);
  const run = check(boards);
  if (BOARDS_IGNORED) {
    // Every board is on the ignore list, so `pnpm format` leaves each one as the canvas tool wrote it.
    for (const board of boards) assert.notDeepEqual(covering(board), [], `${board} is not ignored`);
    assert.notEqual(run.status, 0, "oxfmt found a board to check");
    assert.match(run.stdout + run.stderr, ALL_IGNORED);
    return;
  }
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test(".oxfmtrc.jsonc covers the boards with the ruled entry only (ACA-3144)", () => {
  const board = `${BOARDS}/LandModuleShopP3.dc.html`;
  // The CTO's entry, and no broader one that would hide the boards for another reason.
  assert.deepEqual(covering(board), [BOARD_IGNORE], "the boards keep the canvas tool's format");
  assert.equal(BOARDS_IGNORED, true);
  // The ruling stands next to the entry in the configuration.
  const text = readFileSync(CONFIG, "utf8");
  const at = text.indexOf(`"${BOARD_IGNORE}"`);
  assert.match(text.slice(text.lastIndexOf("//", at), at), /CTO ruling/);
});
