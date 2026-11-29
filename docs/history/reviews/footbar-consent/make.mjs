#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * Builds the Footbar consent wording review sheet for the Footbar DPIA (ACA-934,
 * docs/policies/dpia-footbar-minors.md) from the real catalogues.
 *
 *   node docs/history/reviews/footbar-consent/make.mjs
 *
 * Reads   packages/figentra/i18n/locales/{en,ar,ru}.json   (the flat catalogues)
 *         docs/standards/arabic-glossary.md                (glossary hints)
 *         git grep over apps/ services/ packages/          (where each key is used)
 * Writes  ./footbar-consent-review.csv   every column, for a spreadsheet
 *         ./sheet-counsel.md             for counsel or the DPO: English, where, the DPIA point, OK / Fix
 *
 * Only the strings a family or staff member reads about consent, what is shared, retention,
 * disconnecting and Footbar's own consent are in the sheet (the KEYS list below). Re-run it
 * whenever the catalogues change. It reads files only and never writes outside this folder.
 * Marks already made in an older CSV are NOT carried over: copy the reviewers' marks out first.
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

/*
 * Prefixes and single keys in the sheet, each with the screen it belongs to and the DPIA point it
 * bears on (section and finding numbers of docs/policies/dpia-footbar-minors.md).
 */
const GROUPS = [
  {
    match: (k) => k.startsWith("mobile.footbar.connect."),
    screen:
      "Mobile, guardian: 'Share Footbar data' consent screen (apps/mobile/app/footbar/connect/[athleteId].tsx)",
    point: "DPIA §5 consent screen",
  },
  {
    match: (k) =>
      k.startsWith("mobile.wearables.footbar.") || k === "mobile.wearables.reconnectNeeded",
    screen:
      "Mobile, guardian / athlete: the child's Footbar card (connect, disconnect, keep or delete stats)",
    point: "DPIA §5 withdraw",
  },
  {
    match: (k) =>
      /^console\.development\.footbar\.settings\.(how\d?|howHelper|description|scope(\..*)?|noPlayersBody)$/.test(
        k,
      ),
    screen: "Console, owner / admin: Integrations → Footbar settings, 'How it works'",
    point: "DPIA §2 device and scope",
  },
  {
    match: (k) =>
      /^console\.development\.footbar\.tab\.(consented|consentedOn|notConnected|reconsent|linkStopped|intro|emptyBody|linked)$/.test(
        k,
      ),
    screen: "Console, staff: athlete profile → Footbar tab",
    point: "DPIA §5 and §6",
  },
];

/* Keys that bear on a specific finding or question in the DPIA. */
const FINDING = {
  "mobile.footbar.connect.pointTrackers":
    "F1: says 'own tracker and the academy's fleet trackers'; the scope is academy fleet only (read_from_trackers) and the console says a player's own tracker stays private. Proposed EN: \"Sessions recorded on the academy's Footbar trackers that {name} wears.\"",
  "mobile.wearables.footbar.intro":
    "F1: 'at training or on the weekend' suggests personal use outside the academy. Proposed EN: \"Does {name} wear an academy Footbar tracker? Share {name}'s distance, sprints, shots and speed with {academy} so coaches see the whole week.\" (keep the {revoked} part)",
  "mobile.footbar.connect.pointRetention":
    "F4: 'under its retention policy' — no fixed period exists yet. Change once the signer sets the period (DPIA §11 item 2).",
  "mobile.wearables.footbar.keepStats": "F4: 'keep' has no end date today.",
  "mobile.wearables.footbar.disconnectConfirmBody":
    "F4 and F9: 'delete' does not yet remove card suggestion evidence.",
  "mobile.footbar.connect.agreeTitle":
    "R1 / F2: the consent is the guardian's. Owner and admin can also record it today (F2). Q10.",
  "mobile.footbar.connect.agreeDesc":
    "R1: what is recorded (data_consents: who granted, when). Accurate.",
  "mobile.footbar.connect.pointStats":
    "§2 data: accurate as far as it goes, but `WearableMetrics` (packages/academorix/domain/src/wearables.ts) also stores playing time, high-speed running, runs, stop-and-go, activity % and Footbar's own 0–5 match rating. Counsel: must the screen name the rating (it is an assessment of the child made by Footbar)?",
  "mobile.footbar.connect.password": "§4: the family signs in on Footbar's page. Accurate.",
  "console.development.footbar.settings.how2":
    "§5 / Q3: Footbar asks the player (possibly a child) to consent in its own app. Counsel: does this need its own line in the family notice?",
  "console.development.footbar.settings.how3":
    "F1: this is the true statement; the family text must match it.",
  "console.development.footbar.tab.notConnected": "§5 / Q3: as how2.",
  "console.development.footbar.tab.reconsent": "§5 / Q3: as how2.",
  "console.development.footbar.tab.consented":
    "F2: shows who consented; today that can be an owner or admin.",
  "console.development.footbar.tab.consentedOn": "F2: as consented.",
  "console.development.footbar.settings.how5":
    "R7: suggestions wait for a coach. Accurate (applySuggestion).",
};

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
    return m ? `${m[1]}:${m[2]}` : null;
  } catch {
    return null; // exit 1: no match
  }
}

/** Glossary hints from docs/standards/arabic-glossary.md for the English words of the row. */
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
  if (/\bconsent/.test(t))
    out.push("Not in the glossary: consent (موافقة is used today); keep one word throughout");
  if (/\btracker/.test(t)) out.push("Not in the glossary: tracker (جهاز التتبع is used today)");
  return out.join("; ");
}

const rows = [];
for (const key of Object.keys(en).sort()) {
  const g = GROUPS.find((x) => x.match(key));
  if (!g) continue;
  const where = usage(key);
  rows.push({
    key,
    screen: g.screen,
    where: where ?? "no literal use found (built from a map or template)",
    en: en[key],
    ar: ar[key] ?? "",
    ru: ru[key] ?? "",
    point: FINDING[key] ?? g.point,
    glossary: glossaryHint(en[key]),
  });
}
const missing = Object.keys(FINDING).filter((k) => !(k in en));
if (missing.length)
  console.warn(`Keys named in FINDING but not in the catalogue: ${missing.join(", ")}`);

// ---- CSV ----------------------------------------------------------------------------------------
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const COLS = [
  ["key", "key"],
  ["screen_context", "screen"],
  ["where_in_code", "where"],
  ["english", "en"],
  ["arabic_current", "ar"],
  ["russian_current", "ru"],
  ["dpia_point", "point"],
  ["glossary_hint", "glossary"],
];
const REVIEW = [
  "counsel_OK_or_Fix",
  "counsel_change_to",
  "ar_OK_or_Fix",
  "ar_change_to",
  "ru_OK_or_Fix",
  "ru_change_to",
];
const csv = [
  [...COLS.map((c) => c[0]), ...REVIEW].join(","),
  ...rows.map((r) => [...COLS.map(([, f]) => csvCell(r[f])), ...REVIEW.map(() => '""')].join(",")),
].join("\n");
writeFileSync(resolve(here, "footbar-consent-review.csv"), `${csv}\n`);

// ---- Markdown sheet for counsel -----------------------------------------------------------------
const md = (v) =>
  String(v ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");
const flagged = rows.filter((r) => FINDING[r.key]);
const table = (list) =>
  [
    "| key | where | English | DPIA point | OK / Fix | change to |",
    "| --- | --- | --- | --- | --- | --- |",
    ...list.map(
      (r) =>
        `| ${[`\`${r.key}\``, r.where.replace(/^.*\//, ""), r.en, r.point, "", ""].map(md).join(" | ")} |`,
    ),
  ].join("\n");
const sheet = `# Footbar consent wording: counsel sheet (ACA-934)

**Draft for counsel review.** Generated by \`make.mjs\` in this folder from the catalogues; do not edit by hand.

| | |
| --- | --- |
| Who reviews | Counsel or the DPO (meaning). Native Arabic and Russian readers use the CSV columns \`ar_*\` and \`ru_*\`. |
| What we need back | OK or Fix on each row below, and the words to use where it says Fix. |
| By when | TO SET |
| Goes with | \`docs/policies/dpia-footbar-minors.md\` (the finding numbers F1 to F9 and questions Q1 to Q10 are there) |

## Rows that bear on a finding (${flagged.length})

Read these first. Each one names the DPIA point it affects.

${table(flagged)}

## Every consent-related row (${rows.length})

The full list, including the rows that look accurate. The CSV has the Arabic and Russian next to each.

${table(rows)}
`;
writeFileSync(resolve(here, "sheet-counsel.md"), sheet);

console.log(`footbar-consent: ${rows.length} rows (${flagged.length} tied to a finding)`);
