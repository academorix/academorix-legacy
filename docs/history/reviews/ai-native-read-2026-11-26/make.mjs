#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * ACA-1425 (AI-D26): one English / Arabic / Russian read sheet of the AI "nothing found" sentences,
 * the consent wording and the eval texts.
 *
 *   node --no-warnings docs/history/reviews/ai-native-read-2026-11-26/make.mjs      write sheet.csv
 *   node docs/history/reviews/ai-native-read-2026-11-26/make.mjs --status           count OK / Fix / open in sheet.csv
 *   node docs/history/reviews/ai-native-read-2026-11-26/make.mjs --ingest <returned.csv>   write fixes.json
 *
 * Three parts, all read from the repo (nothing is typed in by hand except the list of KEYS below,
 * and the script stops if a listed key is missing from the English catalog):
 *   A  nothing found / cannot help / not available: catalog keys (en, ar, ru), the server's local
 *      answers (CANT_HELP, PUBLIC_CANT_HELP, MINOR_AI_OFF) and the refusal table of
 *      docs/standards/ai-voice-and-tone.md section 7
 *   B  consent wording: the Assistant first-open choice, the AI notice an owner accepts, the
 *      per-child and adult AI consent (Consent Centre), the settings that record them
 *   C  eval texts: every Arabic or Russian string in services/insights/assistant/evals/cases/*.json
 *      (questions, scripted answers, expected text). Eval files have no English side.
 * Needs no install: Node 22.18+ is enough.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ROOT,
  arg,
  flagsFor,
  hintFor,
  keyUsageIndex,
  loadCatalog,
  parseCsv,
  readReturned,
  seenTerms,
  toCsv,
} from "../lang-native-read/lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "sheet.csv");

export const HEADERS = [
  "id",
  "part",
  "English",
  "Arabic (live)",
  "Russian (live)",
  "flags ar",
  "flags ru",
  "where it shows",
  "glossary hint",
  "ar OK / Fix",
  "ar change to",
  "ru OK / Fix",
  "ru change to",
  "reader note",
];

/* ------------------------------------------------------------------ part A */

/** Catalog keys: an AI screen or answer says nothing was found, cannot help, or is not available. */
export const NOTHING_KEYS = [
  "console.assistant.mention.empty",
  "console.assistant.memory.none",
  "console.assistant.settings.nothingYet",
  "console.assistant.settings.noHistory",
  "console.assistant.permissions.noMatch",
  "console.assistant.threads.notKept",
  "console.assistant.error.notFound",
  "console.assistant.error.refused",
  "console.assistant.error.noConsent",
  "console.assistant.error.denied",
  "console.assistant.error.unavailable",
  "console.assistant.cannotSee",
  "console.assistant.ui.unavailable",
  "console.studio.ai.empty",
  "mobile.ai.threads.empty",
  "mobile.ai.threads.notKept",
  "mobile.ai.settings.noConversations",
  "mobile.ai.permissions.noMatch",
  "mobile.ai.connectors.appsEmpty",
  "mobile.ai.error.notFound",
  "mobile.ai.error.refused",
  "mobile.ai.error.noConsent",
  "mobile.ai.error.denied",
  "mobile.ai.error.unavailable",
  "mobile.ai.sheet.privateScreen",
  "mobile.ai.ui.unavailable",
  "ai.notForRole",
  "ai.status.notAllowed",
];

/** Catalog keys of part B (consent wording). */
export const CONSENT_KEYS = [
  /^console\.assistant\.consent\./,
  /^console\.assistant\.notice\./,
  /^mobile\.safety\.consentKind\.ai\./,
  /^console\.care\.safety\.kit\.consentKind\.ai$/,
  /^mobile\.safety\.consents\.(introSelf|followBodySelf|askAgainBodySelf)$/,
  /^setting\.ai\.(consent\.answeredAt|noticeAccepted)/,
];

const where = {
  "console.assistant.consent.":
    "Console > Assistant panel: the first-open choice (asked once per person)",
  "console.assistant.notice.":
    "Console > Settings > AI: the notice an owner or admin accepts to turn AI on",
  "mobile.safety.consentKind.ai.":
    "Mobile > Consent Centre: AI consent (guardian for a child; adult athlete for themself)",
  "mobile.safety.consents.": "Mobile > Consent Centre",
  "console.care.safety.kit.consentKind.ai": "Console > care safety kit: consent kind label",
  "setting.ai.": "Settings catalogue: AI",
  "console.assistant.": "Console > Assistant panel",
  "console.studio.ai.": "Console > Coach Studio: AI",
  "mobile.ai.": "Mobile > Assistant sheet",
  "ai.": "Console and mobile: AI status words",
};
const whereOf = (k) => Object.entries(where).find(([p]) => k.startsWith(p))?.[1] ?? "";

/** The text of `export const NAME ... = { en: "...", ar: "...", ru: "..." }` in a TypeScript file. */
function localAnswer(file, name) {
  const text = readFileSync(join(ROOT, file), "utf8");
  const start = text.indexOf(`export const ${name}`);
  if (start < 0) throw new Error(`${name} not found in ${file}`);
  const body = text.slice(start, text.indexOf("\n};", start));
  const out = {};
  for (const m of body.matchAll(/^\s*(en|ar|ru):\s*("(?:[^"\\]|\\.)*"),?$/gm))
    out[m[1]] = JSON.parse(m[2]);
  return out;
}

/** The refusal table (section 7) of the AI voice guide: `[{ case, en, ar, ru }]`. */
function voiceRefusals() {
  const text = readFileSync(join(ROOT, "docs/standards/ai-voice-and-tone.md"), "utf8");
  const sec = text.slice(text.indexOf("## 7. Refusals"), text.indexOf("## 8."));
  const strip = (s) => s.trim().replace(/^[«"“]|[»"”]$/g, "");
  return sec
    .split("\n")
    .filter((l) => l.startsWith("| ") && !l.startsWith("| Case") && !l.startsWith("| ---"))
    .map((l) => l.split(/\s\|\s/).map((c) => c.replace(/^\|\s*|\s*\|$/g, "")))
    .filter((c) => c.length >= 4)
    .map((c) => ({ case: c[0].trim(), en: strip(c[1]), ar: strip(c[2]), ru: strip(c[3]) }));
}

/* ------------------------------------------------------------------ part C */

const AR = /[؀-ۿ]/;
const RU = /[Ѐ-ӿ]/;

function evalTexts() {
  const dir = join(ROOT, "services/insights/assistant/evals/cases");
  const out = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const json = JSON.parse(readFileSync(join(dir, file), "utf8"));
    json.cases.forEach((c, i) => {
      const walk = (o, path) => {
        if (typeof o === "string") {
          if (AR.test(o) || RU.test(o))
            out.push({
              file,
              i,
              name: c.name,
              path,
              text: o,
              lang: AR.test(o) ? "ar" : "ru",
              set: json.set,
            });
        } else if (o && typeof o === "object")
          for (const [k, v] of Object.entries(o)) walk(v, path ? `${path}.${k}` : k);
      };
      walk(c, "");
    });
  }
  return out;
}

/** What an eval path is, in words. */
function roleOf(path) {
  if (path === "question") return "the question the person asks";
  if (/^steps\.\d+\.text$/.test(path)) return "the answer the scripted model gives";
  if (path.startsWith("expect.textIncludes")) return "text the answer must contain";
  if (path.startsWith("expect.")) return `an expectation (${path})`;
  return path;
}

/* ------------------------------------------------------------------- build */

const VOWEL_MARKS = /[ً-ْٰ]/;
/** Flags for one language cell: the shared pre-checks, plus a note when Arabic carries no vowel marks. */
function cellFlags(english, text, lang, native) {
  // Eval rows have no English side and only one language: an empty cell is not a gap.
  if (!english) return text && lang === "ar" && !VOWEL_MARKS.test(text) ? "NO_VOWEL_MARKS" : "";
  const f = flagsFor(english, text, { allowNativeDigits: native });
  if (lang === "ar" && text && !VOWEL_MARKS.test(text)) return `${f} NO_VOWEL_MARKS`.trim();
  return f;
}

/** The product name drifts in ar / ru: a Latin "Academorix AI" where the notice and consent use the translated form (ai-consent-texts.md A8). */
const withNameFlag = (flags, text) =>
  /Academorix AI/.test(text ?? "") ? `${flags} NAME_FORM`.trim() : flags;

export function buildRows() {
  const en = loadCatalog("en");
  const ar = loadCatalog("ar");
  const ru = loadCatalog("ru");
  const used = keyUsageIndex([join(ROOT, "apps/console/src"), join(ROOT, "apps/mobile")]);
  const seenAr = seenTerms("ar", ar, en);
  const seenRu = seenTerms("ru", ru, en);
  const rows = [];

  const push = (r) => {
    // Arabic-Indic digits are the rule for consent text (docs/policies/ai-consent-texts.md), so digits are not compared.
    const consent = !r.part.startsWith("C");
    rows.push({
      id: r.id,
      part: r.part,
      English: r.en,
      "Arabic (live)": r.ar ?? "",
      "Russian (live)": r.ru ?? "",
      "flags ar": withNameFlag(cellFlags(r.en, r.ar ?? "", "ar", consent), r.ar),
      "flags ru": withNameFlag(cellFlags(r.en, r.ru ?? "", "ru", consent), r.ru),
      "where it shows": r.where,
      "glossary hint": [
        hintFor(r.en || r.ar || "", "ar", seenAr),
        hintFor(r.en || "", "ru", seenRu),
      ]
        .filter(Boolean)
        .join(" || "),
      "reader note": r.note ?? "",
    });
  };

  const missing = NOTHING_KEYS.filter((k) => !(k in en));
  if (missing.length) throw new Error(`keys not in en.json: ${missing.join(", ")}`);
  for (const k of NOTHING_KEYS)
    push({
      id: k,
      part: "A nothing found / cannot help",
      en: en[k],
      ar: ar[k],
      ru: ru[k],
      where: `${whereOf(k)}${used(k) ? ` (${used(k)})` : ""}`,
    });

  const server = [
    [
      "server:CANT_HELP",
      "services/insights/assistant/agent/local-answers.ts",
      localAnswer("services/insights/assistant/agent/local-answers.ts", "CANT_HELP"),
      "In-app chat: the local answer to a health, injury or safeguarding question (no model call).",
    ],
    [
      "server:PUBLIC_CANT_HELP",
      "services/insights/assistant/public-help-rule.ts",
      localAnswer("services/insights/assistant/public-help-rule.ts", "PUBLIC_CANT_HELP"),
      "Public help chat: same case, for visitors.",
    ],
  ];
  for (const [id, file, t, note] of server)
    push({
      id,
      part: "A nothing found / cannot help",
      en: t.en,
      ar: t.ar,
      ru: t.ru,
      where: file,
      note,
    });
  const minor = readFileSync(
    join(ROOT, "services/insights/assistant/minors-rule.ts"),
    "utf8",
  ).match(/MINOR_AI_OFF = ("(?:[^"\\]|\\.)*")/);
  push({
    id: "server:MINOR_AI_OFF",
    part: "A nothing found / cannot help",
    en: JSON.parse(minor[1]),
    where: "services/insights/assistant/minors-rule.ts",
    note: "English only in code. The Arabic and Russian below are the proposed lines of docs/policies/ai-consent-texts.md A5, put here so the reader can confirm them. TO CONFIRM: add them to code after the read.",
    ar: "ذكاء Academorix الاصطناعي غير متاح للرياضيين دون سن ١٨",
    ru: "ИИ Academorix недоступен спортсменам младше 18 лет",
  });
  for (const r of voiceRefusals())
    push({
      id: `voice:${r.case
        .toLowerCase()
        .replace(/[^a-z]+/g, "-")
        .replace(/^-|-$/g, "")}`,
      part: "A nothing found / cannot help",
      en: r.en,
      ar: r.ar,
      ru: r.ru,
      where: "docs/standards/ai-voice-and-tone.md section 7",
      note: "The wording the model is steered to in a refusal. It is guidance, not a fixed string in the product.",
    });

  const consentKeys = Object.keys(en).filter((k) => CONSENT_KEYS.some((re) => re.test(k)));
  for (const k of consentKeys)
    push({
      id: k,
      part: "B consent wording",
      en: en[k],
      ar: ar[k],
      ru: ru[k],
      where: `${whereOf(k)}${used(k) ? ` (${used(k)})` : ""}`,
      note: /^mobile\.safety\.consentKind\.ai\.description|^console\.assistant\.notice\./.test(k)
        ? "People accept this text. A change needs a version bump (AI_NOTICE_VERSION or AI_CONSENT_TEXT_VERSION)."
        : "",
    });

  for (const t of evalTexts()) {
    push({
      id: `eval:${t.file.replace(/\.json$/, "")}#${t.i}:${t.path}`,
      part: "C eval texts",
      en: "",
      [t.lang]: t.text,
      where: `services/insights/assistant/evals/cases/${t.file}`,
      note: `Eval case "${t.name}": ${roleOf(t.path)} (${t.lang === "ar" ? "Arabic" : "Russian"}). No English side in the file. Mark Fix when a native speaker would not write or ask it this way.`,
    });
  }
  return rows;
}

function main() {
  if (arg("status")) return status();
  if (arg("ingest")) return ingest();
  const rows = buildRows();
  writeFileSync(OUT, toCsv(HEADERS, rows));
  const by = {};
  for (const r of rows) by[r.part] = (by[r.part] ?? 0) + 1;
  console.log(`sheet.csv: ${rows.length} rows`, by);
}

function status() {
  const text = readFileSync(OUT, "utf8");
  for (const [lang, v, to] of [
    ["ar", "ar OK / Fix", "ar change to"],
    ["ru", "ru OK / Fix", "ru change to"],
  ]) {
    const r = readReturned(text, { verdictCol: v, toCol: to });
    console.log(`${lang}\t${r.rows} rows\tOK ${r.ok}\tFix ${r.fix}\topen ${r.open}`);
  }
}

function ingest() {
  const text = readFileSync(arg("ingest"), "utf8");
  const out = {};
  for (const [lang, v, to] of [
    ["ar", "ar OK / Fix", "ar change to"],
    ["ru", "ru OK / Fix", "ru change to"],
  ]) {
    const r = readReturned(text, { verdictCol: v, toCol: to });
    out[lang] = r.fixes;
    console.log(
      `${lang}: ${r.fix} fixes (${Object.keys(r.fixes).length} with text), ${r.fixWithoutText.length} Fix without text, ${r.open} open`,
    );
  }
  writeFileSync(join(HERE, "fixes.json"), `${JSON.stringify(out, null, 1)}\n`);
  console.log(
    "Keys without a prefix such as server: voice: eval: go to the catalogs (packages/figentra/i18n/locales/{ar,ru}.json). server: ids go to the named .ts file.",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
void relative;
void parseCsv;
