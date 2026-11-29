#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * Builds the staff clock location notice review sheet (ACA-1370, W23).
 *
 *   node docs/history/reviews/staff-clock-notice/make.mjs [git-ref]
 *
 * Reads   ./strings.json                                     the proposed new strings (EN + AR), hand-kept
 *         packages/figentra/i18n/locales/{en,ar}.json        the Workforce clock settings already written,
 *                                                            read at [git-ref] (default: the Workforce branch
 *                                                            commit below) because they are not on development yet;
 *                                                            falls back to the working tree when the ref is missing
 *         docs/standards/arabic-glossary.md                  glossary hints
 * Writes  ./staff-clock-notice.csv   every column, for a spreadsheet
 *         ./sheet.md                 for counsel / the DPO (meaning) and the Arabic reader (words)
 *
 * It reads files only and never writes outside this folder. Re-run after editing strings.json or when
 * the Workforce branch lands. Marks made in an older CSV are NOT carried over: copy them out first.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");

// feat/workforce-w3-w4-w6-2026-11-19-v2 (W6 clock, settings and their catalogue strings).
const DEFAULT_REF = "88be772b7f";
const ref = process.argv[2] ?? DEFAULT_REF;

function catalogAt(locale) {
  const path = `packages/figentra/i18n/locales/${locale}.json`;
  try {
    const out = execFileSync("git", ["show", `${ref}:${path}`], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return { data: JSON.parse(out), from: `${ref}:${path}` };
  } catch {
    return { data: JSON.parse(read(path)), from: `${path} (working tree; ref ${ref} not found)` };
  }
}
const en = catalogAt("en");
const ar = catalogAt("ar");

const GLOSSARY = read("docs/standards/arabic-glossary.md")
  .split("\n")
  .filter((l) => l.startsWith("| ") && !l.startsWith("| English") && !l.startsWith("| ---"))
  .map((l) => l.split("|").map((c) => c.trim()))
  .map(([, english, arabic, not]) => ({ english: english.toLowerCase(), arabic, not }));
function glossaryHint(enText) {
  const t = enText.toLowerCase();
  const out = [];
  for (const g of GLOSSARY) {
    const word = g.english.split(" (")[0];
    if (word.length < 4 || word === "register") continue;
    if (new RegExp(`\\b${word.replace(/[-/]/g, ".")}s?\\b`).test(t))
      out.push(`AR glossary: ${word} = ${g.arabic}${g.not ? ` (not ${g.not})` : ""}`);
  }
  if (/\bclock/.test(t))
    out.push(
      "Not in the glossary: clock in / out (تسجيل الحضور / الانصراف on the branch; check-in uses تسجيل الحضور too)",
    );
  if (/\bvenue/.test(t))
    out.push("Not in the glossary: venue (المنشأة here; the branch settings say الموقع)");
  if (/\blocation/.test(t)) out.push("Not in the glossary: location (الموقع / خدمة الموقع)");
  return out.join("; ");
}

const proposed = JSON.parse(readFileSync(resolve(here, "strings.json"), "utf8")).strings.map(
  (s) => ({
    status: "NEW (proposed)",
    key: s.key,
    screen: s.screen,
    en: s.en,
    ar: s.ar,
    note: s.note ?? "",
  }),
);

const SETTING_KEYS = Object.keys(en.data).filter(
  (k) =>
    k.startsWith("setting.workforce.clock.") ||
    k.startsWith("setting.option.workforceMissingLocation."),
);
const existing = SETTING_KEYS.map((k) => ({
  status: "EXISTS (branch)",
  key: k,
  screen: "Console, owner / admin: Settings → Workforce → Clock",
  en: en.data[k],
  ar: ar.data[k] ?? "",
  note:
    k === "setting.workforce.clock.placeRadiusMeters"
      ? "Venue is الموقع here and location is المكان: the notice uses المنشأة for venue and موقعك for location. Pick one pair for both."
      : "",
}));

const rows = [...proposed, ...existing].map((r) => ({ ...r, glossary: glossaryHint(r.en) }));

// ---- CSV ----------------------------------------------------------------------------------------
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const COLS = [
  ["status", "status"],
  ["key", "key"],
  ["screen_context", "screen"],
  ["english", "en"],
  ["arabic_current_or_proposed", "ar"],
  ["glossary_hint", "glossary"],
  ["note_for_reviewer", "note"],
];
const REVIEW = ["counsel_OK_or_Fix", "counsel_change_to", "ar_OK_or_Fix", "ar_change_to"];
writeFileSync(
  resolve(here, "staff-clock-notice.csv"),
  `${[
    [...COLS.map((c) => c[0]), ...REVIEW].join(","),
    ...rows.map((r) =>
      [...COLS.map(([, f]) => csvCell(r[f])), ...REVIEW.map(() => '""')].join(","),
    ),
  ].join("\n")}\n`,
);

// ---- Markdown sheet -----------------------------------------------------------------------------
const md = (v) =>
  String(v ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");
const table = (list, arLabel) =>
  [
    `| key | where it shows | English | ${arLabel} | note | OK / Fix | change to |`,
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...list.map(
      (r) =>
        `| ${[
          `\`${r.key}\``,
          r.screen,
          r.en,
          r.ar || "_missing_",
          [r.note, r.glossary].filter(Boolean).join(" "),
          "",
          "",
        ]
          .map(md)
          .join(" | ")} |`,
    ),
  ].join("\n");

writeFileSync(
  resolve(here, "sheet.md"),
  `# Staff clock location notice: review sheet (ACA-1370, W23)

**Draft for counsel review.** Generated by \`make.mjs\` from \`strings.json\` and the catalogues; edit \`strings.json\`,
then re-run. Do not edit this file by hand.

| | |
| --- | --- |
| Who reviews | Counsel or the DPO: the meaning of every row. A native Arabic reader: the Arabic column. |
| What we need back | OK or Fix on each row, and the words to use where it says Fix. |
| By when | TO SET |
| Goes with | \`docs/policies/legal/staff-clock-location-counsel-note.md\` (assessment rows and questions) |
| Catalogue read | \`${en.from}\` |

## 1. The notice (new, ${proposed.length} strings)

Shown once to a staff member, before their first clock-in on the phone, and from the Staff clock screen after that.
Nothing here is built yet: the mobile Staff clock screen is ACA-1365 (W18).

${table(proposed, "Arabic (proposed)")}

## 2. The academy's clock settings (already written, ${existing.length} strings)

These are on the Workforce branch, not yet on \`development\`. They say the same things to the academy, so the words
must match the notice.

${table(existing, "Arabic (current)")}
`,
);

console.log(
  `staff-clock-notice: ${proposed.length} proposed + ${existing.length} existing rows (${en.from})`,
);
