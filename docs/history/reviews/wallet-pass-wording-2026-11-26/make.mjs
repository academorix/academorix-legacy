#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * Builds the wallet pass wording review sheets (ACA-1901) from the real catalogues.
 *
 *   node docs/history/reviews/wallet-pass-wording-2026-11-26/make.mjs
 *
 * Reads   packages/figentra/i18n/locales/{en,ar,ru}.json   (the flat catalogues)
 *         services/platform/wallet/domain.ts               (the labels printed on the real pass)
 *         docs/standards/arabic-glossary.md                (glossary hints)
 *         ./hints.json                                     (hand-kept notes, vowelled possessives)
 * Writes  ./wallet-pass-wording.csv   every column, for a spreadsheet
 *         ./sheet-ar.md               for Qossai: English, current Arabic, "change to"
 *         ./sheet-ru.md               for the Russian reader: English, current Russian, "change to"
 *
 * Re-run it whenever the catalogues change. It never writes outside this folder. It reads files only.
 * Rows already marked in an older CSV are NOT carried over: copy the reviewers' marks out first.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const catalog = (l) => JSON.parse(read(`packages/figentra/i18n/locales/${l}.json`));
const en = catalog("en");
const ar = catalog("ar");
const ru = catalog("ru");
const hints = JSON.parse(readFileSync(resolve(here, "hints.json"), "utf8"));

const PREFIXES = [
  "mobile.walletPass.",
  "mobile.walletTicket.",
  "console.brand.r148.pass.",
  "console.brand.r148.desk.",
];

/** The longest group prefix in hints.json that starts this key. */
const groupOf = (key) =>
  Object.keys(hints.groups)
    .filter((g) => key === g || key.startsWith(`${g}.`))
    .sort((a, b) => b.length - a.length)[0] ?? "";

/** Where a key is used: first source line that holds the key as a quoted literal. */
function usage(key) {
  try {
    const out = execFileSync(
      "git",
      [
        "grep",
        "-n",
        "-F",
        `"${key}"`,
        "--",
        "apps",
        "services",
        "packages",
        ":!packages/figentra/i18n/locales",
        ":!*.test.ts",
        ":!*.test.tsx",
        ":!*.d.ts",
      ],
      { cwd: root, encoding: "utf8" },
    );
    const line = out.split("\n").find(Boolean);
    if (!line) return null;
    const m = /^(.*?):(\d+):/.exec(line);
    return m ? { file: m[1], line: Number(m[2]) } : null;
  } catch {
    return null; // exit 1: no match
  }
}

/** "1 line, shortened" / "2 lines, shortened" when the nearest Text above the use sets numberOfLines. */
function limitAt(u) {
  if (!u) return "";
  let src;
  try {
    src = read(u.file).split("\n");
  } catch {
    return "";
  }
  for (let i = u.line - 1; i >= Math.max(0, u.line - 11); i--) {
    const m = /numberOfLines=\{(\d+)\}/.exec(src[i] ?? "");
    if (m) return `${m[1]} line${m[1] === "1" ? "" : "s"}, then cut off`;
    if (/<Text\b/.test(src[i] ?? "") && i < u.line - 1) break;
  }
  return "no line limit set in code";
}

/** Glossary hints from docs/standards/arabic-glossary.md plus the English words of the row. */
function glossaryTerms() {
  const rows = read("docs/standards/arabic-glossary.md")
    .split("\n")
    .filter((l) => l.startsWith("| ") && !l.startsWith("| English") && !l.startsWith("| ---"))
    .map((l) => l.split("|").map((c) => c.trim()))
    .map(([, english, arabic, not]) => ({ english: english.toLowerCase(), arabic, not }));
  return rows;
}
const GLOSSARY = glossaryTerms();
function glossaryHint(enText) {
  const t = enText.toLowerCase().replace(/(apple|google) wallet/g, "");
  const out = [];
  for (const g of GLOSSARY) {
    const word = g.english.split(" (")[0];
    if (word.length < 4 || word === "register") continue;
    if (new RegExp(`\\b${word.replace(/[-/]/g, ".")}s?\\b`).test(t))
      out.push(`AR glossary: ${word} = ${g.arabic}${g.not ? ` (not ${g.not})` : ""}`);
  }
  return out.join("; ");
}

/** The labels printed on the real pass, read from domain.ts (`const LABELS`). */
function serverRows() {
  const src = read("services/platform/wallet/domain.ts");
  const start = src.indexOf("const LABELS");
  const bodyStart = src.indexOf("= {", start) + 2;
  const end = src.indexOf("\n};", bodyStart) + 2;
  const labels = new Function(`return (${src.slice(bodyStart, end)})`)();
  const startLine = src.slice(0, start).split("\n").length;
  const lines = src.split("\n");
  const where = (v) => {
    const i = lines.findIndex((l, n) => n >= startLine - 1 && l.includes(`"${v}"`));
    return `services/platform/wallet/domain.ts:${i + 1}`;
  };
  return ["description", "member", "academy"].map((f) => ({
    key: `server.pass.${f}`,
    en: labels.en[f],
    ar: labels.ar[f],
    ru: labels.ru[f],
    where: where(labels.en[f]),
    limit:
      "system-drawn on the lock screen and in Wallet; TO CONFIRM exact limits from Apple PassKit and Google Wallet docs",
  }));
}

const rows = [];
for (const key of Object.keys(en).filter((k) => PREFIXES.some((p) => k.startsWith(p)))) {
  const u = usage(key);
  rows.push({
    key,
    en: en[key],
    ar: ar[key] ?? "",
    ru: ru[key] ?? "",
    where: u ? `${u.file}:${u.line}` : "no literal use found (built from a map or template)",
    limit: limitAt(u),
  });
}
rows.push(...serverRows());

for (const r of rows) {
  const g = groupOf(r.key);
  const h = hints.keys[r.key] ?? {};
  r.context = hints.groups[g] ?? "";
  r.arVowelled = h.arVowelled ?? "";
  r.note = h.note ?? "";
  r.glossary = glossaryHint(r.en);
  r.chars = `en ${r.en.length} / ar ${r.ar.length} / ru ${r.ru.length}`;
  r.missing = [!r.ar && "ar", !r.ru && "ru"].filter(Boolean).join(",");
}

// ---- CSV ----------------------------------------------------------------------------------------
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const COLS = [
  ["key", "key"],
  ["screen_context", "context"],
  ["where_in_code", "where"],
  ["limit", "limit"],
  ["english", "en"],
  ["arabic_current", "ar"],
  ["arabic_possessives_vowelled_PROPOSAL", "arVowelled"],
  ["russian_current", "ru"],
  ["characters", "chars"],
  ["glossary_hint", "glossary"],
  ["question_for_reviewer", "note"],
];
const REVIEW = ["ar_OK_or_Fix", "ar_change_to", "ru_OK_or_Fix", "ru_change_to"];
const csv = [
  [...COLS.map((c) => c[0]), ...REVIEW].join(","),
  ...rows.map((r) => [...COLS.map(([, f]) => csvCell(r[f])), ...REVIEW.map(() => '""')].join(",")),
].join("\n");
writeFileSync(resolve(here, "wallet-pass-wording.csv"), `${csv}\n`);

// ---- Markdown sheets ---------------------------------------------------------------------------
const md = (v) =>
  String(v ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");
function sheet(lang, label, curField, extra) {
  const head = [
    "key",
    "screen / context",
    "limit",
    "code",
    "English",
    `${label} now`,
    ...(extra ? ["possessives, fully vowelled (proposal)"] : []),
    "glossary / question",
    "OK / Fix",
    "change to",
  ];
  const lines = [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => {
      const hint = [r.glossary, r.note].filter(Boolean).join(" ");
      const cells = [
        `\`${r.key}\``,
        r.context,
        r.limit,
        r.where.replace(/^.*\//, ""),
        r.en,
        r[curField] || "_missing_",
        ...(extra ? [r.arVowelled] : []),
        hint,
        "",
        "",
      ];
      return `| ${cells.map(md).join(" | ")} |`;
    }),
  ];
  return lines.join("\n");
}

const stamp =
  "Generated by make.mjs from the catalogues on this branch. Do not edit the tables by hand; mark your answers in the last two columns (or in the CSV) and send the file back.";
writeFileSync(
  resolve(here, "sheet-ar.md"),
  `# Wallet pass wording: Arabic sheet (${rows.length} strings)\n\nDraft for review. Reviewer: Qossai (native Arabic reader). Read README.md first.\n\n${stamp}\n\n${sheet("ar", "Arabic", "ar", true)}\n`,
);
writeFileSync(
  resolve(here, "sheet-ru.md"),
  `# Wallet pass wording: Russian sheet (${rows.length} strings)\n\nDraft for review. Reviewer: a native Russian reader (name TO CONFIRM). Read README.md first.\n\n${stamp}\n\n${sheet("ru", "Russian", "ru", false)}\n`,
);

const missing = rows.filter((r) => r.missing);
console.log(
  `wrote ${rows.length} rows (${rows.filter((r) => r.key.startsWith("server.")).length} server labels); ` +
    `${missing.length} rows missing a language${missing.length ? `: ${missing.map((r) => r.key).join(", ")}` : ""}`,
);
