#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line tool, it reports to the terminal */
/*
 * Turns the Arabic reviewer's marks into fix rows (ACA-698). Every mark becomes one fix row.
 *
 *   node docs/history/review-packs/arabic-screens/fix-rows.mjs <returned-sheet.csv> [<more.csv> ...] [--out <dir>]
 *
 * The reviewer fills three columns of sheet-ar.csv and nothing else:
 *   "Mark (OK / Wording / RTL / Cut-off)"  OK, or one or more of Wording, RTL, Cut-off (blank = not read)
 *   "Suggested text"                        the full corrected Arabic, for every Wording mark
 *   "Reviewer note"                         what is wrong on screen, for an RTL or Cut-off mark
 *
 * Writes into --out (default: the folder of the first sheet), nothing else in the repo:
 *   fix-rows.csv            one row per mark: id, mark, surface, screen, key, file, English, Arabic now,
 *                           suggested text, max length, reviewer note, what to do, checks
 *   fix-rows.md             the same, grouped by mark and screen, one line per fix row (ready to become
 *                           an issue or a checklist; this tool never writes to Linear)
 *   wording-for-apply.csv   the Wording rows with a usable text whose string lives in the catalog or the
 *                           website dictionary, in the shape docs/history/reviews/language-review/apply.mjs reads:
 *                             node docs/history/reviews/language-review/apply.mjs ar <out>/wording-for-apply.csv          # dry run
 *                             node docs/history/reviews/language-review/apply.mjs ar <out>/wording-for-apply.csv --write
 *
 * Checks (same rules as the ACA-120 pack, risk.mjs `flagsFor`):
 *   refused  a Wording mark with no Suggested text; placeholders that differ from the English;
 *            Academorix written in Arabic script; a mark that is not OK / Wording / RTL / Cut-off
 *   warned   over the row's max length, a word that fixes a person's gender, Latin punctuation,
 *            digits that are not 0-9, a glossary word to avoid
 * A refused row is still a fix row (marked "refused: …"); it is left out of wording-for-apply.csv.
 * Exit code: 0 when nothing was refused, 1 otherwise. Same input gives the same output.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { ROOT, parseCsv, readJson, toCsv } from "../../reviews/language-review/lib.mjs";
import { flagsFor } from "../../reviews/language-review/risk.mjs";

const argv = process.argv.slice(2);
const outAt = argv.indexOf("--out");
const sheets = argv.filter((a, i) => !a.startsWith("--") && i !== outAt + 1);
if (!sheets.length) {
  console.error("Usage: node fix-rows.mjs <returned-sheet.csv> [<more.csv> ...] [--out <dir>]");
  process.exit(2);
}
const outDir = outAt >= 0 ? resolve(argv[outAt + 1]) : dirname(resolve(sheets[0]));

const LR = join(ROOT, "docs", "history", "reviews", "language-review");
const terms = readJson(join(LR, "terms.json")).terms.map((t) => ({
  ...t,
  wordRe: new RegExp(
    `\\b(${t.forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
    "i",
  ),
}));
const allowIdentical = new Set(
  readJson(join(ROOT, "packages", "figentra", "i18n", "check.config.json")).allowIdentical ?? [],
);

const COL = {
  key: "Key",
  surface: "Surface",
  screen: "Screen or route",
  file: "File",
  english: "English",
  arabic: "Arabic",
  limit: "Max length",
  mark: "Mark (OK / Wording / RTL / Cut-off)",
  text: "Suggested text",
  note: "Reviewer note",
};
const MARKS = { ok: "OK", wording: "Wording", rtl: "RTL", "cut-off": "Cut-off", cutoff: "Cut-off" };
const REFUSE = new Set(["placeholders", "brand-in-arabic-script"]);
const WARN = new Set([
  "over-limit",
  "gender-agreement",
  "latin-punctuation",
  "latin-comma",
  "non-western-digits",
  "avoid",
]);
const DO = {
  Wording:
    "Replace the Arabic with the suggested text (apply.mjs for catalog and website rows; by hand in the file otherwise).",
  RTL: "Fix the right-to-left layout of this string on the screen: logical start / end classes, mirrored icons, number and Latin runs isolated.",
  "Cut-off":
    "Stop the cut: let the text wrap or give it room on the screen; shorten the Arabic only with the reviewer's agreement.",
};

const rows = [];
const problems = [];
for (const file of sheets) {
  const table = parseCsv(readFileSync(file, "utf8"));
  const head = table[0] ?? [];
  const idx = Object.fromEntries(Object.entries(COL).map(([k, h]) => [k, head.indexOf(h)]));
  const missing = Object.entries(idx).filter(([, i]) => i < 0);
  if (missing.length) {
    console.error(
      `${file}: missing column(s) ${missing.map(([k]) => `"${COL[k]}"`).join(", ")}. Use the sheet make.mjs wrote.`,
    );
    process.exit(2);
  }
  table.slice(1).forEach((r, n) => {
    const get = (k) => (r[idx[k]] ?? "").trim();
    rows.push({
      sheet: file,
      line: n + 2,
      ...Object.fromEntries(Object.keys(COL).map((k) => [k, get(k)])),
      text: (r[idx.text] ?? "").replace(/^\s+|\s+$/g, ""),
    });
  });
}

const fixes = [];
let ok = 0;
let unread = 0;
for (const r of rows) {
  if (!r.mark) {
    unread++;
    continue;
  }
  const parts = r.mark
    .split(/[\s,;/+&]+/)
    .map((p) => p.toLowerCase())
    .filter(Boolean);
  const marks = [];
  for (const p of parts) {
    const m = MARKS[p] ?? (p === "cut" ? "Cut-off" : null);
    if (!m)
      problems.push(
        `${r.sheet}:${r.line} ${r.key}: "${r.mark}" is not OK, Wording, RTL or Cut-off`,
      );
    else if (!marks.includes(m)) marks.push(m);
  }
  if (marks.length === 1 && marks[0] === "OK") {
    ok++;
    continue;
  }
  const limit = Number(r.limit) || null;
  for (const mark of marks.filter((m) => m !== "OK")) {
    const checks = [];
    let refused = false;
    if (mark === "Wording") {
      if (!r.text) {
        refused = true;
        checks.push("refused: no suggested text");
      } else {
        const flags = flagsFor({
          lang: "ar",
          key: r.key.includes(":") ? null : r.key,
          en: r.english,
          tr: r.text,
          allowIdentical,
          terms,
          ruMajority: null,
          limit,
        });
        for (const f of flags) {
          const name = f.split(":")[0];
          if (REFUSE.has(name)) {
            refused = true;
            checks.push(`refused: ${f}`);
          } else if (WARN.has(name)) checks.push(`warn: ${f}`);
        }
      }
    }
    if ((mark === "RTL" || mark === "Cut-off") && !r.note && !r.text)
      checks.push("warn: no note; open the screen to see the problem");
    const id = `AR-${createHash("sha1").update(`${r.key}\u0000${mark}`).digest("hex").slice(0, 8)}`;
    fixes.push({ id, mark, ...r, limit: limit ?? "", refused, checks: checks.join("; ") });
    if (refused) problems.push(`${r.sheet}:${r.line} ${r.key} (${mark}): ${checks.join("; ")}`);
  }
}

const order = { Wording: 0, RTL: 1, "Cut-off": 2 };
fixes.sort(
  (a, b) =>
    order[a.mark] - order[b.mark] ||
    a.screen.localeCompare(b.screen) ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
);

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "fix-rows.csv"),
  toCsv(
    [
      "Fix id",
      "Mark",
      "Surface",
      "Screen or route",
      "Key",
      "File",
      "English",
      "Arabic now",
      "Suggested text",
      "Max length",
      "Reviewer note",
      "What to do",
      "Checks",
    ],
    fixes.map((f) => [
      f.id,
      f.mark,
      f.surface,
      f.screen,
      f.key,
      f.file,
      f.english,
      f.arabic,
      f.text,
      f.limit,
      f.note,
      DO[f.mark],
      f.checks,
    ]),
  ),
);

const cell = (s) =>
  String(s ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\s*\n\s*/g, " ");
const md = [
  "# Arabic review: fix rows",
  "",
  `Made by \`fix-rows.mjs\` from ${sheets.length} returned sheet(s). Rows read: ${rows.length - unread} of ${rows.length} (OK: ${ok}). Fix rows: ${fixes.length}.`,
  "",
];
for (const mark of ["Wording", "RTL", "Cut-off"]) {
  const list = fixes.filter((f) => f.mark === mark);
  md.push(`## ${mark} (${list.length})`, "", DO[mark], "");
  if (!list.length) {
    md.push("None.", "");
    continue;
  }
  md.push(
    "| Fix id | Screen or route | Key | File | Arabic now | Suggested text | Note | Checks |",
  );
  md.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const f of list)
    md.push(
      `| ${f.id} | ${cell(f.screen)} | \`${cell(f.key)}\` | ${cell(f.file)} | ${cell(f.arabic)} | ${cell(f.text)} | ${cell(f.note)} | ${cell(f.checks)} |`,
    );
  md.push("");
}
writeFileSync(join(outDir, "fix-rows.md"), md.join("\n"));

// Wording that apply.mjs can write: catalog keys and website-dictionary (`land:`) rows.
const applicable = fixes.filter(
  (f) => f.mark === "Wording" && !f.refused && (!f.key.includes(":") || f.key.startsWith("land:")),
);
writeFileSync(
  join(outDir, "wording-for-apply.csv"),
  toCsv(
    [
      "Key",
      "Tier",
      "Risk",
      "English",
      "Current translation",
      "Where it appears",
      "Character limit",
      "Verdict (OK / Fix)",
      "Suggested text",
      "Reviewer note",
    ],
    applicable.map((f) => [
      f.key,
      "",
      "",
      f.english,
      f.arabic,
      f.screen,
      f.limit,
      "Fix",
      f.text,
      f.note,
    ]),
  ),
);

const manual = fixes.filter((f) => f.mark === "Wording" && !f.refused && !applicable.includes(f));
console.log(
  [
    `Rows: ${rows.length}. Read: ${rows.length - unread}. OK: ${ok}. Not read yet: ${unread}.`,
    `Fix rows: ${fixes.length} (Wording ${fixes.filter((f) => f.mark === "Wording").length}, RTL ${fixes.filter((f) => f.mark === "RTL").length}, Cut-off ${fixes.filter((f) => f.mark === "Cut-off").length}).`,
    `Wording for apply.mjs: ${applicable.length}. Wording to change by hand in its file (desktop menus, academy website, website pages): ${manual.length}.`,
    `Written: ${join(outDir, "fix-rows.csv")}, fix-rows.md, wording-for-apply.csv.`,
    ...(problems.length ? ["", "REFUSED or unreadable:", ...problems.map((p) => `  ${p}`)] : []),
  ].join("\n"),
);
if (!existsSync(join(outDir, "fix-rows.csv"))) process.exit(2);
process.exit(problems.length ? 1 : 0);
